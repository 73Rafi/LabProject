import { badRequest, conflict, notFound, int, str, oneOf, nowIso, date, todayDhaka, dayOfWeek } from '../lib/util.js';
import { normalizeBdPhone } from '../domain/sms.js';
import { requireRole, MANAGERS, assertStudentAccess, audit, isManager, weeklyOffDays } from './common.js';
import { myStudents } from './students.js';
import { getRoutine, clockTime } from './routine.js';

const FAMILY = ['parent', 'student'];

function loadRoute(ctx, id) {
  const route = ctx.db.get('SELECT * FROM bus_routes WHERE id = ? AND school_id = ?', id, ctx.user.school_id);
  if (!route) throw notFound('Bus route not found.');
  return route;
}

export function listBusRoutes(ctx) {
  requireRole(ctx, ...MANAGERS, ...FAMILY);
  return ctx.db.all(`SELECT id, name, vehicle_no, capacity, active FROM bus_routes WHERE school_id = ? ${isManager(ctx.user) ? '' : 'AND active = 1'} ORDER BY name`, ctx.user.school_id).map((route) => {
    const enrolled = ctx.db.get(`SELECT COUNT(*) AS n FROM bus_enrollments e JOIN bus_stops s ON s.id = e.stop_id
      JOIN students st ON st.id = e.student_id WHERE s.route_id = ? AND st.status = 'active'`, route.id).n;
    return {
      ...(isManager(ctx.user) ? loadRoute(ctx, route.id) : route),
      enrolled,
      seats_available: Math.max(0, route.capacity - enrolled),
      stops: ctx.db.all('SELECT * FROM bus_stops WHERE route_id = ? ORDER BY pickup_time, id', route.id),
    };
  });
}

export function saveBusRoute(ctx, routeId, input) {
  requireRole(ctx, ...MANAGERS);
  if (routeId) loadRoute(ctx, routeId);
  const name = str(input.name, 'Route name', { max: 100 });
  const vehicle = str(input.vehicle_no, 'Vehicle number', { max: 60 });
  const driver = str(input.driver_name, 'Driver name', { max: 100 });
  const phone = normalizeBdPhone(input.driver_phone);
  if (!phone) throw badRequest('Driver phone must be a valid Bangladeshi mobile number.');
  const capacity = int(input.capacity, 'Capacity', { min: 1, max: 200 });
  const active = input.active === undefined ? 1 : int(input.active, 'Active', { min: 0, max: 1 });
  if (!Array.isArray(input.stops) || !input.stops.length || input.stops.length > 50) throw badRequest('Provide between 1 and 50 bus stops.');
  const stops = input.stops.map((s) => {
    const pickup = clockTime(s.pickup_time, 'Pickup time');
    const dropoff = clockTime(s.dropoff_time, 'Drop-off time');
    if (pickup >= dropoff) throw badRequest('Drop-off time must be after pickup time.');
    return { id: int(s.id, 'Stop', { min: 1, optional: true }), name: str(s.name, 'Stop name', { max: 100 }), pickup, dropoff };
  });
  if (new Set(stops.map((s) => s.name)).size !== stops.length) throw badRequest('Bus stop names must be unique within a route.');
  const ids = stops.map((s) => s.id).filter(Boolean);
  if (new Set(ids).size !== ids.length) throw badRequest('Duplicate bus stop IDs.');
  const existing = routeId ? ctx.db.all('SELECT id FROM bus_stops WHERE route_id = ?', routeId).map((s) => s.id) : [];
  if (ids.some((id) => !existing.includes(id))) throw badRequest('Choose stops belonging to this route.');
  return ctx.db.tx(() => {
    if (routeId) {
      const enrolled = ctx.db.get(`SELECT COUNT(*) AS n FROM bus_enrollments e JOIN bus_stops s ON s.id = e.stop_id
        JOIN students st ON st.id = e.student_id WHERE s.route_id = ? AND st.status = 'active'`, routeId).n;
      if (capacity < enrolled) throw conflict('Capacity cannot be less than the number of enrolled students.');
      ctx.db.run('UPDATE bus_routes SET name = ?, vehicle_no = ?, driver_name = ?, driver_phone = ?, capacity = ?, active = ? WHERE id = ?', name, vehicle, driver, phone, capacity, active, routeId);
      for (const id of existing.filter((id) => !ids.includes(id))) {
        if (ctx.db.get('SELECT 1 FROM bus_enrollments WHERE stop_id = ?', id)) throw conflict('An enrolled stop cannot be removed. Move or cancel its enrollments first.');
        ctx.db.run('DELETE FROM bus_stops WHERE id = ?', id);
      }
      // Temporarily free names so existing stops can be renamed or reordered atomically.
      for (const id of ids) ctx.db.run('UPDATE bus_stops SET name = ? WHERE id = ?', `__editing_${id}`, id);
    } else {
      routeId = ctx.db.run('INSERT INTO bus_routes (school_id, name, vehicle_no, driver_name, driver_phone, capacity, active) VALUES (?, ?, ?, ?, ?, ?, ?)', ctx.user.school_id, name, vehicle, driver, phone, capacity, active).id;
    }
    for (const stop of stops) {
      if (stop.id) ctx.db.run('UPDATE bus_stops SET name = ?, pickup_time = ?, dropoff_time = ? WHERE id = ?', stop.name, stop.pickup, stop.dropoff, stop.id);
      else ctx.db.run('INSERT INTO bus_stops (route_id, name, pickup_time, dropoff_time) VALUES (?, ?, ?, ?)', routeId, stop.name, stop.pickup, stop.dropoff);
    }
    audit(ctx, 'transport.route.save', 'bus_route', routeId, { name, capacity, active });
    return { id: routeId };
  });
}

export function studentTransport(ctx, studentId) {
  requireRole(ctx, ...MANAGERS, ...FAMILY);
  assertStudentAccess(ctx, studentId);
  const enrollment = ctx.db.get(`SELECT e.student_id, e.enrolled_at, s.id AS stop_id, s.name AS stop_name, s.pickup_time, s.dropoff_time,
    r.id AS route_id, r.name AS route_name, r.vehicle_no, r.driver_name, r.driver_phone, r.active,
    r.trip_status, r.latitude, r.longitude, r.location_label, r.location_updated_at
    FROM bus_enrollments e JOIN bus_stops s ON s.id = e.stop_id JOIN bus_routes r ON r.id = s.route_id
    WHERE e.student_id = ? AND e.school_id = ? AND r.school_id = ?`, studentId, ctx.user.school_id, ctx.user.school_id) ?? null;
  return { enrollment };
}

export function enrollBus(ctx, studentId, input) {
  requireRole(ctx, ...MANAGERS, ...FAMILY);
  const student = assertStudentAccess(ctx, studentId);
  if (student.status !== 'active') throw badRequest('Only active students can enroll in school transport.');
  const stopId = int(input.stop_id, 'Stop', { min: 1 });
  return ctx.db.tx(() => {
    const stop = ctx.db.get(`SELECT s.*, r.capacity, r.active FROM bus_stops s JOIN bus_routes r ON r.id = s.route_id WHERE s.id = ? AND r.school_id = ?`, stopId, ctx.user.school_id);
    if (!stop) throw notFound('Bus stop not found.');
    if (!stop.active) throw conflict('This bus route is currently inactive.');
    const seats = ctx.db.get(`SELECT COUNT(*) AS n FROM bus_enrollments e JOIN bus_stops s ON s.id = e.stop_id
      JOIN students st ON st.id = e.student_id WHERE s.route_id = ? AND e.student_id != ? AND st.status = 'active'`, stop.route_id, studentId).n;
    if (seats >= stop.capacity) throw conflict('This bus is full. Choose another route.');
    ctx.db.run(`INSERT INTO bus_enrollments (student_id, school_id, stop_id, enrolled_by, enrolled_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (student_id) DO UPDATE SET stop_id = excluded.stop_id, enrolled_by = excluded.enrolled_by, enrolled_at = excluded.enrolled_at`, studentId, ctx.user.school_id, stopId, ctx.user.id, nowIso());
    audit(ctx, 'transport.enroll', 'student', studentId, { stop_id: stopId });
    return studentTransport(ctx, studentId);
  });
}

export function cancelBus(ctx, studentId) {
  requireRole(ctx, ...MANAGERS, ...FAMILY);
  assertStudentAccess(ctx, studentId);
  return ctx.db.tx(() => {
    ctx.db.run('DELETE FROM bus_enrollments WHERE student_id = ? AND school_id = ?', studentId, ctx.user.school_id);
    audit(ctx, 'transport.cancel', 'student', studentId);
    return { ok: true };
  });
}

export function updateBusLocation(ctx, routeId, input) {
  requireRole(ctx, ...MANAGERS);
  loadRoute(ctx, routeId);
  const coordinate = (value, label, limit) => {
    if (value === null || value === '' || value === undefined || !['number', 'string'].includes(typeof value) || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > limit) throw badRequest(`${label} must be between -${limit} and ${limit}.`);
    return Number(value);
  };
  const lat = coordinate(input.latitude, 'Latitude', 90);
  const lng = coordinate(input.longitude, 'Longitude', 180);
  const label = str(input.location_label, 'Location label', { max: 150, optional: true });
  const status = oneOf(input.trip_status, 'Trip status', ['idle', 'pickup', 'at_school', 'dropoff', 'delayed']);
  ctx.db.run('UPDATE bus_routes SET latitude = ?, longitude = ?, location_label = ?, location_updated_at = ?, trip_status = ? WHERE id = ?', lat, lng, label, nowIso(), status, routeId);
  return { ok: true };
}

export function familyTimetable(ctx, { date: requestedDate } = {}) {
  requireRole(ctx, ...FAMILY);
  const selectedDate = requestedDate ? date(requestedDate, 'Date') : todayDhaka();
  const holiday = ctx.db.get('SELECT title FROM holidays WHERE school_id = ? AND date = ?', ctx.user.school_id, selectedDate)?.title ?? null;
  const schoolDay = !holiday && !weeklyOffDays(ctx.school).includes(dayOfWeek(selectedDate));
  const children = myStudents(ctx).map((child) => {
    const slots = schoolDay && child.status === 'active' ? getRoutine(ctx, { section_id: child.section_id }).slots.filter((s) => s.day === dayOfWeek(selectedDate)).sort((a, b) => a.start_time.localeCompare(b.start_time)) : [];
    return { id: child.id, name: child.name, name_bn: child.name_bn, class_name: child.class_name, section_name: child.section_name, status: child.status, slots,
      start_time: slots[0]?.start_time ?? null, end_time: slots.at(-1)?.end_time ?? null,
      transport: studentTransport(ctx, child.id).enrollment };
  });
  return { date: selectedDate, school_day: schoolDay, holiday, children };
}
