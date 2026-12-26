import { Link } from 'react-router-dom';
import {
  Users,
  CalendarCheck,
  Wallet,
  AlertTriangle,
  GraduationCap,
  MessageSquare,
  CheckCircle2,
  Clock,
  ArrowRight,
  BookOpenCheck,
  Megaphone,
  Receipt,
  CalendarX,
} from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { Card, PageHeader, Stat, Badge, Loading, ErrorBox, Empty, ProgressBar, Button, Table, Th, Td, Notice } from '../components/ui.jsx';
import { ColumnChart, LineChart, BarList, Legend } from '../components/charts.jsx';
import FamilyTimetable from '../components/FamilyTimetable.jsx';

export function AttendanceBadge({ status }) {
  const { L } = useLang();
  if (!status) return <Badge>{L('Not marked', 'নেওয়া হয়নি')}</Badge>;
  const map = {
    P: ['ok', L('Present', 'উপস্থিত')],
    L: ['warn', L('Late', 'দেরি')],
    A: ['bad', L('Absent', 'অনুপস্থিত')],
    E: ['brand', L('Leave', 'ছুটি')],
  };
  const [tone, label] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}

function ManagerDashboard({ d }) {
  const { L, num, money, pct, dayMonth, shortMonth, nm } = useLang();
  const { user } = useAuth();
  const att = d.attendance_today;
  const f = d.fees;
  return (
    <>
      {!f.tuition_generated && (
        <Notice tone="warn" icon={Receipt} className="mb-5">
          {L(`Tuition for ${f.period} has not been billed yet.`, `${f.period} মাসের বেতন এখনো বিল করা হয়নি।`)}{' '}
          <Link to="/fees?tab=billing" className="font-semibold underline">
            {L('Run monthly billing', 'মাসিক বিলিং চালান')}
          </Link>
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('Active students', 'সক্রিয় শিক্ষার্থী')} value={num(d.counts.students)} sub={`${num(d.counts.sections)} ${L('sections', 'শাখা')} · ${num(d.counts.teachers)} ${L('teachers', 'শিক্ষক')}`} icon={Users} />
        <Stat
          label={L("Today's attendance", 'আজকের উপস্থিতি')}
          value={d.school_day ? pct(att.percent) : L('Holiday', 'ছুটি')}
          sub={d.school_day ? `${num(att.sections_marked)}/${num(att.sections_total)} ${L('sections marked', 'শাখায় নেওয়া হয়েছে')} · ${num(att.A)} ${L('absent', 'অনুপস্থিত')}` : ''}
          icon={CalendarCheck}
          tone="ok"
        />
        <Stat
          label={L('Collection this month', 'এ মাসের আদায়')}
          value={pct(f.collection_rate)}
          sub={`${money(f.collected)} ${L('of', '/')} ${money(f.billed)}`}
          icon={Wallet}
          tone="accent"
        />
        <Stat
          label={L('Outstanding dues', 'মোট বকেয়া')}
          value={money(f.outstanding.due)}
          sub={`${num(f.outstanding.students)} ${L('students', 'শিক্ষার্থী')} · ${money(f.outstanding.overdue)} ${L('overdue', 'মেয়াদোত্তীর্ণ')}`}
          icon={AlertTriangle}
          tone="bad"
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card title={L('Attendance, last 14 school days', 'উপস্থিতি, শেষ ১৪ কর্মদিবস')} subtitle={L('Present + late, % of students', 'উপস্থিত + দেরি, শিক্ষার্থীর %')}>
          {d.attendance_trend.length ? (
            <LineChart
              data={d.attendance_trend.map((t) => ({ label: dayMonth(t.date), value: t.percent }))}
              format={(v) => pct(v)}
              ariaLabel="Attendance trend"
            />
          ) : (
            <Empty title={L('No attendance yet', 'এখনো হাজিরা নেই')} />
          )}
        </Card>
        <Card
          title={L("Today's roll call", 'আজকের হাজিরা')}
          actions={
            <Link to="/attendance">
              <Button size="sm" variant="secondary" icon={CalendarCheck}>
                {L('Open', 'খুলুন')}
              </Button>
            </Link>
          }
        >
          {!d.school_day ? (
            <Empty icon={CalendarX} title={L('No school today', 'আজ স্কুল বন্ধ')} />
          ) : (
            <ul className="divide-y divide-line">
              {d.sections.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-navy">
                      {s.class_name} – {s.name}
                    </p>
                    <p className="truncate text-xs text-muted">{s.class_teacher_name ?? L('No class teacher', 'শ্রেণি শিক্ষক নেই')}</p>
                  </div>
                  {s.marked > 0 ? (
                    <Badge tone={s.absent ? 'warn' : 'ok'}>
                      <CheckCircle2 className="size-3" />
                      {num(s.absent)} {L('absent', 'অনুপস্থিত')}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">
                      <Clock className="size-3" /> {L('Pending', 'বাকি')}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card
          title={L('Tuition billed vs collected', 'বিলকৃত বনাম আদায়কৃত বেতন')}
          subtitle={L('Last 6 months', 'শেষ ৬ মাস')}
          actions={<Legend items={[{ label: L('Billed', 'বিল'), color: 'track' }, { label: L('Collected', 'আদায়'), color: 'data' }]} />}
        >
          <ColumnChart
            data={f.trend.map((t) => ({
              label: shortMonth(t.period),
              value: t.collected,
              track: t.billed,
              tip: [shortMonth(t.period), `${L('Collected', 'আদায়')} ${money(t.collected)}`, `${L('Billed', 'বিল')} ${money(t.billed)}`],
            }))}
            format={money}
            ariaLabel="Tuition billed vs collected"
          />
        </Card>
        <Card title={L('Money & messages', 'টাকা ও বার্তা')}>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{L('Collected today', 'আজ আদায়')}</dt>
              <dd className="num font-semibold text-navy">
                {money(f.today.amount)} <span className="font-normal text-muted">({num(f.today.count)})</span>
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{L('Received this month', 'এ মাসে জমা')}</dt>
              <dd className="num font-semibold text-navy">{money(f.cash_received)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{L('SMS sent this month', 'এ মাসে এসএমএস')}</dt>
              <dd className="num font-semibold text-navy">
                {num(d.sms.count)} <span className="font-normal text-muted">· {money(d.sms.cost)}</span>
              </dd>
            </div>
            <div className="border-t border-line pt-3">
              <dt className="text-muted">{L('Pathshala360 subscription', 'পাঠশালা৩৬০ সাবস্ক্রিপশন')}</dt>
              <dd className="mt-0.5 text-xs text-muted">
                <span className="num text-base font-semibold text-navy">{money(d.subscription.monthly)}</span> / {L('month', 'মাস')} = {num(d.subscription.active_students)} ×{' '}
                {money(d.subscription.rate)}
              </dd>
            </div>
          </dl>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Link to="/fees?tab=collect">
              <Button className="w-full" icon={Wallet} size="sm">
                {L('Collect fee', 'ফি গ্রহণ')}
              </Button>
            </Link>
            <Link to="/fees?tab=dues">
              <Button className="w-full" variant="secondary" icon={MessageSquare} size="sm">
                {L('Due reminders', 'বকেয়া রিমাইন্ডার')}
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card
          title={L('Students needing attention', 'যাদের দিকে নজর দরকার')}
          subtitle={L('Below the minimum attendance or absent 3+ days in a row', 'ন্যূনতম উপস্থিতির নিচে বা টানা ৩+ দিন অনুপস্থিত')}
        >
          {d.at_risk.length ? (
            <Table>
              <thead>
                <tr>
                  <Th>{L('Student', 'শিক্ষার্থী')}</Th>
                  <Th>{L('Class', 'শ্রেণি')}</Th>
                  <Th className="text-right">{L('Attendance', 'উপস্থিতি')}</Th>
                  <Th>{L('Flag', 'সতর্কতা')}</Th>
                </tr>
              </thead>
              <tbody>
                {d.at_risk.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      <Link to={`/students/${r.id}`} className="font-semibold text-navy hover:underline">
                        {nm(r)}
                      </Link>
                    </Td>
                    <Td className="text-muted">
                      {r.class_name}-{r.section_name} · {L('Roll', 'রোল')} {num(r.roll)}
                    </Td>
                    <Td className="num text-right font-semibold">{pct(r.percent)}</Td>
                    <Td>
                      {r.consecutive_absences >= 3 ? (
                        <Badge tone="bad">
                          {num(r.consecutive_absences)} {L('days absent', 'দিন অনুপস্থিত')}
                        </Badge>
                      ) : (
                        <Badge tone="warn">{L('Low attendance', 'কম উপস্থিতি')}</Badge>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <Empty icon={CheckCircle2} title={L('Everyone is on track', 'সবাই ঠিক আছে')} />
          )}
        </Card>
        <Card
          title={L('Pass rate by class', 'শ্রেণিভিত্তিক পাসের হার')}
          subtitle={d.exams.by_class[0] ? d.exams.by_class[0].name : L('No published results yet', 'এখনো ফলাফল প্রকাশ হয়নি')}
          actions={
            <Link to="/exams">
              <Button size="sm" variant="secondary" icon={GraduationCap}>
                {L('Exams', 'পরীক্ষা')}
              </Button>
            </Link>
          }
        >
          {d.exams.by_class.length ? (
            <>
              <BarList data={d.exams.by_class.map((e) => ({ label: e.class_name, value: e.pass_rate }))} format={pct} max={100} />
              <p className="mt-4 text-xs text-muted">
                {L('GPA 5.00 (golden):', 'জিপিএ ৫.০০:')} <span className="num font-semibold text-navy">{num(d.exams.by_class.reduce((a, e) => a + e.golden, 0))}</span>
                {d.exams.drafts > 0 && (
                  <>
                    {' · '}
                    {num(d.exams.drafts)} {L('exams in progress', 'পরীক্ষা চলমান')}
                  </>
                )}
              </p>
            </>
          ) : (
            <Empty icon={GraduationCap} title={L('No results yet', 'ফলাফল নেই')} />
          )}
          {user.role === 'headteacher' && d.exams.drafts > 0 && (
            <Link to="/exams" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
              {L('Review & publish results', 'ফলাফল যাচাই ও প্রকাশ')} <ArrowRight className="size-4" />
            </Link>
          )}
        </Card>
      </div>
    </>
  );
}

function TeacherDashboard({ d }) {
  const { L, num, pct, nm } = useLang();
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('My class', 'আমার শ্রেণি')} value={d.my_sections.map((s) => `${s.class_name.replace('Class ', '')}-${s.name}`).join(', ') || '—'} sub={L('Class teacher', 'শ্রেণি শিক্ষক')} icon={Users} />
        <Stat label={L('Periods today', 'আজকের ক্লাস')} value={num(d.today_periods.length)} sub={`${num(d.weekly_periods)} ${L('per week', 'প্রতি সপ্তাহে')}`} icon={Clock} tone="accent" />
        <Stat label={L('Marks to enter', 'নম্বর এন্ট্রি বাকি')} value={num(d.pending_marks.length)} sub={L('subject sheets', 'বিষয় শিট')} icon={BookOpenCheck} tone="warn" />
        <Stat label={L('Students at risk', 'ঝুঁকিতে শিক্ষার্থী')} value={num(d.at_risk.length)} sub={L('low attendance / absences', 'কম উপস্থিতি / অনুপস্থিতি')} icon={AlertTriangle} tone="bad" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title={L('Roll call', 'হাজিরা')} subtitle={d.school_day ? L('Your class today', 'আজ আপনার শ্রেণি') : L('No school today', 'আজ স্কুল বন্ধ')}>
          {d.my_sections.length ? (
            <ul className="space-y-3">
              {d.my_sections.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white px-4 py-3">
                  <div>
                    <p className="font-semibold text-navy">
                      {s.class_name} – {s.name}
                    </p>
                    <p className="text-xs text-muted">
                      {num(s.students)} {L('students', 'শিক্ষার্থী')}
                    </p>
                  </div>
                  {s.marked > 0 ? (
                    <Badge tone="ok">
                      <CheckCircle2 className="size-3" /> {L('Done', 'সম্পন্ন')} · {num(s.absent)} {L('absent', 'অনুপস্থিত')}
                    </Badge>
                  ) : d.school_day ? (
                    <Link to={`/attendance?section=${s.id}`}>
                      <Button size="sm" variant="accent" icon={CalendarCheck}>
                        {L('Take attendance', 'হাজিরা নিন')}
                      </Button>
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <Empty title={L('You are not a class teacher', 'আপনি শ্রেণি শিক্ষক নন')} />
          )}
        </Card>
        <Card title={L("Today's periods", 'আজকের ক্লাস')}>
          {d.today_periods.length ? (
            <ol className="space-y-2">
              {d.today_periods.map((p) => (
                <li key={p.id} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm">
                  <span className="num text-xs text-muted">{p.time}</span>
                  <span className="font-semibold text-navy">{nm(p, 'subject_name')}</span>
                  <Badge tone="brand">
                    {p.class_name.replace('Class ', '')}-{p.section_name}
                  </Badge>
                </li>
              ))}
            </ol>
          ) : (
            <Empty icon={Clock} title={L('No periods today', 'আজ কোনো ক্লাস নেই')} />
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title={L('Marks entry pending', 'নম্বর এন্ট্রি বাকি')}>
          {d.pending_marks.length ? (
            <ul className="divide-y divide-line">
              {d.pending_marks.map((p) => (
                <li key={`${p.exam_id}-${p.section_id}-${p.subject_id}`} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-navy">
                      {p.subject_name} · {p.class_name}-{p.section_name}
                    </p>
                    <p className="text-xs text-muted">
                      {p.exam_name} {p.year}
                    </p>
                    <ProgressBar className="mt-1.5" value={(p.entered / p.students) * 100} tone="warn" />
                  </div>
                  <Link to={`/exams/${p.exam_id}?section=${p.section_id}&subject=${p.subject_id}`}>
                    <Button size="sm" variant="secondary">
                      {num(p.entered)}/{num(p.students)}
                    </Button>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CheckCircle2} title={L('All marks entered', 'সব নম্বর দেওয়া হয়েছে')} />
          )}
        </Card>
        <Card title={L('Students needing attention', 'যাদের দিকে নজর দরকার')}>
          {d.at_risk.length ? (
            <ul className="divide-y divide-line">
              {d.at_risk.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <Link to={`/students/${r.id}`} className="font-semibold text-navy hover:underline">
                    {nm(r)} <span className="font-normal text-muted">({r.class_name}-{r.section_name})</span>
                  </Link>
                  {r.consecutive_absences >= 3 ? (
                    <Badge tone="bad">
                      {num(r.consecutive_absences)} {L('days absent', 'দিন অনুপস্থিত')}
                    </Badge>
                  ) : (
                    <Badge tone="warn">{pct(r.percent)}</Badge>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CheckCircle2} title={L('Everyone is on track', 'সবাই ঠিক আছে')} />
          )}
        </Card>
      </div>
      <NoticeList notices={d.notices} />
    </>
  );
}

function NoticeList({ notices }) {
  const { L, date } = useLang();
  if (!notices?.length) return null;
  return (
    <Card
      className="mt-5"
      title={L('Latest notices', 'সর্বশেষ নোটিশ')}
      actions={
        <Link to="/notices" className="text-sm font-semibold text-brand hover:underline">
          {L('All notices', 'সব নোটিশ')}
        </Link>
      }
    >
      <ul className="space-y-3">
        {notices.map((n) => (
          <li key={n.id} className="flex gap-3">
            <Megaphone className="mt-0.5 size-4 shrink-0 text-accent-deep" />
            <div>
              <p className="text-sm font-semibold text-navy">
                {n.title} <span className="font-normal text-muted">· {date(n.created_at)}</span>
              </p>
              <p className="text-sm text-muted">{n.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function StudyNestCard({ enabled }) {
  const { L } = useLang();
  return (
    <Card
      className="mb-5"
      title="StudyNest"
      actions={enabled && (
        <a href="/api/auth/studynest/launch">
          <Button size="sm" icon={BookOpenCheck}>{L('Open StudyNest', 'StudyNest খুলুন')}</Button>
        </a>
      )}
    >
      <p className="text-sm text-muted">
        {enabled
          ? L('Continue to your StudyNest planner with your school sign-in.', 'স্কুলের লগইন ব্যবহার করে StudyNest planner-এ যান।')
          : L('StudyNest sign-in is not configured yet. Ask your school administrator to finish the SSO setup.', 'StudyNest sign-in এখনো সেটআপ করা হয়নি। SSO setup সম্পন্ন করতে স্কুল administrator-কে বলুন।')}
      </p>
    </Card>
  );
}

function FamilyDashboard({ d, user }) {
  const { L, num, pct, money, gpa, date, nm } = useLang();
  return (
    <>
      {user.role === 'student' && <StudyNestCard enabled={user.studynest_enabled} />}
      <FamilyTimetable />
      <div className="grid gap-5 lg:grid-cols-2">
        {d.children.map((c) => (
          <Card
            key={c.id}
            title={nm(c)}
            subtitle={`${c.class_name} – ${c.section_name} · ${L('Roll', 'রোল')} ${num(c.roll)} · ${c.student_code}`}
            actions={d.school_day && <AttendanceBadge status={c.today_status} />}
          >
            {c.below_minimum && (
              <Notice tone="warn" icon={AlertTriangle} className="mb-4">
                {L(`Attendance is below the school's minimum of ${d.min_attendance}%.`, `উপস্থিতি স্কুলের ন্যূনতম ${d.min_attendance}% এর নিচে।`)}
              </Notice>
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg bg-white p-3">
                <p className="text-xs text-muted">{L('Attendance (year)', 'উপস্থিতি (বছর)')}</p>
                <p className="num text-xl font-bold text-navy">{pct(c.attendance_year.percent)}</p>
                <p className="text-xs text-muted">
                  {L('This month', 'এ মাসে')} {pct(c.attendance_month.percent)}
                </p>
              </div>
              <div className="rounded-lg bg-white p-3">
                <p className="text-xs text-muted">{L('Fees due', 'বকেয়া ফি')}</p>
                <p className={`num text-xl font-bold ${c.balance.due ? 'text-bad' : 'text-ok'}`}>{money(c.balance.due)}</p>
                <p className="text-xs text-muted">
                  {c.balance.advance ? `${L('Advance', 'অগ্রিম')} ${money(c.balance.advance)}` : c.next_due ? `${L('Due', 'শেষ তারিখ')} ${date(c.next_due.due_date)}` : L('All paid', 'সব পরিশোধিত')}
                </p>
              </div>
              <div className="rounded-lg bg-white p-3">
                <p className="text-xs text-muted">{L('Latest GPA', 'সর্বশেষ জিপিএ')}</p>
                <p className="num text-xl font-bold text-navy">{c.latest_result ? gpa(c.latest_result.gpa) : '—'}</p>
                <p className="truncate text-xs text-muted">{c.latest_result ? `${c.latest_result.grade} · ${c.latest_result.name}` : L('No result yet', 'ফলাফল নেই')}</p>
              </div>
            </div>
            <Link to={`/child/${c.id}`} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
              {L('Attendance, results & fees', 'হাজিরা, ফলাফল ও ফি')} <ArrowRight className="size-4" />
            </Link>
          </Card>
        ))}
      </div>
      <NoticeList notices={d.notices} />
    </>
  );
}

export default function Dashboard() {
  const { user, meta } = useAuth();
  const { L, nm, date } = useLang();
  const { data, error, loading, reload } = useApi('/dashboard');
  return (
    <>
      <PageHeader
        eyebrow={meta?.school ? nm(meta.school) : 'Pathshala360'}
        title={`${L('Welcome', 'স্বাগতম')}, ${nm(user)}`}
        subtitle={data ? date(data.today) : ''}
      />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data?.role === 'manager' && <ManagerDashboard d={data} />}
      {data?.role === 'teacher' && <TeacherDashboard d={data} />}
      {data?.role === 'family' && <FamilyDashboard d={data} user={user} />}
    </>
  );
}
