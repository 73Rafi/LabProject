import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Wallet, Search, Printer, MessageSquare, Receipt, Gavel, PlusCircle, Ban, BadgeMinus, CalendarRange, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useApi, api, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLang, todayDhaka, currentPeriod, addMonths } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Input, Select, Field, Tabs, Table, Th, Td, Stat, Badge, Loading, ErrorBox, Empty, Notice, Modal, ReasonModal, cx, useAction, useToast } from '../components/ui.jsx';
import { ColumnChart } from '../components/charts.jsx';
import { FeeLedger, METHOD_LABEL } from '../components/StudentViews.jsx';

function Overview() {
  const { L, money, pct, num, month: monthName, dayMonth } = useLang();
  const [period, setPeriod] = useState(currentPeriod());
  const { data, error } = useApi(`/fees/summary${qs({ period })}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-48" />
        {!data.tuition_generated && <Badge tone="warn">{L('Tuition not billed for this month', 'এ মাসের বেতন বিল হয়নি')}</Badge>}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('Billed for the month', 'মাসের বিল')} value={money(data.billed)} sub={`${L('Discounts', 'ছাড়')} ${money(data.discounts)} · ${L('Fines', 'জরিমানা')} ${money(data.fines)}`} icon={Receipt} />
        <Stat label={L('Collected against it', 'এর বিপরীতে আদায়')} value={money(data.collected_against_month)} sub={`${L('Collection rate', 'আদায়ের হার')} ${pct(data.collection_rate)}`} icon={CheckCircle2} tone="ok" />
        <Stat label={L('Cash received in month', 'মাসে মোট জমা')} value={money(data.cash_received)} sub={`${num(data.receipts)} ${L('receipts', 'রসিদ')}`} icon={Wallet} tone="accent" />
        <Stat label={L('All outstanding dues', 'মোট বকেয়া')} value={money(data.outstanding.due)} sub={`${num(data.outstanding.students)} ${L('students', 'শিক্ষার্থী')} · ${money(data.outstanding.overdue)} ${L('overdue', 'মেয়াদোত্তীর্ণ')}`} icon={AlertTriangle} tone="bad" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card title={L('Daily collection', 'দৈনিক আদায়')} subtitle={monthName(period)}>
          {data.daily.length ? (
            <ColumnChart data={data.daily.map((d) => ({ label: dayMonth(d.date).split(' ')[0], value: d.amount, tip: [dayMonth(d.date), money(d.amount)] }))} format={money} ariaLabel="Daily collection" />
          ) : (
            <Empty title={L('No payments in this month', 'এ মাসে কোনো পেমেন্ট নেই')} />
          )}
        </Card>
        <Card title={L('By payment method', 'পেমেন্ট মাধ্যম অনুযায়ী')}>
          {data.by_method.length ? (
            <ul className="space-y-3 text-sm">
              {data.by_method.map((m) => (
                <li key={m.method} className="flex items-center justify-between gap-3">
                  <span className="font-medium text-navy">{METHOD_LABEL[m.method]}</span>
                  <span className="num text-muted">
                    {num(m.count)} × · <strong className="text-navy">{money(m.amount)}</strong>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="—" />
          )}
          <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
            {L(`Tuition is due on day ${data.due_day} of each month; late fine ${money(data.late_fine)}.`, `প্রতি মাসের ${data.due_day} তারিখের মধ্যে বেতন দিতে হয়; বিলম্ব জরিমানা ${money(data.late_fine)}।`)}
          </p>
        </Card>
      </div>
      <Card title={L('Tuition by class', 'শ্রেণিভিত্তিক বেতন')}>
        {data.by_class.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{L('Class', 'শ্রেণি')}</Th>
                <Th className="text-right">{L('Invoices', 'ইনভয়েস')}</Th>
                <Th className="text-right">{L('Billed', 'বিল')}</Th>
                <Th className="text-right">{L('Collected', 'আদায়')}</Th>
                <Th className="text-right">{L('Rate', 'হার')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.by_class.map((c) => (
                <tr key={c.class_id}>
                  <Td className="font-medium text-navy">{c.class_name}</Td>
                  <Td className="num text-right">{num(c.invoices)}</Td>
                  <Td className="num text-right">{money(c.billed)}</Td>
                  <Td className="num text-right">{money(c.collected)}</Td>
                  <Td className="num text-right font-semibold">{pct(c.billed ? Math.round((c.collected * 1000) / c.billed) / 10 : null)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty title={L('No tuition billed for this month', 'এ মাসে বেতন বিল হয়নি')} />
        )}
      </Card>
    </div>
  );
}

function StudentPicker({ value, onChange }) {
  const { L, nm, num } = useLang();
  const [q, setQ] = useState('');
  const { data } = useApi(q.length >= 2 ? `/students${qs({ q })}` : null);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <Input className="pl-9" placeholder={L('Search by name, student ID or guardian phone…', 'নাম, আইডি বা অভিভাবকের ফোন দিয়ে খুঁজুন…')} value={q} onChange={(e) => setQ(e.target.value)} />
      {q.length >= 2 && data && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-lg">
          {data.length === 0 && <li className="px-3 py-2 text-sm text-muted">{L('No match', 'মিল পাওয়া যায়নি')}</li>}
          {data.slice(0, 12).map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={cx('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-sand', value === s.id && 'bg-brand-soft')}
                onClick={() => {
                  onChange(s.id);
                  setQ('');
                }}
              >
                <span>
                  <span className="font-semibold text-navy">{nm(s)}</span>
                  <span className="block text-xs text-muted">
                    {s.student_code} · {s.class_name}-{s.section_name} · {L('Roll', 'রোল')} {num(s.roll)}
                  </span>
                </span>
                {s.due > 0 && <Badge tone="bad">{num(s.due)}</Badge>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PaymentForm({ studentId, onPaid }) {
  const { L, money, nm } = useLang();
  const { user } = useAuth();
  const toast = useToast();
  const { data: ledger } = useApi(`/students/${studentId}/fees`);
  const [form, setForm] = useState({ amount: '', method: 'cash', trx_id: '', paid_on: todayDhaka(), note: '' });
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);

  useEffect(() => {
    if (ledger) setForm((f) => ({ ...f, amount: ledger.totals.due || '' }));
  }, [ledger]);

  const submit = async () => {
    setBusy(true);
    try {
      const out = await api('/fees/payments', { method: 'POST', body: { student_id: studentId, ...form } });
      setReceipt(out);
      setForm((f) => ({ ...f, trx_id: '', note: '' }));
      toast('success', L(`Payment saved: receipt ${out.payment.receipt_no}`, `পেমেন্ট সংরক্ষিত: রসিদ ${out.payment.receipt_no}`));
      onPaid?.();
    } catch (err) {
      toast('error', err.message);
    } finally {
      setBusy(false);
    }
  };
  if (!ledger) return <Loading />;
  const methods = [
    ['cash', L('Cash', 'নগদ')],
    ['bkash', 'bKash'],
    ['nagad', 'Nagad'],
    ['bank', L('Bank', 'ব্যাংক')],
  ];
  const amount = Number(form.amount) || 0;
  const advance = Math.max(0, amount - ledger.totals.due);
  return (
    <Card title={L('Receive payment', 'পেমেন্ট গ্রহণ')} subtitle={`${nm(ledger.student)} · ${ledger.student.class_name}-${ledger.student.section_name} · ${ledger.student.student_code}`}>
      {receipt && (
        <Notice tone="ok" icon={CheckCircle2} className="mb-4">
          {L('Receipt', 'রসিদ')} <strong>{receipt.payment.receipt_no}</strong> · {money(receipt.payment.amount)} ·{' '}
          <Link to={`/fees/receipt/${receipt.payment.id}`} className="font-semibold underline">
            {L('Print receipt', 'রসিদ প্রিন্ট')}
          </Link>
        </Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={L('Amount (BDT)', 'পরিমাণ (টাকা)')} hint={`${L('Current due', 'বর্তমান বকেয়া')}: ${money(ledger.totals.due)}`}>
          <Input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="num text-lg font-semibold" />
        </Field>
        <Field label={L('Payment date', 'পেমেন্টের তারিখ')} hint={user.role === 'headteacher' ? undefined : L('Office can back-date up to 7 days.', 'অফিস সর্বোচ্চ ৭ দিন পেছনের তারিখ দিতে পারে।')}>
          <Input type="date" value={form.paid_on} max={todayDhaka()} onChange={(e) => setForm({ ...form, paid_on: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-medium text-navy">{L('Method', 'মাধ্যম')}</p>
          <div className="grid grid-cols-4 gap-2">
            {methods.map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setForm({ ...form, method: m })}
                className={cx('h-10 rounded-lg border text-sm font-semibold', form.method === m ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy hover:bg-sand')}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {form.method !== 'cash' && (
          <Field
            label={form.method === 'bank' ? L('Bank reference', 'ব্যাংক রেফারেন্স') : L('Transaction ID (TrxID)', 'ট্রানজেকশন আইডি')}
            hint={form.method === 'bkash' ? L('10 letters/digits from the bKash SMS', 'বিকাশ এসএমএস থেকে ১০ অক্ষরের আইডি') : undefined}
          >
            <Input value={form.trx_id} onChange={(e) => setForm({ ...form, trx_id: e.target.value.toUpperCase() })} className="num tracking-wider" />
          </Field>
        )}
        <Field label={L('Note', 'নোট')} className={form.method === 'cash' ? 'sm:col-span-2' : ''}>
          <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 text-sm">
        <span className="text-muted">
          {L('Settles oldest dues first.', 'পুরনো বকেয়া আগে পরিশোধ হবে।')}
          {advance > 0 && <strong className="ml-1 text-ok">{L(`${money(advance)} kept as advance.`, `${money(advance)} অগ্রিম জমা থাকবে।`)}</strong>}
        </span>
        <Button icon={Wallet} variant="accent" loading={busy} disabled={amount <= 0} onClick={submit}>
          {L('Save & make receipt', 'সংরক্ষণ ও রসিদ')} {amount > 0 && money(amount)}
        </Button>
      </div>
    </Card>
  );
}

function AddChargeModal({ studentId, open, onClose, onDone }) {
  const { L } = useLang();
  const [form, setForm] = useState({ kind: 'exam', description: '', amount: '', due_date: '' });
  const [run, busy] = useAction();
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={L('Add a charge', 'চার্জ যোগ করুন')}
      footer={
        <Button
          loading={busy}
          disabled={!form.description || !form.amount}
          onClick={async () => {
            const ok = await run(() => api('/fees/invoices', { method: 'POST', body: { student_id: studentId, ...form } }), L('Charge added.', 'চার্জ যোগ হয়েছে।'));
            if (ok) {
              onDone();
              onClose();
            }
          }}
        >
          {L('Add charge', 'যোগ করুন')}
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label={L('Type', 'ধরন')}>
          <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="exam">{L('Exam fee', 'পরীক্ষার ফি')}</option>
            <option value="admission">{L('Admission / session fee', 'ভর্তি / সেশন ফি')}</option>
            <option value="other">{L('Other', 'অন্যান্য')}</option>
          </Select>
        </Field>
        <Field label={L('Description', 'বিবরণ')}>
          <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={L('e.g. Annual exam fee', 'যেমন: বার্ষিক পরীক্ষার ফি')} />
        </Field>
        <Field label={L('Amount (BDT)', 'পরিমাণ (টাকা)')}>
          <Input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </Field>
        <Field label={L('Due date', 'শেষ তারিখ')} hint={L('Default: 7 days from today', 'ডিফল্ট: আজ থেকে ৭ দিন')}>
          <Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function Collect() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { L } = useLang();
  const studentId = params.get('student') ? Number(params.get('student')) : null;
  const [version, setVersion] = useState(0);
  const [charge, setCharge] = useState(false);
  const [reasonFor, setReasonFor] = useState(null);
  const [run] = useAction();
  const head = user.role === 'headteacher';
  const select = (id) => setParams({ tab: 'collect', student: id });
  const bump = () => setVersion((v) => v + 1);

  return (
    <div className="space-y-5">
      <Card>
        <StudentPicker value={studentId} onChange={select} />
      </Card>
      {!studentId ? (
        <Empty icon={Search} title={L('Find a student to receive a payment', 'পেমেন্ট নিতে শিক্ষার্থী খুঁজুন')} text={L('Type at least 2 letters of the name, ID or phone number.', 'নাম, আইডি বা ফোনের অন্তত ২টি অক্ষর লিখুন।')} />
      ) : (
        <div key={`${studentId}-${version}`} className="space-y-5">
          <PaymentForm studentId={studentId} onPaid={bump} />
          <FeeLedger
            studentId={studentId}
            actions={
              <div className="flex justify-end">
                <Button variant="secondary" icon={PlusCircle} onClick={() => setCharge(true)}>
                  {L('Add charge', 'চার্জ যোগ')}
                </Button>
              </div>
            }
            onInvoiceAction={
              head
                ? (inv) =>
                    inv.status === 'open' && (
                      <span className="inline-flex gap-1">
                        {inv.fine > 0 && inv.state !== 'paid' && (
                          <Button size="sm" variant="ghost" icon={BadgeMinus} onClick={() => setReasonFor({ type: 'waive', inv })} title={L('Waive fine', 'জরিমানা মওকুফ')} />
                        )}
                        {inv.paid === 0 && <Button size="sm" variant="dangerGhost" icon={Ban} onClick={() => setReasonFor({ type: 'cancel', inv })} title={L('Cancel invoice', 'ইনভয়েস বাতিল')} />}
                      </span>
                    )
                : undefined
            }
          />
          <AddChargeModal studentId={studentId} open={charge} onClose={() => setCharge(false)} onDone={bump} />
          <ReasonModal
            open={!!reasonFor}
            onClose={() => setReasonFor(null)}
            title={reasonFor?.type === 'waive' ? L('Waive late fine', 'বিলম্ব জরিমানা মওকুফ') : L('Cancel invoice', 'ইনভয়েস বাতিল')}
            text={reasonFor?.inv.description}
            confirmLabel={reasonFor?.type === 'waive' ? L('Waive fine', 'মওকুফ') : L('Cancel invoice', 'বাতিল')}
            onConfirm={async (reason) => {
              const path = reasonFor.type === 'waive' ? 'waive-fine' : 'cancel';
              const ok = await run(() => api(`/fees/invoices/${reasonFor.inv.id}/${path}`, { method: 'POST', body: { reason } }), L('Done.', 'সম্পন্ন।'));
              if (ok) {
                setReasonFor(null);
                bump();
              }
            }}
          />
        </div>
      )}
    </div>
  );
}

function Dues() {
  const { meta } = useAuth();
  const { L, money, num, date, nm } = useLang();
  const [classId, setClassId] = useState('');
  const { data, error, reload } = useApi(`/fees/dues${qs({ class_id: classId })}`);
  const [run, busy] = useAction();
  const send = async () => {
    const out = await run(
      () => api('/fees/reminders', { method: 'POST', body: { class_id: classId || undefined } }),
      (o) =>
        L(
          `${o.sent} reminders sent. ${o.skipped_recent} skipped (reminded in the last ${o.cooldown_days} days).`,
          `${o.sent}টি রিমাইন্ডার পাঠানো হয়েছে। ${o.skipped_recent}টি বাদ (গত ${o.cooldown_days} দিনে পাঠানো)।`,
        ),
    );
    if (out) reload();
  };
  return (
    <Card
      title={L('Outstanding dues', 'বকেয়া তালিকা')}
      subtitle={data && `${num(data.totals.students)} ${L('students', 'শিক্ষার্থী')} · ${money(data.totals.due)} ${L('due', 'বকেয়া')} · ${money(data.totals.overdue)} ${L('overdue', 'মেয়াদোত্তীর্ণ')}`}
      actions={
        <>
          <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-40">
            <option value="">{L('All classes', 'সব শ্রেণি')}</option>
            {meta.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {nm(c)}
              </option>
            ))}
          </Select>
          <Button icon={MessageSquare} variant="accent" loading={busy} onClick={send} disabled={!data?.totals.overdue}>
            {L('SMS overdue guardians', 'মেয়াদোত্তীর্ণদের এসএমএস')}
          </Button>
        </>
      }
    >
      <ErrorBox error={error} />
      {!data ? (
        <Loading />
      ) : data.rows.length === 0 ? (
        <Empty icon={CheckCircle2} title={L('No dues. Everyone has paid.', 'কোনো বকেয়া নেই।')} />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{L('Student', 'শিক্ষার্থী')}</Th>
              <Th>{L('Guardian', 'অভিভাবক')}</Th>
              <Th className="text-right">{L('Due', 'বকেয়া')}</Th>
              <Th className="text-right">{L('Overdue', 'মেয়াদোত্তীর্ণ')}</Th>
              <Th>{L('Oldest due', 'সবচেয়ে পুরনো')}</Th>
              <Th>{L('Last paid', 'শেষ পেমেন্ট')}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id}>
                <Td>
                  <Link to={`/students/${r.id}`} className="font-semibold text-navy hover:underline">
                    {nm(r)}
                  </Link>
                  <span className="block text-xs text-muted">
                    {r.class_name}-{r.section_name} · {L('Roll', 'রোল')} {num(r.roll)}
                  </span>
                </Td>
                <Td>
                  {r.guardian_name}
                  <span className="num block text-xs text-muted">{r.guardian_phone}</span>
                </Td>
                <Td className="num text-right font-semibold">{money(r.due)}</Td>
                <Td className={cx('num text-right', r.overdue > 0 && 'font-semibold text-bad')}>{r.overdue ? money(r.overdue) : '—'}</Td>
                <Td>{r.oldest_due_date ? <Badge tone={r.overdue_invoices >= 3 ? 'bad' : 'warn'}>{date(r.oldest_due_date)}</Badge> : '—'}</Td>
                <Td className="text-muted">{date(r.last_payment)}</Td>
                <Td className="text-right">
                  <Link to={`/fees?tab=collect&student=${r.id}`}>
                    <Button size="sm" variant="secondary">
                      {L('Collect', 'আদায়')}
                    </Button>
                  </Link>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function CashBook() {
  const { user } = useAuth();
  const { L, money, num, date, nm } = useLang();
  const [range, setRange] = useState({ from: todayDhaka().slice(0, 8) + '01', to: todayDhaka() });
  const { data, error, reload } = useApi(`/fees/payments${qs(range)}`);
  const [voidFor, setVoidFor] = useState(null);
  const [run] = useAction();
  return (
    <Card
      title={L('Cash book', 'ক্যাশ বই')}
      actions={
        <div className="flex items-center gap-2">
          <CalendarRange className="size-4 text-muted" />
          <Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="w-40" />
          <Input type="date" value={range.to} max={todayDhaka()} onChange={(e) => setRange({ ...range, to: e.target.value })} className="w-40" />
        </div>
      }
    >
      <ErrorBox error={error} />
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label={L('Total', 'মোট')} value={money(data.totals.amount)} sub={`${num(data.totals.count)} ${L('receipts', 'রসিদ')}`} />
            {Object.entries(data.totals.by_method).map(([m, v]) => (
              <Stat key={m} label={METHOD_LABEL[m]} value={money(v)} />
            ))}
          </div>
          {data.rows.length === 0 ? (
            <Empty title={L('No payments in this period', 'এই সময়ে কোনো পেমেন্ট নেই')} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{L('Receipt', 'রসিদ')}</Th>
                  <Th>{L('Date', 'তারিখ')}</Th>
                  <Th>{L('Student', 'শিক্ষার্থী')}</Th>
                  <Th>{L('Method', 'মাধ্যম')}</Th>
                  <Th className="text-right">{L('Amount', 'পরিমাণ')}</Th>
                  <Th>{L('Received by', 'গ্রহণকারী')}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((p) => (
                  <tr key={p.id} className={p.voided ? 'opacity-50' : ''}>
                    <Td className="num font-medium text-navy">
                      {p.receipt_no}
                      {p.voided ? (
                        <Badge tone="bad" className="ml-1">
                          {L('Void', 'বাতিল')}
                        </Badge>
                      ) : null}
                    </Td>
                    <Td className="text-muted">{date(p.paid_on)}</Td>
                    <Td>
                      {nm({ name: p.student_name })}
                      <span className="block text-xs text-muted">
                        {p.class_name}-{p.section_name} · {p.student_code}
                      </span>
                    </Td>
                    <Td>
                      {METHOD_LABEL[p.method]}
                      {p.trx_id && <span className="num block text-xs text-muted">{p.trx_id}</span>}
                    </Td>
                    <Td className="num text-right font-semibold">{money(p.amount)}</Td>
                    <Td className="text-muted">{p.received_by_name}</Td>
                    <Td className="text-right whitespace-nowrap">
                      <Link to={`/fees/receipt/${p.id}`}>
                        <Button size="sm" variant="ghost" icon={Printer} title={L('Receipt', 'রসিদ')} />
                      </Link>
                      {user.role === 'headteacher' && !p.voided && <Button size="sm" variant="dangerGhost" icon={Ban} onClick={() => setVoidFor(p)} title={L('Void payment', 'পেমেন্ট বাতিল')} />}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}
      <ReasonModal
        open={!!voidFor}
        onClose={() => setVoidFor(null)}
        title={L('Void payment', 'পেমেন্ট বাতিল')}
        text={voidFor && `${voidFor.receipt_no} · ${money(voidFor.amount)} · ${voidFor.student_name}. ${L('The invoices it paid become due again.', 'এর মাধ্যমে পরিশোধিত ইনভয়েস আবার বকেয়া হবে।')}`}
        confirmLabel={L('Void payment', 'বাতিল করুন')}
        onConfirm={async (reason) => {
          const ok = await run(() => api(`/fees/payments/${voidFor.id}/void`, { method: 'POST', body: { reason } }), L('Payment voided.', 'পেমেন্ট বাতিল হয়েছে।'));
          if (ok) {
            setVoidFor(null);
            reload();
          }
        }}
      />
    </Card>
  );
}

function Billing() {
  const { meta } = useAuth();
  const { L, money, num, month: monthName, nm } = useLang();
  const [period, setPeriod] = useState(currentPeriod());
  const [finePeriod, setFinePeriod] = useState(addMonths(currentPeriod(), -1));
  const [cls, setCls] = useState({ class_id: '', kind: 'exam', description: '', amount: '' });
  const [run, busy] = useAction();
  const [last, setLast] = useState(null);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={L('Monthly tuition billing', 'মাসিক বেতন বিলিং')} subtitle={L('Creates one tuition invoice per active student, applies discounts and uses any advance automatically. Safe to run twice.', 'প্রতি সক্রিয় শিক্ষার্থীর জন্য একটি বেতন ইনভয়েস, ছাড় ও অগ্রিম স্বয়ংক্রিয়ভাবে প্রয়োগ। দুবার চালালেও সমস্যা নেই।')}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={L('Month', 'মাস')}>
            <Input type="month" value={period} max={addMonths(currentPeriod(), 1)} onChange={(e) => setPeriod(e.target.value)} className="w-48" />
          </Field>
          <Button
            icon={Receipt}
            loading={busy}
            onClick={async () => {
              const out = await run(() => api('/fees/generate', { method: 'POST', body: { period } }));
              if (out) setLast(out);
            }}
          >
            {L('Generate invoices', 'ইনভয়েস তৈরি')}
          </Button>
        </div>
        {last && (
          <Notice tone="ok" icon={CheckCircle2} className="mt-4">
            {monthName(last.period)}: {num(last.created)} {L('invoices created', 'ইনভয়েস তৈরি')} ({money(last.total_billed)}), {num(last.skipped)} {L('already billed', 'আগেই বিল হয়েছে')}
            {last.credit_applied > 0 && `, ${money(last.credit_applied)} ${L('paid from advance', 'অগ্রিম থেকে পরিশোধ')}`}.
          </Notice>
        )}
      </Card>
      <Card title={L('Late fines', 'বিলম্ব জরিমানা')} subtitle={L(`Adds the school's late fine (${money(meta.school.late_fine)}) to that month's unpaid tuition after its due date (day ${meta.school.due_day}).`, `নির্ধারিত তারিখের (${meta.school.due_day}) পরে অপরিশোধিত বেতনে জরিমানা (${money(meta.school.late_fine)}) যোগ হবে।`)}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={L('Month', 'মাস')}>
            <Input type="month" value={finePeriod} max={currentPeriod()} onChange={(e) => setFinePeriod(e.target.value)} className="w-48" />
          </Field>
          <Button
            variant="secondary"
            icon={Gavel}
            loading={busy}
            onClick={() =>
              run(
                () => api('/fees/late-fines', { method: 'POST', body: { period: finePeriod } }),
                (o) => L(`Fine added to ${o.fined} invoices (${o.amount} BDT).`, `${o.fined}টি ইনভয়েসে জরিমানা যোগ হয়েছে (${o.amount} টাকা)।`),
              )
            }
          >
            {L('Apply late fines', 'জরিমানা প্রয়োগ')}
          </Button>
        </div>
      </Card>
      <Card className="lg:col-span-2" title={L('Bill a whole class', 'পুরো শ্রেণিকে বিল')} subtitle={L('For exam fees, sports fees and other one-off charges.', 'পরীক্ষার ফি, ক্রীড়া ফি ইত্যাদি এককালীন চার্জের জন্য।')}>
        <div className="grid gap-3 sm:grid-cols-[10rem_9rem_1fr_9rem_auto] sm:items-end">
          <Field label={L('Class', 'শ্রেণি')}>
            <Select value={cls.class_id} onChange={(e) => setCls({ ...cls, class_id: e.target.value })}>
              <option value="">—</option>
              {meta.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {nm(c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={L('Type', 'ধরন')}>
            <Select value={cls.kind} onChange={(e) => setCls({ ...cls, kind: e.target.value })}>
              <option value="exam">{L('Exam fee', 'পরীক্ষার ফি')}</option>
              <option value="other">{L('Other', 'অন্যান্য')}</option>
            </Select>
          </Field>
          <Field label={L('Description', 'বিবরণ')}>
            <Input value={cls.description} onChange={(e) => setCls({ ...cls, description: e.target.value })} placeholder={L('Annual exam fee 2026', 'বার্ষিক পরীক্ষার ফি ২০২৬')} />
          </Field>
          <Field label={L('Amount', 'পরিমাণ')}>
            <Input type="number" min="1" value={cls.amount} onChange={(e) => setCls({ ...cls, amount: e.target.value })} />
          </Field>
          <Button
            icon={PlusCircle}
            loading={busy}
            disabled={!cls.class_id || !cls.description || !cls.amount}
            onClick={() =>
              run(
                () => api('/fees/bill-class', { method: 'POST', body: cls }),
                (o) => L(`${o.created} students billed (${o.total_billed} BDT).`, `${o.created} জনকে বিল করা হয়েছে (${o.total_billed} টাকা)।`),
              )
            }
          >
            {L('Bill class', 'বিল করুন')}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export default function Fees() {
  const { L } = useLang();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const setTab = (t) => setParams({ tab: t });
  return (
    <>
      <PageHeader
        eyebrow={L('Fees & accounts', 'ফি ও হিসাব')}
        title={L('Fees', 'ফি')}
        subtitle={L('Bill tuition, take cash/bKash/Nagad/bank payments with instant receipts, and chase dues by SMS.', 'বেতন বিল, নগদ/বিকাশ/নগদ/ব্যাংকে পেমেন্ট ও তাৎক্ষণিক রসিদ, এসএমএসে বকেয়া আদায়।')}
      />
      <Tabs
        tabs={[
          { id: 'overview', label: L('Overview', 'সারসংক্ষেপ') },
          { id: 'collect', label: L('Collect payment', 'পেমেন্ট গ্রহণ') },
          { id: 'dues', label: L('Dues & reminders', 'বকেয়া ও রিমাইন্ডার') },
          { id: 'cashbook', label: L('Cash book', 'ক্যাশ বই') },
          { id: 'billing', label: L('Billing', 'বিলিং') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'overview' && <Overview />}
      {tab === 'collect' && <Collect />}
      {tab === 'dues' && <Dues />}
      {tab === 'cashbook' && <CashBook />}
      {tab === 'billing' && <Billing />}
    </>
  );
}
