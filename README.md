# Pathshala360 School Management System

A web platform in Bangla and English for Bangladeshi secondary schools. It covers admission, daily attendance, exams and results, fees (bKash/Nagad/bank/cash), teachers and routine, notices, SMS to guardians, a parent and student portal, and the head teacher dashboard. It is sold as a service at **BDT 12 per active student per month**. One installation serves many schools, and each school's data is kept separate.

## Quick start

Requires **Node.js 22.13 or newer**. It uses the built-in `node:sqlite`, so no database server is needed for the pilot.

```bash
npm install          # installs server and client (npm workspaces)
npm run seed         # creates demo data for 2 pilot schools (resets the database)
npm run dev          # API on :4000 + web app on http://localhost:5173
```

To run the production build:

```bash
npm run build        # builds client/dist
npm start            # one server on http://localhost:4000 serves the API and the app
```

If the database is empty when the server starts, it seeds the demo data automatically.

Run the tests (domain rules plus HTTP/API flows) with:

```bash
npm test
```

## Demo accounts

| Role | Email | Password | What to try |
|---|---|---|---|
| Head teacher | `head@hmhs.test` | `Head@2026` | Dashboard, approve discounts, publish the Class 10 Test Exam, void a payment, settings, audit log |
| Office staff | `office@hmhs.test` | `Office@2026` | Admit a student, collect a fee (bKash TrxID), dues list and SMS reminders, print a receipt |
| Teacher (class teacher 8-A) | `teacher@hmhs.test` | `Teacher@2026` | Take today's attendance for 8-A, enter Bangla marks for the Annual exam |
| Parent (two children) | `parent@hmhs.test` | `Parent@2026` | Family timetable, school bus enrollment and tracking, driver call/SMS, attendance, results and fees |
| Student | `student@hmhs.test` | `Student@2026` | Own attendance, results, fees |
| Pathshala360 (platform) | `admin@devloop.test` | `DevLoop@2026` | Schools, MRR, subscription billing, onboard a new school, suspend a school |

The second pilot school, Savar Ideal School, uses `head@sis.test` / `Head@2026`. Other teacher logins (`kamal@hmhs.test`, `nasrin@hmhs.test`, …) use `Teacher@2026`.

The seed includes:
- a few cases worth showing:
  - Tanvir pays in advance (credit is applied automatically);
  - Naimul is a defaulter and has been absent 3+ days in a row (alert shown);
  - Farhana always pays late (late fines);
- sections 8-A and 10-A left unmarked today, so attendance can be taken live.

## Business rules implemented

**Admission**
- Admission is blocked when a section is full (its capacity).
- Possible duplicates (same name, guardian phone and date of birth) need confirmation.
- Each student gets an ID `STD-YYYY-NNNN` and the next free roll.
- An admission-fee invoice is raised automatically. If the month's tuition has already been billed, the new student is billed too.
- A transfer certificate is blocked while dues are outstanding; only the head teacher can override this.

**Attendance**
- Statuses are Present, Absent, Late and Leave. Late counts as present; leave is excluded from the percentage.
- The roll call must cover every enrolled student before it can be saved.
- Teachers can mark **today** for their own section. The head teacher and office can correct past days.
- No attendance can be taken on the weekly off day (Friday by default) or on holidays.
- One SMS per absent student per day goes to the guardian.
- 3+ consecutive absences raise an alert on the dashboard.
- Students below the minimum attendance (default 75%) are flagged.

**Exams and results (NCTB)**
- Each component (CQ / MCQ / practical) needs 33% to pass.
- Grades A+ (80+) = 5.00 down to F (below 33).
- GPA is truncated to 2 decimals and capped at 5.00.
- The optional 4th subject only adds the points above 2.00.
- Any failed compulsory subject makes the result F (GPA 0.00).
- Merit position: pass first, then GPA, then total marks. Ties share a position.
- Only the subject's assigned teacher (from the routine) or the head teacher can enter marks.
- Publishing requires all marks to be entered and is done by the head teacher only. It locks the marks and sends result SMS.
- Unpublishing needs a written reason, which is audited.

**Fees**
- Monthly tuition is billed per class. Each invoice is due on the school's due day.
- After the due day, a late fine is applied once per invoice. The head teacher can waive it.
- Payments settle the **oldest invoice first**. Any overpayment is kept as advance credit and applied to the next invoice automatically.
- Payment methods:
  - Cash.
  - bKash/Nagad/Rocket: needs a 10-character TrxID, and the same TrxID can never be used twice.
  - Bank: needs a reference.
- Office staff can back-date a payment by at most 7 days.
- Receipts are numbered `RCPT-YYYY-NNNNNN`. Payments cannot be edited; only the head teacher can void one, with a reason.
- Discounts (scholarship / sibling / staff) need head teacher approval. They affect future invoices only.
- Due reminders are sent by SMS, at most once per 7 days per guardian.

**Routine and teachers**
- The weekly timetable is Saturday–Thursday with a configurable bell schedule.
- Each class slot can have its own start/end time, supporting different shifts for siblings. Slots without custom times follow the school's bell schedule.
- Actual overlapping times are rejected for both a section and a teacher, even across different period numbers. Separate shifts can use the same period number.
- Assigning a teacher to a subject in the routine also grants marks-entry rights for it.

**Parent timetable and school bus**
- A parent can link two, three or more children from **Users → Children**. The dashboard combines all linked children's classes, start/end times and bus pickup/drop-off times, with date and child filters. Weekly holidays and school holidays have no scheduled journeys or classes.
- **School bus** lets parents and students enroll each active child in a route and stop, change that selection or cancel. Siblings can use different routes and stop times. Capacity checks and route changes are atomic; a failed change preserves the previous enrollment.
- Head teachers and office staff manage routes, vehicles, seat counts, drivers, stop times and active status. An occupied stop cannot be deleted and capacity cannot fall below active enrollments.
- Enrolled families see only their own bus location and driver contact. The route catalog does not expose GPS positions or driver phone numbers. Calls use `tel:` and messages use `sms:` to open the device's phone/SMS app; SMS delivery uses that device and carrier.
- An authorized school operator **on the bus** opens **School bus → Share location → Share this device's GPS**. GPS sharing runs while that dialog remains open; closing it stops sharing. Browser location permission and a secure context (HTTPS, or localhost for development) are required. Staff can also publish coordinates manually.
- Tracking includes an interactive Leaflet/OpenStreetMap map with a bus marker, zoom controls and a follow/recenter button. New GPS fixes update the existing marker; dragging the map pauses following. The page checks for updates every 5 seconds while visible and shows the last update in Bangladesh time. Locations older than two minutes and connection failures are labelled clearly. Before the first GPS fix, the map shows a waiting screen. No bus position is fabricated, and a bus location does not confirm that a child is aboard. Continuous background GPS hardware integration is not included.
- Map tiles load directly from `https://tile.openstreetmap.org` with visible attribution and the browser's normal caching. No map API key is required. Production headers allow only that external image host for tiles and allow GPS access for this app's origin; browser location permission is still required. See the [Leaflet reference](https://leafletjs.com/reference-1.9.4.html) and [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/) before deploying at larger scale.
- Existing databases receive the new tables/index automatically on startup; no reset is needed. Fresh demo data includes a route and one enrollment, with no fabricated GPS fix.

Transport API: `GET/POST /api/transport/routes`, `PUT /api/transport/routes/:id`, `PUT /api/transport/routes/:id/location`, `GET/PUT/DELETE /api/students/:id/transport`, and `GET /api/family/timetable?date=YYYY-MM-DD`. All require a school session; mutations retain the existing CSRF protection.

**SMS**
- Messages are queued in an outbox and sent in the background, so a slow gateway never blocks the office.
- Bangla messages are counted at 70 characters per segment (67 when split into several parts); English at 160/153.
- Notices show the cost estimate before they are sent. Guardian numbers are deduplicated.

**Security and access**
- Every user has their own login. The role decides what they see:
  - teachers do not see fee dues;
  - parents see only their own children;
  - office staff cannot change school rules.
- Passwords are hashed with scrypt.
- Sessions are kept in an HTTP-only, SameSite=Strict cookie. Every mutation also requires a CSRF header.
- An account locks for 15 minutes after 5 failed logins. Logins are also rate-limited per IP.
- Changing a password signs the user out on all devices.
- Data is isolated per school, using the school from the session and never from the request.
- An audit log records every sensitive action: payments, voids, waivers, publishing, settings changes and accounts.

**Platform (Pathshala360)**
- Onboarding a school creates its classes 6–10 with NCTB subjects and a head teacher account.
- Monthly subscription invoices are calculated as active students × rate.
- A suspended school cannot sign in.
- The dashboard shows MRR/ARR and progress against the business case (3 years, 20-month payback).

## Architecture

```
client/   React 19 + Vite + Tailwind 4 (Bangla/English UI, printable receipts and marksheets)
server/   Node.js + Express 5 REST API (/api), node:sqlite
  src/domain/     pure business rules (grading, fees, SMS, attendance), unit-tested
  src/services/   use cases; each enforces role and school checks
  src/db/         schema.sql, seed.js
  test/           domain + API tests (node --test)
scripts/dev.mjs   runs API + web together
```

**Moving to MySQL for production.** The SQL is kept portable (plain joins, `ON CONFLICT` upserts, ISO date strings). All database access goes through `server/src/db/index.js` (`all`, `get`, `run`, `tx`). To switch to MySQL 8:
1. Reimplement that module on `mysql2`.
2. Port `schema.sql` (`INTEGER PRIMARY KEY AUTOINCREMENT` → `INT AUTO_INCREMENT`, partial unique indexes → generated columns).

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `NODE_ENV` | — | Set to `production` to require `SESSION_SECRET` and use secure cookies |
| `SESSION_SECRET` | auto-generated in `server/data/` (development only) | Signs session tokens. **Required in production** |
| `SESSION_HOURS` | `12` | Session length |
| `DATA_DIR` / `DB_FILE` | `server/data/sms.db` | Database location |
| `SMS_PROVIDER` | `log` | `log` simulates delivery; `http` posts to a gateway |
| `SMS_API_URL`, `SMS_API_KEY`, `SMS_SENDER_ID` | — / — / `DevLoopSMS` | Gateway settings. The JSON body is `{api_key, senderid, number, message}`; adjust it in `server/src/services/sms.js` for the chosen provider |
| `SMS_RATE_BDT` | `0.35` | Cost per SMS segment, used in usage reports |
| `STUDYNEST_URL` | — | HTTPS StudyNest page opened after a student signs in to the school system, for example `https://studynest.example/` |
| `STUDYNEST_SSO_SECRET` | — | Long random secret shared by both backends to redeem one-time StudyNest login tickets |

### StudyNest single sign-on

Set `STUDYNEST_URL` and `STUDYNEST_SSO_SECRET` on the school system server and restart it. Use HTTPS for both deployed sites and generate a long random secret (for example, `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`). Put the same secret in StudyNest's backend environment; never put it in frontend code.

After an active student signs in, **Open StudyNest** appears in the school system sidebar. It creates a random ticket that expires after 60 seconds, stores only its SHA-256 hash, and redirects to StudyNest with the ticket in the URL fragment. The ticket is accepted once.

StudyNest's frontend should read `sso_ticket` from `window.location.hash`, clear the fragment with `history.replaceState`, and send the ticket to its own backend. That backend redeems it server-to-server:

```http
POST <school-system-origin>/api/auth/studynest/exchange
Content-Type: application/json
X-Requested-With: devloop-sms
X-StudyNest-SSO-Secret: <shared secret>

{"ticket":"<ticket from URL fragment>"}
```

A successful response contains `{ "user": { "sub", "student_id", "student_code", "school_id", "school_name", "name", "name_bn", "email", "role", "grade" } }`. StudyNest creates its own session from this verified response. It rejects errors, creates the session only on the server, and does not log or retain the ticket. The school backend consumes each ticket atomically and returns `401` for expired or reused tickets. StudyNest callback implementation and environment setup are in that project's `SSO.md`.

## Out of scope (as agreed)

Online classes, library, fingerprint hardware, background GPS hardware integration.
