# DevLoop School Management System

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
| Parent (two children) | `parent@hmhs.test` | `Parent@2026` | Attendance calendar, results and marksheet, fee ledger and receipts, routine |
| Student | `student@hmhs.test` | `Student@2026` | Own attendance, results, fees |
| DevLoop (platform) | `admin@devloop.test` | `DevLoop@2026` | Schools, MRR, subscription billing, onboard a new school, suspend a school |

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
- A teacher can never be in two classes in the same period.
- Assigning a teacher to a subject in the routine also grants marks-entry rights for it.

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

**Platform (DevLoop)**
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

## Out of scope (as agreed)

Online classes, library, transport, fingerprint hardware.
