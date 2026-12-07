import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCheck, Save, CalendarX, MessageSquare, AlertTriangle, Lock } from 'lucide-react';
import { useApi, api, qs } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang, todayDhaka, currentPeriod } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Select, Input, Tabs, Loading, ErrorBox, Empty, Notice, Badge, Table, Th, Td, cx, useToast } from '../components/ui.jsx';

const OPTIONS = [
  { s: 'P', en: 'Present', bn: 'উপস্থিত', on: 'bg-ok text-white border-ok' },
  { s: 'L', en: 'Late', bn: 'দেরি', on: 'bg-accent text-white border-accent' },
  { s: 'A', en: 'Absent', bn: 'অনুপস্থিত', on: 'bg-bad text-white border-bad' },
  { s: 'E', en: 'Leave', bn: 'ছুটি', on: 'bg-brand text-white border-brand' },
];

function useDefaultSection() {
  const { meta, user } = useAuth();
  const [params] = useSearchParams();
  const fromQuery = params.get('section');
  if (fromQuery) return fromQuery;
  const own = meta.sections.find((s) => s.class_teacher_id === user.id);
  return String((own ?? meta.sections[0])?.id ?? '');
}

function TakeAttendance() {
  const { meta, user } = useAuth();
  const { L, num, nm, date: fmtDate } = useLang();
  const toast = useToast();
  const [sectionId, setSectionId] = useState(useDefaultSection());
  const [date, setDate] = useState(todayDhaka());
  const { data, error, loading, reload } = useApi(sectionId ? `/attendance/sheet${qs({ section_id: sectionId, date })}` : null);
  const [marks, setMarks] = useState({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (data) setMarks(Object.fromEntries(data.students.map((s) => [s.id, s.status])));
    setResult(null);
  }, [data]);

  const counts = useMemo(() => {
    const c = { P: 0, L: 0, A: 0, E: 0, none: 0 };
    for (const s of data?.students ?? []) c[marks[s.id] ?? 'none'] += 1;
    return c;
  }, [marks, data]);

  const sections = isManager(user) ? meta.sections : meta.sections.filter((s) => meta.my_section_ids.includes(s.id));
  const readOnly = !data?.can_mark || !!data?.closed;

  const save = async () => {
    setSaving(true);
    try {
      const out = await api('/attendance', {
        method: 'POST',
        body: { section_id: Number(sectionId), date, entries: data.students.map((s) => ({ student_id: s.id, status: marks[s.id] })) },
      });
      setResult(out);
      toast(
        'success',
        L(
          `Saved. ${out.counts.A} absent${out.sms_queued ? `, ${out.sms_queued} SMS sent to guardians` : ''}.`,
          `সংরক্ষিত। ${out.counts.A} জন অনুপস্থিত${out.sms_queued ? `, ${out.sms_queued}টি এসএমএস পাঠানো হয়েছে` : ''}।`,
        ),
      );
      reload();
    } catch (err) {
      toast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Card>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto]">
          <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label={L('Section', 'শাখা')}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.class_name} – {s.name} {s.class_teacher_name ? `· ${s.class_teacher_name}` : ''}
              </option>
            ))}
          </Select>
          <Input type="date" value={date} max={todayDhaka()} onChange={(e) => setDate(e.target.value)} disabled={!isManager(user)} aria-label={L('Date', 'তারিখ')} />
          <Button variant="secondary" icon={CheckCheck} disabled={readOnly || !data} onClick={() => setMarks(Object.fromEntries(data.students.map((s) => [s.id, marks[s.id] && marks[s.id] !== 'P' ? marks[s.id] : 'P'])))}>
            {L('Rest present', 'বাকি সবাই উপস্থিত')}
          </Button>
        </div>
      </Card>

      <div className="mt-5">
        <ErrorBox error={error} onRetry={reload} />
        {loading && !data && <Loading />}
        {data && (
          <>
            {data.closed && (
              <Notice tone="warn" icon={CalendarX} className="mb-4">
                {L('School is closed on this date.', 'এই তারিখে স্কুল বন্ধ।')} {data.closed}
              </Notice>
            )}
            {!data.closed && !data.can_mark && (
              <Notice icon={Lock} className="mb-4">
                {date !== todayDhaka()
                  ? L("Only the head teacher or office can change a past day's attendance.", 'আগের দিনের হাজিরা শুধু প্রধান শিক্ষক বা অফিস পরিবর্তন করতে পারেন।')
                  : L('Only the class teacher of this section can take attendance.', 'শুধু এই শাখার শ্রেণি শিক্ষক হাজিরা নিতে পারেন।')}
              </Notice>
            )}
            {data.is_marked && (
              <p className="mb-3 text-sm text-muted">
                {L('Taken by', 'নিয়েছেন')} <strong className="text-navy">{data.marked_by}</strong> · {fmtDate(data.date)}
              </p>
            )}
            {result?.alerts?.length > 0 && (
              <Notice tone="bad" icon={AlertTriangle} className="mb-4">
                {L('Absent 3+ days in a row: ', 'টানা ৩+ দিন অনুপস্থিত: ')}
                {result.alerts.map((a) => `${a.name} (${a.consecutive_absences})`).join(', ')}. {L('Please call the guardian.', 'অভিভাবককে ফোন করুন।')}
              </Notice>
            )}
            {data.students.length === 0 ? (
              <Empty title={L('No students in this section', 'এই শাখায় শিক্ষার্থী নেই')} />
            ) : (
              <Card bodyClass="p-0">
                <ul className="divide-y divide-line">
                  {data.students.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                      <span className="num grid size-9 shrink-0 place-items-center rounded-lg bg-sand text-sm font-bold text-navy">{num(s.roll)}</span>
                      <span className="min-w-0 flex-1 text-sm font-semibold text-navy">{nm(s)}</span>
                      <div className="flex gap-1.5" role="radiogroup" aria-label={nm(s)}>
                        {OPTIONS.map((o) => (
                          <button
                            key={o.s}
                            type="button"
                            role="radio"
                            aria-checked={marks[s.id] === o.s}
                            disabled={readOnly}
                            onClick={() => setMarks((m) => ({ ...m, [s.id]: o.s }))}
                            title={L(o.en, o.bn)}
                            className={cx(
                              'h-9 min-w-9 rounded-lg border px-2.5 text-sm font-bold transition-colors disabled:cursor-not-allowed',
                              marks[s.id] === o.s ? o.on : 'border-line bg-white text-muted hover:border-navy/40',
                            )}
                          >
                            <span className="sm:hidden">{o.s}</span>
                            <span className="hidden sm:inline">{L(o.en, o.bn)}</span>
                          </button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {!readOnly && data.students.length > 0 && (
              <div className="sticky bottom-16 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper/95 px-4 py-3 shadow-lg backdrop-blur lg:bottom-4">
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge tone="ok">P {num(counts.P)}</Badge>
                  <Badge tone="warn">L {num(counts.L)}</Badge>
                  <Badge tone="bad">A {num(counts.A)}</Badge>
                  <Badge tone="brand">E {num(counts.E)}</Badge>
                  {counts.none > 0 && <Badge>{L('Not marked', 'বাকি')} {num(counts.none)}</Badge>}
                </div>
                <div className="flex items-center gap-3">
                  {counts.A > 0 && date === todayDhaka() && meta.school && (
                    <span className="hidden items-center gap-1 text-xs text-muted sm:flex">
                      <MessageSquare className="size-3.5" /> {L('Guardians of absent students get an SMS', 'অনুপস্থিতদের অভিভাবক এসএমএস পাবেন')}
                    </span>
                  )}
                  <Button icon={Save} loading={saving} disabled={counts.none > 0} onClick={save}>
                    {data.is_marked ? L('Update attendance', 'হালনাগাদ করুন') : L('Save attendance', 'হাজিরা সংরক্ষণ')}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function Register() {
  const { meta, user } = useAuth();
  const { L, num, pct, nm } = useLang();
  const [sectionId, setSectionId] = useState(useDefaultSection());
  const [month, setMonth] = useState(currentPeriod());
  const { data, error, loading } = useApi(sectionId ? `/attendance/register${qs({ section_id: sectionId, month })}` : null);
  const sections = isManager(user) ? meta.sections : meta.sections.filter((s) => meta.my_section_ids.includes(s.id));
  const cell = { P: 'text-ok', L: 'text-warn', A: 'bg-bad-soft text-bad font-bold', E: 'text-brand' };
  return (
    <Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.class_name} – {s.name}
            </option>
          ))}
        </Select>
        <Input type="month" value={month} max={currentPeriod()} onChange={(e) => setMonth(e.target.value)} />
      </div>
      <ErrorBox error={error} />
      {loading && !data && <Loading />}
      {data &&
        (data.dates.length === 0 ? (
          <Empty icon={CalendarX} title={L('No attendance this month', 'এ মাসে হাজিরা নেই')} />
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">
              {num(data.school_days)} {L('school days', 'কর্মদিবস')} · {L('class average', 'গড় উপস্থিতি')} <strong className="text-navy">{pct(data.overall.percent)}</strong> · {L('minimum', 'ন্যূনতম')} {pct(data.min_attendance)}
            </p>
            <Table>
              <thead>
                <tr>
                  <Th className="sticky left-0 z-10">{L('Roll · Name', 'রোল · নাম')}</Th>
                  {data.dates.map((d) => (
                    <Th key={d} className="num px-1.5 text-center">
                      {num(Number(d.slice(8)))}
                    </Th>
                  ))}
                  <Th className="text-right">A</Th>
                  <Th className="text-right">%</Th>
                </tr>
              </thead>
              <tbody>
                {data.students.map((s) => (
                  <tr key={s.id}>
                    <Td className="sticky left-0 z-10 bg-paper font-medium whitespace-nowrap text-navy">
                      <span className="num mr-2 text-muted">{num(s.roll)}</span>
                      {nm(s)}
                    </Td>
                    {data.dates.map((d) => (
                      <Td key={d} className={cx('px-1.5 text-center text-xs', cell[s.days[d]])}>
                        {s.days[d] ?? '·'}
                      </Td>
                    ))}
                    <Td className="num text-right">{num(s.stats.A)}</Td>
                    <Td className={cx('num text-right font-semibold', s.below_minimum ? 'text-bad' : 'text-navy')}>{pct(s.stats.percent)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        ))}
    </Card>
  );
}

export default function Attendance() {
  const { L } = useLang();
  const [tab, setTab] = useState('take');
  return (
    <>
      <PageHeader
        eyebrow={L('Daily attendance', 'দৈনিক হাজিরা')}
        title={L('Attendance', 'হাজিরা')}
        subtitle={L('Mark the whole class in about a minute. Guardians of absent students get a same-day SMS in Bangla.', 'এক মিনিটে পুরো ক্লাসের হাজিরা। অনুপস্থিত শিক্ষার্থীর অভিভাবক একই দিনে বাংলায় এসএমএস পান।')}
      />
      <Tabs
        tabs={[
          { id: 'take', label: L('Take attendance', 'হাজিরা নিন') },
          { id: 'register', label: L('Monthly register', 'মাসিক রেজিস্টার') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'take' ? <TakeAttendance /> : <Register />}
    </>
  );
}
