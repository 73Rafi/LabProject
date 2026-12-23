-- DevLoop SMS schema. Written in portable SQL (SQLite in development; the same
-- tables map 1:1 to MySQL for the production deployment). Every school-owned
-- row carries school_id so tenants are isolated in every query.

CREATE TABLE IF NOT EXISTS schools (
  id               INTEGER PRIMARY KEY,
  name             TEXT    NOT NULL,
  name_bn          TEXT,
  eiin             TEXT,
  address          TEXT,
  phone            TEXT,
  status           TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  rate_per_student INTEGER NOT NULL DEFAULT 12,
  academic_year    INTEGER NOT NULL,
  due_day          INTEGER NOT NULL DEFAULT 10,
  late_fine        INTEGER NOT NULL DEFAULT 50,
  min_attendance   INTEGER NOT NULL DEFAULT 75,
  weekly_off       TEXT    NOT NULL DEFAULT '5',
  sms_on_absent    INTEGER NOT NULL DEFAULT 1,
  sms_on_result    INTEGER NOT NULL DEFAULT 1,
  sms_on_payment   INTEGER NOT NULL DEFAULT 1,
  periods          TEXT    NOT NULL DEFAULT '["09:00-09:45","09:45-10:30","10:30-11:15","11:45-12:30","12:30-13:15","13:15-14:00"]',
  created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY,
  school_id      INTEGER REFERENCES schools(id),
  name           TEXT    NOT NULL,
  name_bn        TEXT,
  email          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  phone          TEXT,
  role           TEXT    NOT NULL CHECK (role IN ('superadmin', 'headteacher', 'staff', 'teacher', 'student', 'parent')),
  password_hash  TEXT    NOT NULL,
  status         TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  token_version  INTEGER NOT NULL DEFAULT 0,
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TEXT,
  last_login_at  TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Short-lived, single-use credentials for the StudyNest SSO handoff.
CREATE TABLE IF NOT EXISTS studynest_sso_tickets (
  ticket_hash TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  consumed_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_studynest_sso_tickets_expiry ON studynest_sso_tickets (expires_at);

CREATE TABLE IF NOT EXISTS classes (
  id            INTEGER PRIMARY KEY,
  school_id     INTEGER NOT NULL REFERENCES schools(id),
  name          TEXT    NOT NULL,
  name_bn       TEXT,
  grade         INTEGER NOT NULL,
  monthly_fee   INTEGER NOT NULL DEFAULT 0,
  admission_fee INTEGER NOT NULL DEFAULT 0,
  UNIQUE (school_id, grade)
);

CREATE TABLE IF NOT EXISTS sections (
  id               INTEGER PRIMARY KEY,
  school_id        INTEGER NOT NULL REFERENCES schools(id),
  class_id         INTEGER NOT NULL REFERENCES classes(id),
  name             TEXT    NOT NULL,
  capacity         INTEGER NOT NULL DEFAULT 40,
  class_teacher_id INTEGER REFERENCES users(id),
  UNIQUE (class_id, name)
);

CREATE TABLE IF NOT EXISTS subjects (
  id          INTEGER PRIMARY KEY,
  school_id   INTEGER NOT NULL REFERENCES schools(id),
  class_id    INTEGER NOT NULL REFERENCES classes(id),
  code        TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  name_bn     TEXT,
  cq_full     INTEGER NOT NULL DEFAULT 0,
  mcq_full    INTEGER NOT NULL DEFAULT 0,
  prac_full   INTEGER NOT NULL DEFAULT 0,
  is_optional INTEGER NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (class_id, code),
  CHECK (cq_full + mcq_full + prac_full > 0)
);

CREATE TABLE IF NOT EXISTS teacher_subjects (
  id         INTEGER PRIMARY KEY,
  school_id  INTEGER NOT NULL REFERENCES schools(id),
  section_id INTEGER NOT NULL REFERENCES sections(id),
  subject_id INTEGER NOT NULL REFERENCES subjects(id),
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  UNIQUE (section_id, subject_id)
);

CREATE TABLE IF NOT EXISTS students (
  id                INTEGER PRIMARY KEY,
  school_id         INTEGER NOT NULL REFERENCES schools(id),
  student_code      TEXT    NOT NULL,
  name              TEXT    NOT NULL,
  name_bn           TEXT,
  gender            TEXT    NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  dob               TEXT,
  blood_group       TEXT,
  religion          TEXT,
  section_id        INTEGER NOT NULL REFERENCES sections(id),
  roll              INTEGER NOT NULL,
  guardian_name     TEXT    NOT NULL,
  guardian_relation TEXT,
  guardian_phone    TEXT    NOT NULL,
  address           TEXT,
  admission_date    TEXT    NOT NULL,
  discount_pct      INTEGER NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
  discount_reason   TEXT,
  status            TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left', 'graduated')),
  left_reason       TEXT,
  user_id           INTEGER REFERENCES users(id),
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, student_code)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_students_roll ON students (section_id, roll) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS parent_students (
  parent_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id),
  PRIMARY KEY (parent_id, student_id)
);

CREATE TABLE IF NOT EXISTS holidays (
  id        INTEGER PRIMARY KEY,
  school_id INTEGER NOT NULL REFERENCES schools(id),
  date      TEXT    NOT NULL,
  title     TEXT    NOT NULL,
  UNIQUE (school_id, date)
);

CREATE TABLE IF NOT EXISTS attendance (
  id         INTEGER PRIMARY KEY,
  school_id  INTEGER NOT NULL REFERENCES schools(id),
  student_id INTEGER NOT NULL REFERENCES students(id),
  section_id INTEGER NOT NULL REFERENCES sections(id),
  date       TEXT    NOT NULL,
  status     TEXT    NOT NULL CHECK (status IN ('P', 'A', 'L', 'E')),
  marked_by  INTEGER REFERENCES users(id),
  marked_at  TEXT    NOT NULL,
  UNIQUE (student_id, date)
);
CREATE INDEX IF NOT EXISTS ix_attendance_section_date ON attendance (section_id, date);
CREATE INDEX IF NOT EXISTS ix_attendance_school_date ON attendance (school_id, date);

CREATE TABLE IF NOT EXISTS exams (
  id           INTEGER PRIMARY KEY,
  school_id    INTEGER NOT NULL REFERENCES schools(id),
  class_id     INTEGER NOT NULL REFERENCES classes(id),
  name         TEXT    NOT NULL,
  name_bn      TEXT,
  year         INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at TEXT,
  published_by INTEGER REFERENCES users(id),
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (class_id, name, year)
);

CREATE TABLE IF NOT EXISTS marks (
  id         INTEGER PRIMARY KEY,
  exam_id    INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id),
  subject_id INTEGER NOT NULL REFERENCES subjects(id),
  cq         REAL,
  mcq        REAL,
  prac       REAL,
  absent     INTEGER NOT NULL DEFAULT 0,
  entered_by INTEGER REFERENCES users(id),
  updated_at TEXT    NOT NULL,
  UNIQUE (exam_id, student_id, subject_id)
);

CREATE TABLE IF NOT EXISTS results (
  exam_id          INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id       INTEGER NOT NULL REFERENCES students(id),
  section_id       INTEGER NOT NULL REFERENCES sections(id),
  total_marks      REAL    NOT NULL,
  full_marks       INTEGER NOT NULL,
  gpa              REAL    NOT NULL,
  grade            TEXT    NOT NULL,
  passed           INTEGER NOT NULL,
  failed_subjects  INTEGER NOT NULL,
  section_position INTEGER,
  class_position   INTEGER,
  PRIMARY KEY (exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id            INTEGER PRIMARY KEY,
  school_id     INTEGER NOT NULL REFERENCES schools(id),
  student_id    INTEGER NOT NULL REFERENCES students(id),
  invoice_no    TEXT    NOT NULL,
  kind          TEXT    NOT NULL CHECK (kind IN ('tuition', 'admission', 'exam', 'other')),
  period        TEXT,
  description   TEXT    NOT NULL,
  amount        INTEGER NOT NULL CHECK (amount > 0),
  discount      INTEGER NOT NULL DEFAULT 0,
  fine          INTEGER NOT NULL DEFAULT 0,
  due_date      TEXT    NOT NULL,
  status        TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cancelled')),
  cancel_reason TEXT,
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, invoice_no),
  CHECK (discount >= 0 AND discount <= amount AND fine >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_invoices_tuition ON invoices (student_id, period) WHERE kind = 'tuition' AND status = 'open';
CREATE INDEX IF NOT EXISTS ix_invoices_student ON invoices (student_id);

CREATE TABLE IF NOT EXISTS payments (
  id          INTEGER PRIMARY KEY,
  school_id   INTEGER NOT NULL REFERENCES schools(id),
  student_id  INTEGER NOT NULL REFERENCES students(id),
  receipt_no  TEXT    NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  method      TEXT    NOT NULL CHECK (method IN ('cash', 'bkash', 'nagad', 'bank')),
  trx_id      TEXT,
  paid_on     TEXT    NOT NULL,
  note        TEXT,
  received_by INTEGER REFERENCES users(id),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  voided      INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT,
  voided_by   INTEGER REFERENCES users(id),
  voided_at   TEXT,
  UNIQUE (school_id, receipt_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_trx ON payments (school_id, method, trx_id) WHERE trx_id IS NOT NULL AND voided = 0;
CREATE INDEX IF NOT EXISTS ix_payments_student ON payments (student_id);
CREATE INDEX IF NOT EXISTS ix_payments_school_date ON payments (school_id, paid_on);

CREATE TABLE IF NOT EXISTS allocations (
  id         INTEGER PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  amount     INTEGER NOT NULL CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS ix_allocations_invoice ON allocations (invoice_id);
CREATE INDEX IF NOT EXISTS ix_allocations_payment ON allocations (payment_id);

CREATE TABLE IF NOT EXISTS routine_slots (
  id         INTEGER PRIMARY KEY,
  school_id  INTEGER NOT NULL REFERENCES schools(id),
  section_id INTEGER NOT NULL REFERENCES sections(id),
  day        INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),
  period     INTEGER NOT NULL,
  subject_id INTEGER NOT NULL REFERENCES subjects(id),
  teacher_id INTEGER REFERENCES users(id),
  room       TEXT,
  UNIQUE (section_id, day, period)
);
-- Actual time ranges, including different shifts, are checked by the routine service.
DROP INDEX IF EXISTS ux_routine_teacher;
CREATE INDEX IF NOT EXISTS ix_routine_teacher ON routine_slots (teacher_id, day) WHERE teacher_id IS NOT NULL;

-- Optional actual times for a class (different children may attend different shifts).
CREATE TABLE IF NOT EXISTS routine_slot_times (
  slot_id INTEGER PRIMARY KEY REFERENCES routine_slots(id) ON DELETE CASCADE,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  CHECK (start_time < end_time)
);

CREATE TABLE IF NOT EXISTS bus_routes (
  id INTEGER PRIMARY KEY,
  school_id INTEGER NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL,
  vehicle_no TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  driver_phone TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  trip_status TEXT NOT NULL DEFAULT 'idle' CHECK (trip_status IN ('idle', 'pickup', 'at_school', 'dropoff', 'delayed')),
  latitude REAL,
  longitude REAL,
  location_label TEXT,
  location_updated_at TEXT
);

CREATE TABLE IF NOT EXISTS bus_stops (
  id INTEGER PRIMARY KEY,
  route_id INTEGER NOT NULL REFERENCES bus_routes(id),
  name TEXT NOT NULL,
  pickup_time TEXT NOT NULL,
  dropoff_time TEXT NOT NULL,
  CHECK (pickup_time < dropoff_time),
  UNIQUE (route_id, name)
);

CREATE TABLE IF NOT EXISTS bus_enrollments (
  student_id INTEGER PRIMARY KEY REFERENCES students(id),
  school_id INTEGER NOT NULL REFERENCES schools(id),
  stop_id INTEGER NOT NULL REFERENCES bus_stops(id),
  enrolled_by INTEGER NOT NULL REFERENCES users(id),
  enrolled_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_bus_enrollment_stop ON bus_enrollments(stop_id);

CREATE TABLE IF NOT EXISTS notices (
  id         INTEGER PRIMARY KEY,
  school_id  INTEGER NOT NULL REFERENCES schools(id),
  title      TEXT    NOT NULL,
  body       TEXT    NOT NULL,
  audience   TEXT    NOT NULL CHECK (audience IN ('all', 'parents', 'teachers', 'students')),
  class_id   INTEGER REFERENCES classes(id),
  sms_count  INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sms_outbox (
  id         INTEGER PRIMARY KEY,
  school_id  INTEGER NOT NULL REFERENCES schools(id),
  to_phone   TEXT,
  student_id INTEGER REFERENCES students(id),
  category   TEXT    NOT NULL,
  ref        TEXT,
  message    TEXT    NOT NULL,
  segments   INTEGER NOT NULL,
  cost       REAL    NOT NULL DEFAULT 0,
  status     TEXT    NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
  error      TEXT,
  created_at TEXT    NOT NULL,
  sent_at    TEXT
);
CREATE INDEX IF NOT EXISTS ix_sms_ref ON sms_outbox (school_id, ref);
CREATE INDEX IF NOT EXISTS ix_sms_status ON sms_outbox (status);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id              INTEGER PRIMARY KEY,
  school_id       INTEGER NOT NULL REFERENCES schools(id),
  period          TEXT    NOT NULL,
  active_students INTEGER NOT NULL,
  rate            INTEGER NOT NULL,
  amount          INTEGER NOT NULL,
  status          TEXT    NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid')),
  paid_at         TEXT,
  reference       TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, period)
);

CREATE TABLE IF NOT EXISTS counters (
  school_id INTEGER NOT NULL,
  key       TEXT    NOT NULL,
  value     INTEGER NOT NULL,
  PRIMARY KEY (school_id, key)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY,
  school_id  INTEGER,
  user_id    INTEGER,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  INTEGER,
  detail     TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_audit_school ON audit_log (school_id, created_at);
