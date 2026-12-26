import { useState } from 'react';
import { Building2, Plus, Receipt, CheckCircle2, Power, TrendingUp } from 'lucide-react';
import { useApi, api } from '../lib/api.js';
import { useLang, currentPeriod, addMonths } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Badge, Stat, Loading, ErrorBox, Table, Th, Td, Modal, Field, Input, ProgressBar, useAction } from '../components/ui.jsx';

function Onboard({ open, onClose, onDone }) {
  const { L } = useLang();
  const [form, setForm] = useState({ name: '', name_bn: '', eiin: '', address: '', phone: '', rate_per_student: 12, head_name: '', head_email: '', head_password: '' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={L('Onboard a new school', 'নতুন স্কুল যুক্ত করুন')}
      footer={
        <Button
          loading={busy}
          onClick={async () => {
            const ok = await run(() => api('/platform/schools', { method: 'POST', body: form }), L('School created with Class 6–10, subjects and head teacher account.', 'স্কুল তৈরি হয়েছে।'));
            if (ok) {
              onDone();
              onClose();
            }
          }}
        >
          {L('Create school', 'স্কুল তৈরি')}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={L('School name', 'স্কুলের নাম')} className="sm:col-span-2">
          <Input value={form.name} onChange={set('name')} />
        </Field>
        <Field label={L('Name (Bangla)', 'নাম (বাংলা)')}>
          <Input value={form.name_bn} onChange={set('name_bn')} />
        </Field>
        <Field label="EIIN" hint={L('6-digit BANBEIS number', '৬ অঙ্কের ব্যানবেইস নম্বর')}>
          <Input value={form.eiin} onChange={set('eiin')} />
        </Field>
        <Field label={L('Address', 'ঠিকানা')}>
          <Input value={form.address} onChange={set('address')} />
        </Field>
        <Field label={L('Rate (BDT / student / month)', 'রেট (টাকা/শিক্ষার্থী/মাস)')}>
          <Input type="number" value={form.rate_per_student} onChange={set('rate_per_student')} />
        </Field>
        <Field label={L('Head teacher name', 'প্রধান শিক্ষকের নাম')}>
          <Input value={form.head_name} onChange={set('head_name')} />
        </Field>
        <Field label={L('Head teacher email', 'প্রধান শিক্ষকের ইমেইল')}>
          <Input type="email" value={form.head_email} onChange={set('head_email')} />
        </Field>
        <Field label={L('Initial password', 'প্রাথমিক পাসওয়ার্ড')}>
          <Input value={form.head_password} onChange={set('head_password')} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Platform() {
  const { L, money, num, month: monthName, date } = useLang();
  const { data, error, reload } = useApi('/platform');
  const [onboard, setOnboard] = useState(false);
  const [period, setPeriod] = useState(currentPeriod());
  const [run, busy] = useAction();
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const t = data.totals;
  const y1 = data.business_case.targets[0];

  return (
    <>
      <PageHeader
        eyebrow="Pathshala360"
        title={L('Schools & billing', 'স্কুল ও বিলিং')}
        subtitle={L('Subscription: BDT 12 per active student per month, all modules included.', 'সাবস্ক্রিপশন: প্রতি সক্রিয় শিক্ষার্থী মাসে ১২ টাকা, সব মডিউলসহ।')}
        actions={
          <Button icon={Plus} variant="accent" onClick={() => setOnboard(true)}>
            {L('Onboard school', 'স্কুল যুক্ত করুন')}
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('Active schools', 'সক্রিয় স্কুল')} value={`${num(t.active_schools)}/${num(t.schools)}`} icon={Building2} />
        <Stat label={L('Students on platform', 'মোট শিক্ষার্থী')} value={num(t.students)} />
        <Stat label={L('Monthly recurring revenue', 'মাসিক আয়')} value={money(t.mrr)} sub={`${L('Annualised', 'বার্ষিক')} ${money(t.arr)}`} icon={TrendingUp} tone="ok" />
        <Stat label={L('Unpaid subscriptions', 'অপরিশোধিত সাবস্ক্রিপশন')} value={money(t.outstanding)} sub={`${L('Collected to date', 'এ পর্যন্ত আদায়')} ${money(t.collected)}`} tone="bad" />
      </div>

      <Card className="mt-5" title={L('Progress against the business case', 'ব্যবসায়িক পরিকল্পনার তুলনায় অগ্রগতি')} subtitle={L(`Investment ${money(data.business_case.investment)} · payback ≈ 20 months`, `বিনিয়োগ ${money(data.business_case.investment)} · পরিশোধকাল ≈ ২০ মাস`)}>
        <div className="grid gap-4 sm:grid-cols-3">
          {data.business_case.targets.map((g) => (
            <div key={g.year} className="rounded-lg bg-white p-4">
              <p className="text-xs font-semibold text-muted uppercase">
                {L('Year', 'বছর')} {num(g.year)}
              </p>
              <p className="mt-1 text-sm text-navy">
                <strong className="num">{num(g.schools)}</strong> {L('schools', 'স্কুল')} · <strong className="num">{num(g.students)}</strong> {L('students', 'শিক্ষার্থী')}
              </p>
              <p className="text-xs text-muted">
                {L('Revenue', 'আয়')} {money(g.revenue)}
              </p>
              <ProgressBar className="mt-2" value={(t.students / g.students) * 100} tone={g === y1 ? 'brand' : 'warn'} />
              <p className="mt-1 text-xs text-muted">
                {num(Math.round((t.students / g.students) * 100))}% {L('of student target', 'শিক্ষার্থী লক্ষ্যমাত্রার')}
              </p>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-5" title={L('Schools', 'স্কুল')}>
        <Table>
          <thead>
            <tr>
              <Th>{L('School', 'স্কুল')}</Th>
              <Th>{L('Head teacher', 'প্রধান শিক্ষক')}</Th>
              <Th className="text-right">{L('Students', 'শিক্ষার্থী')}</Th>
              <Th className="text-right">{L('Monthly fee', 'মাসিক ফি')}</Th>
              <Th className="text-right">{L('SMS this month', 'এ মাসে এসএমএস')}</Th>
              <Th className="text-right">{L('Unpaid', 'অপরিশোধিত')}</Th>
              <Th>{L('Status', 'অবস্থা')}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.schools.map((s) => (
              <tr key={s.id}>
                <Td>
                  <span className="font-semibold text-navy">{s.name}</span>
                  <span className="block text-xs text-muted">
                    EIIN {s.eiin ?? '—'} · {s.address}
                  </span>
                </Td>
                <Td>
                  {s.head_name}
                  <span className="block text-xs text-muted">{s.head_email}</span>
                </Td>
                <Td className="num text-right">{num(s.students)}</Td>
                <Td className="num text-right font-semibold">
                  {money(s.mrr)}
                  <span className="block text-xs font-normal text-muted">× {money(s.rate_per_student)}</span>
                </Td>
                <Td className="num text-right">{num(s.sms_month)}</Td>
                <Td className={`num text-right ${s.unpaid ? 'font-semibold text-bad' : 'text-muted'}`}>{s.unpaid ? money(s.unpaid) : '—'}</Td>
                <Td>
                  <Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge>
                </Td>
                <Td>
                  <Button
                    size="sm"
                    variant={s.status === 'active' ? 'dangerGhost' : 'secondary'}
                    icon={Power}
                    onClick={() =>
                      (s.status !== 'active' || window.confirm(L('Suspend this school? Its users will not be able to sign in.', 'স্কুলটি স্থগিত করবেন? এর ব্যবহারকারীরা সাইন ইন করতে পারবে না।'))) &&
                      run(() => api(`/platform/schools/${s.id}/status`, { method: 'PUT', body: { status: s.status === 'active' ? 'suspended' : 'active' } }), L('Status updated.', 'অবস্থা হালনাগাদ হয়েছে।')).then(reload)
                    }
                  >
                    {s.status === 'active' ? L('Suspend', 'স্থগিত') : L('Activate', 'সক্রিয়')}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card
        className="mt-5"
        title={L('Subscription invoices', 'সাবস্ক্রিপশন ইনভয়েস')}
        actions={
          <div className="flex items-center gap-2">
            <Input type="month" value={period} max={currentPeriod()} min={addMonths(currentPeriod(), -12)} onChange={(e) => setPeriod(e.target.value)} className="w-44" />
            <Button
              icon={Receipt}
              loading={busy}
              onClick={() =>
                run(() => api('/platform/billing', { method: 'POST', body: { period } }), (o) => L(`${o.created} invoices for ${monthName(o.period)} (${o.amount} BDT).`, `${monthName(o.period)}: ${o.created}টি ইনভয়েস (${o.amount} টাকা)।`)).then(reload)
              }
            >
              {L('Bill schools', 'স্কুলগুলোকে বিল')}
            </Button>
          </div>
        }
      >
        <Table>
          <thead>
            <tr>
              <Th>{L('Month', 'মাস')}</Th>
              <Th>{L('School', 'স্কুল')}</Th>
              <Th className="text-right">{L('Students', 'শিক্ষার্থী')}</Th>
              <Th className="text-right">{L('Amount', 'পরিমাণ')}</Th>
              <Th>{L('Status', 'অবস্থা')}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.invoices.map((i) => (
              <tr key={i.id}>
                <Td>{monthName(i.period)}</Td>
                <Td className="font-medium text-navy">{i.school_name}</Td>
                <Td className="num text-right">
                  {num(i.active_students)} × {money(i.rate)}
                </Td>
                <Td className="num text-right font-semibold">{money(i.amount)}</Td>
                <Td>
                  {i.status === 'paid' ? (
                    <Badge tone="ok">
                      <CheckCircle2 className="size-3" /> {L('Paid', 'পরিশোধিত')} {date(i.paid_at)}
                    </Badge>
                  ) : (
                    <Badge tone="bad">{L('Unpaid', 'অপরিশোধিত')}</Badge>
                  )}
                </Td>
                <Td className="text-right">
                  {i.status === 'unpaid' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const reference = window.prompt(L('Payment reference (bank/bKash)', 'পেমেন্ট রেফারেন্স'));
                        if (reference) run(() => api(`/platform/billing/${i.id}/paid`, { method: 'POST', body: { reference } }), L('Marked as paid.', 'পরিশোধিত হিসেবে চিহ্নিত।')).then(reload);
                      }}
                    >
                      {L('Mark paid', 'পরিশোধিত')}
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {onboard && <Onboard open onClose={() => setOnboard(false)} onDone={reload} />}
    </>
  );
}
