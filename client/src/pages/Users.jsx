import { useState } from 'react';
import { UserPlus, KeyRound, Power, Search, X } from 'lucide-react';
import { useApi, api, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLang, useRoleLabel } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Badge, Loading, ErrorBox, Table, Th, Td, Modal, Field, Input, Select, useAction } from '../components/ui.jsx';

function StudentLinker({ value, onChange, single }) {
  const { L, nm } = useLang();
  const [q, setQ] = useState('');
  const { data } = useApi(q.length >= 2 ? `/students${qs({ q })}` : null);
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {value.map((s) => (
          <Badge key={s.id} tone="brand">
            {nm(s)} ({s.student_code})
            <button type="button" onClick={() => onChange(value.filter((x) => x.id !== s.id))} aria-label="Remove">
              <X className="size-3" />
            </button>
          </Badge>
        ))}
      </div>
      {!(single && value.length) && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder={L('Search student…', 'শিক্ষার্থী খুঁজুন…')} value={q} onChange={(e) => setQ(e.target.value)} />
          {q.length >= 2 && data && (
            <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-lg">
              {data.slice(0, 10).map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left text-sm hover:bg-sand"
                    onClick={() => {
                      if (!value.some((x) => x.id === s.id)) onChange([...value, s]);
                      setQ('');
                    }}
                  >
                    <span className="font-semibold text-navy">{nm(s)}</span>{' '}
                    <span className="text-xs text-muted">
                      {s.student_code} · {s.class_name}-{s.section_name}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function NewUser({ open, onClose, onDone }) {
  const { user } = useAuth();
  const { L } = useLang();
  const roleLabel = useRoleLabel();
  const [form, setForm] = useState({ role: 'teacher', name: '', name_bn: '', email: '', phone: '', password: '' });
  const [students, setStudents] = useState([]);
  const [run, busy] = useAction();
  const roles = ['teacher', 'parent', 'student', ...(user.role === 'headteacher' ? ['staff'] : [])];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={L('New user account', 'নতুন ব্যবহারকারী')}
      footer={
        <Button
          loading={busy}
          onClick={async () => {
            const ok = await run(() => api('/users', { method: 'POST', body: { ...form, student_ids: students.map((s) => s.id) } }), L('Account created. Share the email and password with the user.', 'অ্যাকাউন্ট তৈরি হয়েছে। ইমেইল ও পাসওয়ার্ড ব্যবহারকারীকে দিন।'));
            if (ok) {
              onDone();
              onClose();
            }
          }}
        >
          {L('Create account', 'অ্যাকাউন্ট তৈরি')}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={L('Role', 'ভূমিকা')}>
          <Select value={form.role} onChange={(e) => { setForm({ ...form, role: e.target.value }); setStudents([]); }}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={L('Mobile', 'মোবাইল')}>
          <Input value={form.phone} onChange={set('phone')} placeholder="017XXXXXXXX" />
        </Field>
        <Field label={L('Name (English)', 'নাম (ইংরেজি)')}>
          <Input value={form.name} onChange={set('name')} />
        </Field>
        <Field label={L('Name (Bangla)', 'নাম (বাংলা)')}>
          <Input value={form.name_bn} onChange={set('name_bn')} />
        </Field>
        <Field label={L('Email (login)', 'ইমেইল (লগইন)')}>
          <Input type="email" value={form.email} onChange={set('email')} />
        </Field>
        <Field label={L('Initial password', 'প্রাথমিক পাসওয়ার্ড')} hint={L('8+ characters, letters and numbers', '৮+ অক্ষর, অক্ষর ও সংখ্যা')}>
          <Input value={form.password} onChange={set('password')} />
        </Field>
        {['parent', 'student'].includes(form.role) && (
          <Field label={form.role === 'parent' ? L('Children', 'সন্তান') : L('Student record', 'শিক্ষার্থীর রেকর্ড')} className="sm:col-span-2">
            <StudentLinker value={students} onChange={setStudents} single={form.role === 'student'} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function ResetPassword({ target, onClose }) {
  const { L } = useLang();
  const [password, setPassword] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${L('Reset password', 'পাসওয়ার্ড রিসেট')} · ${target.name}`}
      footer={
        <Button
          loading={busy}
          disabled={password.length < 8}
          onClick={async () => {
            const ok = await run(() => api(`/users/${target.id}/password`, { method: 'POST', body: { password } }), L('Password reset; the user is signed out everywhere.', 'পাসওয়ার্ড রিসেট হয়েছে; ব্যবহারকারী সব জায়গা থেকে সাইন আউট।'));
            if (ok) onClose();
          }}
        >
          {L('Reset', 'রিসেট')}
        </Button>
      }
    >
      <Field label={L('New password', 'নতুন পাসওয়ার্ড')}>
        <Input value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
    </Modal>
  );
}

export default function Users() {
  const { user } = useAuth();
  const { L, num, dateTime, nm } = useLang();
  const roleLabel = useRoleLabel();
  const [role, setRole] = useState('');
  const [create, setCreate] = useState(false);
  const [reset, setReset] = useState(null);
  const { data, error, reload } = useApi(`/users${qs({ role })}`);
  const [run] = useAction();
  const canManage = (u) => u.id !== user.id && (u.role !== 'headteacher' || user.role === 'headteacher');

  return (
    <>
      <PageHeader
        eyebrow={L('Accounts & access', 'অ্যাকাউন্ট ও প্রবেশাধিকার')}
        title={L('Users', 'ব্যবহারকারী')}
        subtitle={L('Every person has their own login. What they can see depends on their role.', 'প্রত্যেকের আলাদা লগইন। ভূমিকা অনুযায়ী তারা তথ্য দেখতে পান।')}
        actions={
          <Button icon={UserPlus} variant="accent" onClick={() => setCreate(true)}>
            {L('New user', 'নতুন ব্যবহারকারী')}
          </Button>
        }
      />
      <Card
        actions={
          <Select value={role} onChange={(e) => setRole(e.target.value)} className="w-44">
            <option value="">{L('All roles', 'সব ভূমিকা')}</option>
            {['headteacher', 'staff', 'teacher', 'parent', 'student'].map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </Select>
        }
        title={data ? `${num(data.length)} ${L('accounts', 'অ্যাকাউন্ট')}` : ''}
      >
        <ErrorBox error={error} />
        {!data ? (
          <Loading />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{L('Name', 'নাম')}</Th>
                <Th>{L('Role', 'ভূমিকা')}</Th>
                <Th>{L('Login', 'লগইন')}</Th>
                <Th>{L('Linked / load', 'সংযুক্ত / কাজের চাপ')}</Th>
                <Th>{L('Last sign-in', 'সর্বশেষ সাইন-ইন')}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id} className={u.status === 'disabled' ? 'opacity-50' : ''}>
                  <Td>
                    <span className="font-semibold text-navy">{nm(u)}</span>
                    {u.status === 'disabled' && (
                      <Badge tone="bad" className="ml-2">
                        {L('Disabled', 'নিষ্ক্রিয়')}
                      </Badge>
                    )}
                  </Td>
                  <Td>
                    <Badge tone={u.role === 'headteacher' ? 'accent' : u.role === 'staff' ? 'brand' : 'neutral'}>{roleLabel(u.role)}</Badge>
                  </Td>
                  <Td>
                    <span className="block">{u.email}</span>
                    {u.phone && <span className="num text-xs text-muted">{u.phone}</span>}
                  </Td>
                  <Td className="text-xs text-muted">
                    {u.students.length > 0 && u.students.map((s) => s.name).join(', ')}
                    {u.weekly_periods !== undefined && (
                      <span className={u.weekly_periods > 32 ? 'font-semibold text-bad' : ''}>
                        {num(u.weekly_periods)} {L('periods/week', 'পিরিয়ড/সপ্তাহ')}
                      </span>
                    )}
                  </Td>
                  <Td className="text-xs text-muted">{u.last_login_at ? dateTime(u.last_login_at) : L('Never', 'কখনো না')}</Td>
                  <Td className="text-right whitespace-nowrap">
                    {canManage(u) && (
                      <>
                        <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setReset(u)} title={L('Reset password', 'পাসওয়ার্ড রিসেট')} />
                        <Button
                          size="sm"
                          variant={u.status === 'active' ? 'dangerGhost' : 'ghost'}
                          icon={Power}
                          title={u.status === 'active' ? L('Disable', 'নিষ্ক্রিয়') : L('Enable', 'সক্রিয়')}
                          onClick={() =>
                            run(() => api(`/users/${u.id}`, { method: 'PUT', body: { status: u.status === 'active' ? 'disabled' : 'active' } }), L('Updated.', 'হালনাগাদ হয়েছে।')).then(reload)
                          }
                        />
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {create && <NewUser open onClose={() => setCreate(false)} onDone={reload} />}
      {reset && <ResetPassword target={reset} onClose={() => setReset(null)} />}
    </>
  );
}
