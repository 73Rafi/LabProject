import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Wallet, UserMinus, UserCheck, Phone, MapPin } from 'lucide-react';
import { useApi, api } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Badge, Loading, ErrorBox, Tabs, Stat, Modal, Field, Textarea, Notice, useAction } from '../components/ui.jsx';
import { AttendanceCalendar, ResultsList, FeeLedger } from '../components/StudentViews.jsx';
import StudentForm from '../components/StudentForm.jsx';

function LeaveModal({ student, open, onClose, onDone }) {
  const { L, money } = useLang();
  const { user } = useAuth();
  const [reason, setReason] = useState('');
  const [blocked, setBlocked] = useState(null);
  const [run, busy] = useAction();
  const submit = async (override = false) => {
    try {
      await api(`/students/${student.id}/status`, { method: 'PUT', body: { status: 'left', reason, override_dues: override } });
      onDone();
      onClose();
    } catch (err) {
      if (err.status === 409 && err.details?.due) setBlocked(err.details.due);
      else run(() => Promise.reject(err));
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={L('Issue transfer certificate (TC)', 'ছাড়পত্র (টিসি) প্রদান')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {L('Cancel', 'বাতিল')}
          </Button>
          {blocked && user.role === 'headteacher' ? (
            <Button variant="danger" loading={busy} onClick={() => submit(true)}>
              {L('Override dues & release', 'বকেয়া উপেক্ষা করে ছাড়ুন')}
            </Button>
          ) : (
            <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={() => submit(false)}>
              {L('Mark as left', 'চলে গেছে হিসেবে চিহ্নিত')}
            </Button>
          )}
        </>
      }
    >
      {blocked && (
        <Notice tone="bad" className="mb-3">
          {L(`This student still owes ${money(blocked)}. Collect the dues first.`, `এই শিক্ষার্থীর ${money(blocked)} বকেয়া আছে। আগে বকেয়া আদায় করুন।`)}
        </Notice>
      )}
      <Field label={L('Reason', 'কারণ')}>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={L('e.g. Family moved to Chattogram', 'যেমন: পরিবার চট্টগ্রামে চলে গেছে')} />
      </Field>
    </Modal>
  );
}

export default function StudentProfile() {
  const { id } = useParams();
  const { user } = useAuth();
  const { L, num, pct, money, date, gpa, nm } = useLang();
  const [tab, setTab] = useState('overview');
  const [edit, setEdit] = useState(false);
  const [leave, setLeave] = useState(false);
  const { data: s, error, reload } = useApi(`/students/${id}`);
  const [run] = useAction();
  const manager = isManager(user);

  if (error) return <ErrorBox error={error} />;
  if (!s) return <Loading />;

  const tabs = [
    { id: 'overview', label: L('Overview', 'সারসংক্ষেপ') },
    { id: 'attendance', label: L('Attendance', 'হাজিরা') },
    { id: 'results', label: L('Results', 'ফলাফল') },
    ...(manager ? [{ id: 'fees', label: L('Fees', 'ফি') }] : []),
  ];

  return (
    <>
      <Link to="/students" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
        <ArrowLeft className="size-4" /> {L('All students', 'সব শিক্ষার্থী')}
      </Link>
      <PageHeader
        eyebrow={`${s.student_code} · ${s.class_name} – ${s.section_name} · ${L('Roll', 'রোল')} ${num(s.roll)}`}
        title={nm(s)}
        subtitle={s.status !== 'active' ? `${L('Status', 'অবস্থা')}: ${s.status}${s.left_reason ? ` — ${s.left_reason}` : ''}` : undefined}
        actions={
          manager && (
            <>
              <Button variant="secondary" icon={Pencil} onClick={() => setEdit(true)}>
                {L('Edit', 'সম্পাদনা')}
              </Button>
              <Link to={`/fees?tab=collect&student=${s.id}`}>
                <Button icon={Wallet}>{L('Collect fee', 'ফি গ্রহণ')}</Button>
              </Link>
              {s.status === 'active' ? (
                <Button variant="dangerGhost" icon={UserMinus} onClick={() => setLeave(true)}>
                  TC
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  icon={UserCheck}
                  onClick={() => run(() => api(`/students/${s.id}/status`, { method: 'PUT', body: { status: 'active' } }), L('Re-admitted.', 'পুনরায় ভর্তি হয়েছে।')).then(reload)}
                >
                  {L('Re-admit', 'পুনরায় ভর্তি')}
                </Button>
              )}
            </>
          )
        }
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
          <Card title={L('Profile', 'প্রোফাইল')}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {[
                [L('Name (Bangla)', 'নাম (বাংলা)'), s.name_bn || '—'],
                [L('Gender', 'লিঙ্গ'), s.gender],
                [L('Date of birth', 'জন্ম তারিখ'), date(s.dob)],
                [L('Blood group', 'রক্তের গ্রুপ'), s.blood_group || '—'],
                [L('Religion', 'ধর্ম'), s.religion || '—'],
                [L('Admitted', 'ভর্তি'), date(s.admission_date)],
                [L('Tuition discount', 'বেতন ছাড়'), s.discount_pct ? `${num(s.discount_pct)}% · ${s.discount_reason}` : '—'],
                [L('Login account', 'লগইন অ্যাকাউন্ট'), s.has_login ? L('Yes', 'আছে') : L('No', 'নেই')],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="font-medium text-navy capitalize">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 rounded-lg bg-white p-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">{L('Guardian', 'অভিভাবক')}</p>
              <p className="mt-1 font-semibold text-navy">
                {s.guardian_name} <span className="font-normal text-muted">({s.guardian_relation})</span>
              </p>
              <p className="num mt-1 flex items-center gap-2 text-sm">
                <Phone className="size-3.5 text-muted" />
                <a href={`tel:${s.guardian_phone}`} className="text-brand hover:underline">
                  {s.guardian_phone}
                </a>
              </p>
              {s.address && (
                <p className="mt-1 flex items-center gap-2 text-sm text-muted">
                  <MapPin className="size-3.5" />
                  {s.address}
                </p>
              )}
              {s.guardians.length > 0 && (
                <p className="mt-2 text-xs text-muted">
                  {L('Parent portal:', 'অভিভাবক পোর্টাল:')} {s.guardians.map((g) => g.email).join(', ')}
                </p>
              )}
            </div>
          </Card>
          <div className="grid content-start gap-3 sm:grid-cols-2">
            <Stat label={L('Attendance this year', 'এ বছরের উপস্থিতি')} value={pct(s.attendance.percent)} sub={`${num(s.attendance.A)} ${L('absences', 'অনুপস্থিতি')} · ${num(s.attendance.L)} ${L('late', 'দেরি')}`} tone="ok" />
            <Stat
              label={L('Latest result', 'সর্বশেষ ফলাফল')}
              value={s.latest_result ? `GPA ${gpa(s.latest_result.gpa)}` : '—'}
              sub={s.latest_result ? `${s.latest_result.exam_name} · ${s.latest_result.grade}${s.latest_result.section_position ? ` · ${L('Position', 'মেধাক্রম')} ${num(s.latest_result.section_position)}` : ''}` : ''}
              tone="brand"
            />
            {s.balance && (
              <>
                <Stat label={L('Fees due', 'বকেয়া ফি')} value={money(s.balance.due)} tone={s.balance.due ? 'bad' : 'ok'} />
                <Stat label={L('Advance', 'অগ্রিম')} value={money(s.balance.advance)} tone="accent" />
              </>
            )}
            {s.balance?.due > 0 && (
              <div className="sm:col-span-2">
                <Badge tone="bad">{L('Has outstanding dues', 'বকেয়া আছে')}</Badge>
              </div>
            )}
          </div>
        </div>
      )}
      {tab === 'attendance' && <AttendanceCalendar studentId={s.id} />}
      {tab === 'results' && <ResultsList studentId={s.id} />}
      {tab === 'fees' && <FeeLedger studentId={s.id} />}
      {edit && <StudentForm open student={s} onClose={() => setEdit(false)} onSaved={reload} />}
      {leave && <LeaveModal open student={s} onClose={() => setLeave(false)} onDone={reload} />}
    </>
  );
}
