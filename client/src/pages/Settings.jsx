import { useState } from 'react';
import { Save, Trash2, Plus, ShieldCheck } from 'lucide-react';
import { useApi, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLang, useRoleLabel } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Field, Input, Select, Tabs, Table, Th, Td, Loading, ErrorBox, Empty, Notice, Badge, cx, useAction } from '../components/ui.jsx';

function SchoolSettings() {
  const { meta, refreshMeta } = useAuth();
  const { L, day } = useLang();
  const s = meta.school;
  const [form, setForm] = useState({
    name: s.name,
    name_bn: s.name_bn ?? '',
    address: s.address ?? '',
    phone: s.phone ?? '',
    academic_year: s.academic_year,
    due_day: s.due_day,
    late_fine: s.late_fine,
    min_attendance: s.min_attendance,
    weekly_off: s.weekly_off,
    sms_on_absent: s.sms_on_absent,
    sms_on_result: s.sms_on_result,
    sms_on_payment: s.sms_on_payment,
    periods: s.periods,
  });
  const [run, busy] = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const off = form.weekly_off.split(',').filter(Boolean).map(Number);
  const toggleOff = (d) => setForm({ ...form, weekly_off: (off.includes(d) ? off.filter((x) => x !== d) : [...off, d]).join(',') });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={L('School profile', 'স্কুলের তথ্য')}>
        <div className="grid gap-3">
          <Field label={L('Name', 'নাম')}>
            <Input value={form.name} onChange={set('name')} />
          </Field>
          <Field label={L('Name (Bangla)', 'নাম (বাংলা)')}>
            <Input value={form.name_bn} onChange={set('name_bn')} />
          </Field>
          <Field label={L('Address', 'ঠিকানা')}>
            <Input value={form.address} onChange={set('address')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={L('Phone', 'ফোন')}>
              <Input value={form.phone} onChange={set('phone')} />
            </Field>
            <Field label={L('Academic year', 'শিক্ষাবর্ষ')}>
              <Input type="number" value={form.academic_year} onChange={set('academic_year')} />
            </Field>
          </div>
        </div>
      </Card>
      <Card title={L('Rules', 'নিয়ম')}>
        <div className="grid gap-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label={L('Fee due day', 'ফি জমার শেষ দিন')} hint={L('of each month', 'প্রতি মাসের')}>
              <Input type="number" min="1" max="28" value={form.due_day} onChange={set('due_day')} />
            </Field>
            <Field label={L('Late fine (BDT)', 'বিলম্ব জরিমানা')}>
              <Input type="number" min="0" value={form.late_fine} onChange={set('late_fine')} />
            </Field>
            <Field label={L('Min. attendance %', 'ন্যূনতম উপস্থিতি %')}>
              <Input type="number" min="50" max="100" value={form.min_attendance} onChange={set('min_attendance')} />
            </Field>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-navy">{L('Weekly holiday', 'সাপ্তাহিক ছুটি')}</p>
            <div className="flex flex-wrap gap-1.5">
              {[6, 0, 1, 2, 3, 4, 5].map((d) => (
                <button key={d} type="button" onClick={() => toggleOff(d)} className={cx('rounded-lg border px-3 py-1.5 text-sm font-semibold', off.includes(d) ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy')}>
                  {day(d)}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2 rounded-lg bg-white p-3 text-sm">
            <p className="font-medium text-navy">{L('Automatic SMS to guardians', 'অভিভাবকদের স্বয়ংক্রিয় এসএমএস')}</p>
            {[
              ['sms_on_absent', L('When a student is absent', 'শিক্ষার্থী অনুপস্থিত হলে')],
              ['sms_on_result', L('When results are published', 'ফলাফল প্রকাশ হলে')],
              ['sms_on_payment', L('When a payment is received', 'পেমেন্ট গ্রহণ করলে')],
            ].map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-navy" checked={!!form[k]} onChange={set(k)} /> {label}
              </label>
            ))}
          </div>
          <Field label={L('Bell schedule (periods)', 'ঘণ্টার সময়সূচি')} hint={L('One period per line, e.g. 09:00-09:45', 'প্রতি লাইনে একটি পিরিয়ড, যেমন 09:00-09:45')}>
            <textarea
              className="num w-full rounded-lg border border-line bg-white px-3 py-2 text-sm"
              rows={form.periods.length}
              value={form.periods.join('\n')}
              onChange={(e) => setForm({ ...form, periods: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) })}
            />
          </Field>
        </div>
      </Card>
      <div className="lg:col-span-2 flex justify-end">
        <Button
          icon={Save}
          loading={busy}
          onClick={async () => {
            const ok = await run(() => api('/settings', { method: 'PUT', body: form }), L('Settings saved.', 'সেটিংস সংরক্ষিত।'));
            if (ok) refreshMeta();
          }}
        >
          {L('Save settings', 'সেটিংস সংরক্ষণ')}
        </Button>
      </div>
    </div>
  );
}

function ClassesAndSections() {
  const { meta, user, refreshMeta } = useAuth();
  const { L, money, num, nm } = useLang();
  const [fees, setFees] = useState(() => Object.fromEntries(meta.classes.map((c) => [c.id, { monthly_fee: c.monthly_fee, admission_fee: c.admission_fee }])));
  const [secs, setSecs] = useState(() => Object.fromEntries(meta.sections.map((s) => [s.id, { capacity: s.capacity, class_teacher_id: s.class_teacher_id ?? '' }])));
  const [run, busy] = useAction();
  const head = user.role === 'headteacher';
  return (
    <div className="space-y-5">
      <Card title={L('Fee structure', 'ফি কাঠামো')} subtitle={L('Changes apply to future invoices only; issued invoices never change.', 'পরিবর্তন শুধু ভবিষ্যৎ ইনভয়েসে প্রযোজ্য; আগের ইনভয়েস বদলায় না।')}>
        <Table>
          <thead>
            <tr>
              <Th>{L('Class', 'শ্রেণি')}</Th>
              <Th>{L('Monthly tuition', 'মাসিক বেতন')}</Th>
              <Th>{L('Admission fee', 'ভর্তি ফি')}</Th>
              <Th>{L('Subjects', 'বিষয়')}</Th>
              {head && <Th />}
            </tr>
          </thead>
          <tbody>
            {meta.classes.map((c) => (
              <tr key={c.id}>
                <Td className="font-semibold text-navy">{nm(c)}</Td>
                <Td>{head ? <Input type="number" className="w-28" value={fees[c.id].monthly_fee} onChange={(e) => setFees({ ...fees, [c.id]: { ...fees[c.id], monthly_fee: e.target.value } })} /> : money(c.monthly_fee)}</Td>
                <Td>{head ? <Input type="number" className="w-28" value={fees[c.id].admission_fee} onChange={(e) => setFees({ ...fees, [c.id]: { ...fees[c.id], admission_fee: e.target.value } })} /> : money(c.admission_fee)}</Td>
                <Td className="max-w-sm text-xs whitespace-normal text-muted">
                  {meta.subjects
                    .filter((s) => s.class_id === c.id)
                    .map((s) => s.name + (s.is_optional ? ' (4th)' : ''))
                    .join(', ')}
                </Td>
                {head && (
                  <Td>
                    <Button size="sm" variant="secondary" loading={busy} onClick={() => run(() => api(`/classes/${c.id}`, { method: 'PUT', body: fees[c.id] }), L('Fees updated.', 'ফি হালনাগাদ হয়েছে।')).then(refreshMeta)}>
                      {L('Save', 'সংরক্ষণ')}
                    </Button>
                  </Td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card title={L('Sections', 'শাখা')} subtitle={L('A teacher can be class teacher of one section only. Capacity blocks over-admission.', 'একজন শিক্ষক একটি শাখার শ্রেণি শিক্ষক হতে পারেন। আসন সংখ্যার বেশি ভর্তি হবে না।')}>
        <Table>
          <thead>
            <tr>
              <Th>{L('Section', 'শাখা')}</Th>
              <Th>{L('Students', 'শিক্ষার্থী')}</Th>
              <Th>{L('Capacity', 'আসন')}</Th>
              <Th>{L('Class teacher', 'শ্রেণি শিক্ষক')}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {meta.sections.map((s) => (
              <tr key={s.id}>
                <Td className="font-semibold text-navy">
                  {s.class_name} – {s.name}
                </Td>
                <Td className="num">{num(s.students)}</Td>
                <Td>
                  <Input type="number" className="w-24" value={secs[s.id].capacity} onChange={(e) => setSecs({ ...secs, [s.id]: { ...secs[s.id], capacity: e.target.value } })} />
                </Td>
                <Td>
                  <Select className="w-56" value={secs[s.id].class_teacher_id} onChange={(e) => setSecs({ ...secs, [s.id]: { ...secs[s.id], class_teacher_id: e.target.value } })}>
                    <option value="">—</option>
                    {meta.teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {nm(t)}
                      </option>
                    ))}
                  </Select>
                </Td>
                <Td>
                  <Button size="sm" variant="secondary" loading={busy} onClick={() => run(() => api(`/sections/${s.id}`, { method: 'PUT', body: secs[s.id] }), L('Section updated.', 'শাখা হালনাগাদ হয়েছে।')).then(refreshMeta)}>
                    {L('Save', 'সংরক্ষণ')}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

function Holidays() {
  const { L, date } = useLang();
  const { data, error, reload } = useApi('/holidays');
  const [form, setForm] = useState({ date: '', title: '' });
  const [run, busy] = useAction();
  return (
    <Card title={L('Holidays', 'ছুটির দিন')} subtitle={L('Attendance cannot be taken on holidays or the weekly off day.', 'ছুটির দিনে হাজিরা নেওয়া যায় না।')}>
      <div className="mb-4 grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
        <Field label={L('Date', 'তারিখ')}>
          <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <Field label={L('Occasion', 'উপলক্ষ')}>
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Button
          icon={Plus}
          loading={busy}
          disabled={!form.date || !form.title}
          onClick={async () => {
            const ok = await run(() => api('/holidays', { method: 'POST', body: form }), L('Holiday added.', 'ছুটি যোগ হয়েছে।'));
            if (ok) {
              setForm({ date: '', title: '' });
              reload();
            }
          }}
        >
          {L('Add', 'যোগ')}
        </Button>
      </div>
      <ErrorBox error={error} />
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title={L('No holidays this year', 'এ বছরে কোনো ছুটি নেই')} />
      ) : (
        <ul className="divide-y divide-line">
          {data.map((h) => (
            <li key={h.id} className="flex items-center justify-between py-2.5 text-sm">
              <span>
                <strong className="text-navy">{date(h.date)}</strong> · {h.title}
              </span>
              <Button size="sm" variant="dangerGhost" icon={Trash2} onClick={() => run(() => api(`/holidays/${h.id}`, { method: 'DELETE' })).then(reload)} aria-label="Remove" />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AuditLog() {
  const { L, dateTime } = useLang();
  const roleLabel = useRoleLabel();
  const { data, error } = useApi('/audit');
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <Card title={L('Audit log', 'অডিট লগ')} subtitle={L('Every sensitive action: who, what and when. It cannot be edited.', 'প্রতিটি গুরুত্বপূর্ণ কাজ: কে, কী, কখন। এটি সম্পাদনা করা যায় না।')}>
      <Table>
        <thead>
          <tr>
            <Th>{L('Time', 'সময়')}</Th>
            <Th>{L('User', 'ব্যবহারকারী')}</Th>
            <Th>{L('Action', 'কাজ')}</Th>
            <Th>{L('Detail', 'বিস্তারিত')}</Th>
          </tr>
        </thead>
        <tbody>
          {data.map((a) => (
            <tr key={a.id}>
              <Td className="text-xs whitespace-nowrap text-muted">{dateTime(a.created_at)}</Td>
              <Td className="text-sm">
                {a.user_name ?? '—'}
                {a.user_role && <span className="block text-xs text-muted">{roleLabel(a.user_role)}</span>}
              </Td>
              <Td>
                <Badge tone={/void|cancel|unpublish|delete|waive/.test(a.action) ? 'bad' : 'neutral'}>{a.action}</Badge>
              </Td>
              <Td className="num max-w-md text-xs whitespace-normal text-muted">{a.detail}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const { L } = useLang();
  const head = user.role === 'headteacher';
  const [tab, setTab] = useState(head ? 'school' : 'classes');
  const tabs = [
    ...(head ? [{ id: 'school', label: L('School & rules', 'স্কুল ও নিয়ম') }] : []),
    { id: 'classes', label: L('Classes, fees & sections', 'শ্রেণি, ফি ও শাখা') },
    { id: 'holidays', label: L('Holidays', 'ছুটি') },
    ...(head ? [{ id: 'audit', label: L('Audit log', 'অডিট লগ') }] : []),
  ];
  return (
    <>
      <PageHeader eyebrow={L('Administration', 'প্রশাসন')} title={L('Settings', 'সেটিংস')} />
      {!head && (
        <Notice icon={ShieldCheck} className="mb-5">
          {L('School rules and fees can only be changed by the head teacher.', 'স্কুলের নিয়ম ও ফি শুধু প্রধান শিক্ষক পরিবর্তন করতে পারেন।')}
        </Notice>
      )}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'school' && <SchoolSettings />}
      {tab === 'classes' && <ClassesAndSections />}
      {tab === 'holidays' && <Holidays />}
      {tab === 'audit' && <AuditLog />}
    </>
  );
}
