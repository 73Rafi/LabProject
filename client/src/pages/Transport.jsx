import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bus, MapPin, Plus, Pencil, Navigation } from 'lucide-react';
import { useApi, api } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { DriverContact } from '../components/FamilyTimetable.jsx';
import BusMap, { validBusPosition } from '../components/BusMap.jsx';
import { Card, PageHeader, Button, Badge, Field, Input, Select, Modal, Loading, ErrorBox, Empty, Notice, useAction } from '../components/ui.jsx';

function useTripLabels() {
  const { L } = useLang();
  return { idle: L('Not on a trip', 'ট্রিপ চলছে না'), pickup: L('Picking up students', 'শিক্ষার্থীদের নিচ্ছে'), at_school: L('At school', 'স্কুলে আছে'), dropoff: L('Dropping off students', 'শিক্ষার্থীদের পৌঁছে দিচ্ছে'), delayed: L('Delayed', 'দেরি হচ্ছে') };
}

function Tracking({ enrollment: e, refreshError }) {
  const { L, dateTime } = useLang();
  const labels = useTripLabels();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const updated = Date.parse(e.location_updated_at);
  const hasLocation = validBusPosition(e.latitude, e.longitude) && Number.isFinite(updated);
  const stale = Math.max(now, Date.now()) - updated > 2 * 60 * 1000;
  const recent = hasLocation && !stale && !!e.active;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-lg font-bold text-navy">{e.route_name}</p><p className="text-sm text-muted">{e.vehicle_no}</p></div>
      <Badge tone={!e.active || e.trip_status === 'delayed' ? 'warn' : 'brand'}>{e.active ? labels[e.trip_status] : L('Route inactive', 'রুট বন্ধ')}</Badge>
    </div>
    <BusMap key={e.route_id} latitude={hasLocation ? e.latitude : null} longitude={hasLocation ? e.longitude : null} label={e.vehicle_no} recent={recent} unavailable={!!refreshError} />
    {hasLocation && <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        {e.location_label && <p className="flex items-center gap-1.5 text-sm font-semibold text-navy"><MapPin className="size-4 shrink-0 text-brand" />{e.location_label}</p>}
        <p className="mt-1 text-xs text-muted">{L('Updated', 'আপডেট')}: {dateTime(e.location_updated_at)} (BDT)</p>
      </div>
      <a className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-brand hover:underline" href={`https://www.google.com/maps?q=${e.latitude},${e.longitude}`} target="_blank" rel="noreferrer"><Navigation className="size-3.5" />{L('Larger map', 'বড় ম্যাপ')}</a>
    </div>}
    {refreshError ? <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn" role="status">{L('Connection lost. Showing the last received location.', 'সংযোগ বিচ্ছিন্ন। সর্বশেষ পাওয়া অবস্থান দেখানো হচ্ছে।')}</p> : hasLocation && stale ? <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn" role="status">{L('Location is over 2 minutes old. Call the driver for an update.', 'অবস্থান ২ মিনিটের বেশি পুরোনো। জানতে ড্রাইভারকে কল করুন।')}</p> : <p className="text-xs text-muted">{L('Checks for new GPS updates every 5 seconds.', 'প্রতি ৫ সেকেন্ডে নতুন GPS অবস্থান খোঁজা হয়।')}</p>}
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-cream p-3">
      <div><p className="text-xs text-muted">{L('Pickup', 'বাসে ওঠা')}</p><p className="num mt-1 font-bold text-navy">{e.pickup_time}</p></div>
      <div><p className="text-xs text-muted">{L('Drop-off', 'বাস থেকে নামা')}</p><p className="num mt-1 font-bold text-navy">{e.dropoff_time}</p></div>
      <p className="col-span-2 flex items-center gap-1.5 text-xs text-muted"><MapPin className="size-3.5 shrink-0" />{e.stop_name}</p>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3"><div><p className="text-xs text-muted">{L('Driver', 'ড্রাইভার')}</p><p className="text-sm font-semibold text-navy">{e.driver_name}</p></div><DriverContact enrollment={e} /></div>
  </div>;
}

function FamilyTransport({ routes, reloadRoutes }) {
  const { meta } = useAuth();
  const { L, nm } = useLang();
  const [params, setParams] = useSearchParams();
  const children = meta?.children ?? [];
  const child = children.find((c) => String(c.id) === params.get('child')) ?? children[0];
  const { data, error, reload, loading } = useApi(child ? `/students/${child.id}/transport` : null);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const [stopId, setStopId] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [run, busy] = useAction();
  useEffect(() => { setStopId(''); setCancelOpen(false); }, [child?.id]);
  useEffect(() => {
    if (!child) return undefined;
    const refresh = () => { if (!document.hidden && !loadingRef.current) reload(); };
    const timer = setInterval(refresh, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [child?.id, reload]);
  const save = async () => {
    const ok = await run(() => api(`/students/${child.id}/transport`, { method: 'PUT', body: { stop_id: Number(stopId) } }), L('Bus enrollment saved.', 'বাসে ভর্তি সংরক্ষিত হয়েছে।'));
    if (ok) { setStopId(''); reload(); reloadRoutes(); }
  };
  if (!child) return <Empty icon={Bus} title={L('No children linked to this account', 'এই অ্যাকাউন্টে কোনো সন্তান যুক্ত নেই')} />;
  const enrollment = data?.enrollment;
  return <>
    <Field className="mb-5 max-w-sm" label={L('Choose child', 'সন্তান নির্বাচন করুন')}><Select value={child.id} onChange={(e) => setParams({ child: e.target.value })}>{children.map((c) => <option key={c.id} value={c.id}>{nm(c)} · {c.class_name} – {c.section_name}</option>)}</Select></Field>
    <ErrorBox error={error} onRetry={reload} />
    <div className="mt-4 grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
      <Card className="min-w-0" title={L('Bus tracking', 'বাস ট্র্যাকিং')} subtitle={nm(child)}>
        {!data && !error ? <Loading /> : enrollment ? <Tracking enrollment={enrollment} refreshError={error} /> : <Empty icon={Bus} title={L('Not enrolled in school bus', 'স্কুল বাসে ভর্তি নেই')} text={L('Choose a route and stop to enroll this child.', 'এই সন্তানের জন্য রুট ও স্টপ নির্বাচন করে ভর্তি করুন।')} />}
      </Card>
      <Card title={enrollment ? L('Change bus or stop', 'বাস বা স্টপ পরিবর্তন') : L('School bus enrollment', 'স্কুল বাসে ভর্তি')} subtitle={L('Each child can have a separate route and pickup/drop-off time.', 'প্রতিটি সন্তানের জন্য আলাদা রুট ও পিকআপ/ড্রপঅফ সময় থাকতে পারে।')}>
        {routes.length ? <>
          <Field label={L('Route · stop · pickup / drop-off', 'রুট · স্টপ · পিকআপ / ড্রপঅফ')}><Select disabled={child.status !== 'active' || busy} value={stopId} onChange={(e) => setStopId(e.target.value)}><option value="">{L('Choose a bus stop', 'বাস স্টপ নির্বাচন করুন')}</option>{routes.map((r) => <optgroup key={r.id} label={`${r.name} · ${r.vehicle_no} · ${r.seats_available} ${L('seats free', 'আসন খালি')}`}>{r.stops.map((s) => <option key={s.id} value={s.id} disabled={!r.seats_available && enrollment?.route_id !== r.id}>{s.name} · {s.pickup_time} / {s.dropoff_time}</option>)}</optgroup>)}</Select></Field>
          <Button className="mt-4" loading={busy} disabled={!stopId || child.status !== 'active'} onClick={save}>{enrollment ? L('Update enrollment', 'ভর্তি আপডেট করুন') : L('Enroll this child', 'এই সন্তানকে ভর্তি করুন')}</Button>
        </> : <Empty icon={Bus} title={L('No active bus routes yet', 'এখনো কোনো চালু বাস রুট নেই')} text={L('Contact the school office to arrange transport.', 'যাতায়াতের জন্য স্কুল অফিসে যোগাযোগ করুন।')} />}
        {child.status !== 'active' && <Notice className="mt-4" tone="warn">{L('Only active students can enroll in school transport.', 'শুধু সক্রিয় শিক্ষার্থী বাসে ভর্তি হতে পারবে।')}</Notice>}
        {enrollment && <div className="mt-5 border-t border-line pt-4"><Button variant="dangerGhost" loading={busy} onClick={() => setCancelOpen(true)}>{L('Cancel bus enrollment', 'বাসের ভর্তি বাতিল করুন')}</Button></div>}
      </Card>
    </div>
    <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title={L('Cancel bus enrollment?', 'বাসের ভর্তি বাতিল করবেন?')} footer={<Button variant="danger" loading={busy} onClick={async () => { const ok = await run(() => api(`/students/${child.id}/transport`, { method: 'DELETE' }), L('Bus enrollment cancelled.', 'বাসের ভর্তি বাতিল হয়েছে।')); if (ok) { setCancelOpen(false); reload(); reloadRoutes(); } }}>{L('Confirm cancellation', 'বাতিল নিশ্চিত করুন')}</Button>}><p className="text-sm">{L(`Remove school bus transport for ${nm(child)}?`, `${nm(child)}-এর স্কুল বাসের ভর্তি বাতিল করবেন?`)}</p></Modal>
  </>;
}

const emptyStop = () => ({ name: '', pickup_time: '08:00', dropoff_time: '14:30' });

function RouteEditor({ route, onClose, onSaved }) {
  const { L } = useLang();
  const [form, setForm] = useState(route ?? { name: '', vehicle_no: '', driver_name: '', driver_phone: '', capacity: 30, active: 1, stops: [emptyStop()] });
  const [run, busy] = useAction();
  const field = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const changeStop = (i, key, value) => setForm({ ...form, stops: form.stops.map((s, j) => i === j ? { ...s, [key]: value } : s) });
  return <Modal open onClose={onClose} size="lg" title={route ? L('Edit bus route', 'বাস রুট সম্পাদনা') : L('Add bus route', 'বাস রুট যোগ করুন')}>
    <form onSubmit={async (event) => { event.preventDefault(); const ok = await run(() => api(`/transport/routes${route ? `/${route.id}` : ''}`, { method: route ? 'PUT' : 'POST', body: form }), L('Bus route saved.', 'বাস রুট সংরক্ষিত হয়েছে।')); if (ok) { onSaved(); onClose(); } }} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={L('Route name', 'রুটের নাম')}><Input required maxLength={100} {...field('name')} /></Field>
        <Field label={L('Vehicle number', 'গাড়ির নম্বর')}><Input required maxLength={60} {...field('vehicle_no')} /></Field>
        <Field label={L('Driver name', 'ড্রাইভারের নাম')}><Input required maxLength={100} {...field('driver_name')} /></Field>
        <Field label={L('Driver phone', 'ড্রাইভারের ফোন')}><Input required type="tel" placeholder="017XXXXXXXX" {...field('driver_phone')} /></Field>
        <Field label={L('Seats', 'আসন')}><Input required type="number" min="1" max="200" {...field('capacity')} /></Field>
        <Field label={L('Route status', 'রুটের অবস্থা')}><Select {...field('active')}><option value="1">{L('Active', 'চালু')}</option><option value="0">{L('Inactive', 'বন্ধ')}</option></Select></Field>
      </div>
      <p className="text-sm font-semibold text-navy">{L('Stops and times (Bangladesh time)', 'স্টপ ও সময় (বাংলাদেশ সময়)')}</p>
      {form.stops.map((s, i) => <div key={s.id ?? `new-${i}`} className="grid items-end gap-3 rounded-lg border border-line p-3 sm:grid-cols-4">
        <Field label={L('Stop', 'স্টপ')}><Input required maxLength={100} value={s.name} onChange={(e) => changeStop(i, 'name', e.target.value)} /></Field>
        <Field label={L('Pickup', 'পিকআপ')}><Input type="time" required value={s.pickup_time} onChange={(e) => changeStop(i, 'pickup_time', e.target.value)} /></Field>
        <Field label={L('Drop-off', 'ড্রপঅফ')}><Input type="time" required value={s.dropoff_time} onChange={(e) => changeStop(i, 'dropoff_time', e.target.value)} /></Field>
        <Button variant="dangerGhost" disabled={form.stops.length === 1} onClick={() => setForm({ ...form, stops: form.stops.filter((_, j) => j !== i) })}>{L('Remove', 'সরান')}</Button>
      </div>)}
      <div className="flex flex-wrap justify-between gap-3"><Button variant="secondary" icon={Plus} disabled={form.stops.length >= 50} onClick={() => setForm({ ...form, stops: [...form.stops, emptyStop()] })}>{L('Add stop', 'স্টপ যোগ করুন')}</Button><Button type="submit" loading={busy}>{L('Save route', 'রুট সংরক্ষণ')}</Button></div>
    </form>
  </Modal>;
}

function LocationEditor({ route, onClose, onSaved }) {
  const { L } = useLang();
  const labels = useTripLabels();
  const [form, setForm] = useState({ latitude: route.latitude ?? '', longitude: route.longitude ?? '', location_label: route.location_label ?? '', trip_status: route.trip_status });
  const [run, busy] = useAction();
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState(null);
  const watch = useRef(null);
  const formRef = useRef(form);
  formRef.current = form;
  const lastSent = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); }; }, []);
  const stop = () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); watch.current = null; setSharing(false); };
  const share = () => {
    if (!navigator.geolocation) { setError(new Error(L('Location sharing is unavailable on this device.', 'এই ডিভাইসে অবস্থান শেয়ার করা যাচ্ছে না।'))); return; }
    setError(null); setSharing(true); lastSent.current = 0;
    watch.current = navigator.geolocation.watchPosition(async (position) => {
      if (!mounted.current || Date.now() - lastSent.current < 10000) return;
      lastSent.current = Date.now();
      const next = { ...formRef.current, latitude: position.coords.latitude, longitude: position.coords.longitude };
      setForm(next);
      try { await api(`/transport/routes/${route.id}/location`, { method: 'PUT', body: next }); if (mounted.current) { setError(null); onSaved(); } }
      catch (err) { if (mounted.current) setError(err); }
    }, (err) => { if (mounted.current) { setError(new Error(err.message)); stop(); } }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  };
  return <Modal open onClose={onClose} title={`${L('Share bus location', 'বাসের অবস্থান শেয়ার')} · ${route.name}`}>
    <Notice className="mb-4">{L('An authorized school operator on the bus can share this device’s GPS while this dialog stays open. Parents see the last update and its timestamp.', 'বাসে থাকা অনুমোদিত স্কুল অপারেটর এই ডায়ালগ খোলা রেখে ডিভাইসের GPS শেয়ার করতে পারবেন। অভিভাবক সর্বশেষ অবস্থান ও আপডেটের সময় দেখবেন।')}</Notice>
    <ErrorBox error={error} />
    <form className="mt-4 space-y-4" onSubmit={async (event) => { event.preventDefault(); const ok = await run(() => api(`/transport/routes/${route.id}/location`, { method: 'PUT', body: form }), L('Bus location shared.', 'বাসের অবস্থান শেয়ার হয়েছে।')); if (ok) { onSaved(); onClose(); } }}>
      <Field label={L('Trip status', 'ট্রিপের অবস্থা')}><Select value={form.trip_status} onChange={(e) => setForm({ ...form, trip_status: e.target.value })}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
      <Field label={L('Location description', 'অবস্থানের বিবরণ')}><Input maxLength={150} value={form.location_label} onChange={(e) => setForm({ ...form, location_label: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">{[['latitude', L('Latitude', 'অক্ষাংশ'), 90], ['longitude', L('Longitude', 'দ্রাঘিমাংশ'), 180]].map(([key, label, max]) => <Field key={key} label={label}><Input required disabled={sharing} type="number" step="any" min={-max} max={max} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></Field>)}</div>
      <div className="flex flex-wrap gap-3"><Button variant="secondary" icon={Navigation} onClick={sharing ? stop : share}>{sharing ? L('Stop GPS sharing', 'GPS শেয়ার বন্ধ করুন') : L('Share this device’s GPS', 'এই ডিভাইসের GPS শেয়ার করুন')}</Button><Button type="submit" loading={busy} disabled={sharing}>{L('Publish location', 'অবস্থান প্রকাশ করুন')}</Button></div>
      {sharing && <p className="text-sm text-ok" role="status">{L('GPS sharing is active. Keep this dialog open on the bus.', 'GPS শেয়ার চালু আছে। বাসে এই ডায়ালগ খোলা রাখুন।')}</p>}
    </form>
  </Modal>;
}

export default function Transport() {
  const { user } = useAuth();
  const { L } = useLang();
  const manager = isManager(user);
  const { data: routes, error, reload } = useApi('/transport/routes');
  const [editing, setEditing] = useState(null);
  const [location, setLocation] = useState(null);
  return <>
    <PageHeader title={L('School bus', 'স্কুল বাস')} subtitle={manager ? L('Manage routes, drivers, stop times and shared bus locations.', 'রুট, ড্রাইভার, স্টপের সময় ও বাসের অবস্থান পরিচালনা করুন।') : L('Enroll each child, track their bus and contact the driver.', 'প্রতিটি সন্তানের বাসে ভর্তি, বাস ট্র্যাক ও ড্রাইভারের সঙ্গে যোগাযোগ করুন।')} actions={manager && <Button icon={Plus} onClick={() => setEditing({})}>{L('Add route', 'রুট যোগ করুন')}</Button>} />
    <ErrorBox error={error} onRetry={reload} />
    {!routes && !error && <Loading />}
    {routes && (manager ? <div className="grid gap-5 lg:grid-cols-2">{routes.length ? routes.map((r) => <Card key={r.id} title={r.name} subtitle={`${r.vehicle_no} · ${r.driver_name} · ${r.driver_phone}`} actions={<Badge tone={r.active ? 'ok' : 'warn'}>{r.active ? L('Active', 'চালু') : L('Inactive', 'বন্ধ')}</Badge>}>
      <p className="mb-3 text-sm">{r.enrolled} / {r.capacity} {L('seats enrolled', 'আসনে ভর্তি')}</p>
      <ul className="space-y-2 text-sm">{r.stops.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white p-2"><span>{s.name}</span><span className="num text-muted">{s.pickup_time} / {s.dropoff_time}</span></li>)}</ul>
      <p className="mt-3 text-xs text-muted">{r.location_updated_at ? `${L('Last location update', 'সর্বশেষ অবস্থান আপডেট')}: ${new Date(r.location_updated_at).toLocaleString(undefined, { timeZone: 'Asia/Dhaka' })} (BDT)` : L('No location shared yet', 'এখনো অবস্থান শেয়ার করা হয়নি')}</p>
      <div className="mt-4 flex flex-wrap gap-2"><Button variant="secondary" icon={Pencil} onClick={() => setEditing(r)}>{L('Edit route', 'রুট সম্পাদনা')}</Button><Button variant="secondary" icon={MapPin} onClick={() => setLocation(r)}>{L('Share location', 'অবস্থান শেয়ার')}</Button></div>
    </Card>) : <Empty icon={Bus} title={L('Add the first bus route', 'প্রথম বাস রুট যোগ করুন')} />}</div> : <FamilyTransport routes={routes} reloadRoutes={reload} />)}
    {editing && <RouteEditor route={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={reload} />}
    {location && <LocationEditor route={location} onClose={() => setLocation(null)} onSaved={reload} />}
  </>;
}
