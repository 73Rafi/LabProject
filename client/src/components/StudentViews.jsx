import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FileText, Printer, AlertTriangle, Receipt as ReceiptIcon } from 'lucide-react';
import { useApi, qs } from '../lib/api.js';
import { useLang, currentPeriod, addMonths } from '../lib/i18n.jsx';
import { Card, Badge, Loading, ErrorBox, Empty, Table, Th, Td, Stat, Notice, Button, cx } from './ui.jsx';
import { ColumnChart } from './charts.jsx';

const STATUS_STYLE = {
  P: 'bg-ok-soft text-ok',
  L: 'bg-warn-soft text-warn',
  A: 'bg-bad-soft text-bad',
  E: 'bg-brand-soft text-navy',
};

export function AttendanceCalendar({ studentId }) {
  const { L, num, pct, month: monthName, shortMonth } = useLang();
  const [month, setMonth] = useState(currentPeriod());
  const { data, error, loading } = useApi(`/students/${studentId}/attendance${qs({ month })}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = Sunday
  const offset = (firstDow + 1) % 7; // calendar starts on Saturday (Bangladesh week)
  const byDate = Object.fromEntries(data.days.map((d) => [d.date, d.status]));
  const holidays = Object.fromEntries(data.holidays.map((h) => [h.date, h.title]));
  const off = data.weekly_off.split(',').map(Number);
  const head = [6, 0, 1, 2, 3, 4, 5].map((i) => L(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i], ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'][i]));
  const ms = data.month_stats;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <Card
        title={monthName(month)}
        actions={
          <div className="flex gap-1">
            <Button size="sm" variant="secondary" icon={ChevronLeft} onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month" />
            <Button size="sm" variant="secondary" icon={ChevronRight} disabled={month >= currentPeriod()} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month" />
          </div>
        }
      >
        <div className={cx('grid grid-cols-7 gap-1.5 text-center', loading && 'opacity-60')}>
          {head.map((h) => (
            <div key={h} className="pb-1 text-xs font-semibold text-muted">
              {h}
            </div>
          ))}
          {Array.from({ length: offset }).map((_, i) => (
            <div key={`x${i}`} />
          ))}
          {Array.from({ length: days }).map((_, i) => {
            const d = `${month}-${String(i + 1).padStart(2, '0')}`;
            const s = byDate[d];
            const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
            const closed = holidays[d] || off.includes(dow);
            return (
              <div
                key={d}
                title={holidays[d] ?? (s ? { P: 'Present', A: 'Absent', L: 'Late', E: 'Leave' }[s] : '')}
                className={cx('num flex aspect-square flex-col items-center justify-center rounded-lg text-sm', s ? STATUS_STYLE[s] : closed ? 'bg-sand/60 text-muted/60' : 'bg-white text-muted')}
              >
                <span className="font-semibold">{num(i + 1)}</span>
                {s && <span className="text-[10px] leading-none font-bold">{s}</span>}
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          <Badge tone="ok">P {L('Present', 'উপস্থিত')} {num(ms.P)}</Badge>
          <Badge tone="warn">L {L('Late', 'দেরি')} {num(ms.L)}</Badge>
          <Badge tone="bad">A {L('Absent', 'অনুপস্থিত')} {num(ms.A)}</Badge>
          <Badge tone="brand">E {L('Leave', 'ছুটি')} {num(ms.E)}</Badge>
        </div>
      </Card>
      <div className="space-y-5">
        {data.below_minimum && (
          <Notice tone="warn" icon={AlertTriangle}>
            {L(`Year attendance is below the school minimum of ${data.min_attendance}%.`, `বছরের উপস্থিতি স্কুলের ন্যূনতম ${data.min_attendance}% এর নিচে।`)}
          </Notice>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Stat label={L('This month', 'এ মাসে')} value={pct(ms.percent)} sub={`${num(ms.days)} ${L('school days', 'কর্মদিবস')}`} />
          <Stat label={L('Year to date', 'বছরে এ পর্যন্ত')} value={pct(data.year_stats.percent)} sub={`${num(data.year_stats.A)} ${L('absences', 'অনুপস্থিতি')}`} tone="accent" />
        </div>
        {data.months.length > 0 && (
          <Card title={L('Monthly attendance', 'মাসিক উপস্থিতি')}>
            <ColumnChart data={data.months.map((x) => ({ label: shortMonth(x.month), value: x.percent ?? 0, tip: [shortMonth(x.month), pct(x.percent)] }))} format={pct} labelLast ariaLabel="Monthly attendance" />
          </Card>
        )}
      </div>
    </div>
  );
}

export function ResultsList({ studentId }) {
  const { L, gpa, num } = useLang();
  const { data, error } = useApi(`/students/${studentId}/results`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty icon={FileText} title={L('No published results yet', 'এখনো ফলাফল প্রকাশ হয়নি')} />;
  return (
    <Card>
      <Table>
        <thead>
          <tr>
            <Th>{L('Exam', 'পরীক্ষা')}</Th>
            <Th className="text-right">{L('Total', 'মোট')}</Th>
            <Th className="text-right">GPA</Th>
            <Th>{L('Grade', 'গ্রেড')}</Th>
            <Th className="text-right">{L('Position', 'মেধাক্রম')}</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.exam_id}>
              <Td className="font-semibold text-navy">
                {r.name} {r.year}
              </Td>
              <Td className="num text-right">
                {num(r.total_marks)}/{num(r.full_marks)}
              </Td>
              <Td className="num text-right font-bold text-navy">{gpa(r.gpa)}</Td>
              <Td>{r.passed ? <Badge tone="ok">{r.grade}</Badge> : <Badge tone="bad">F · {num(r.failed_subjects)} {L('subj.', 'বিষয়')}</Badge>}</Td>
              <Td className="num text-right">{r.section_position ? num(r.section_position) : '—'}</Td>
              <Td className="text-right">
                <Link to={`/exams/${r.exam_id}/marksheet/${studentId}`}>
                  <Button size="sm" variant="secondary" icon={Printer}>
                    {L('Mark sheet', 'মার্কশিট')}
                  </Button>
                </Link>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

const STATE = {
  paid: ['ok', 'Paid', 'পরিশোধিত'],
  partial: ['warn', 'Partly paid', 'আংশিক'],
  unpaid: ['neutral', 'Unpaid', 'অপরিশোধিত'],
  overdue: ['bad', 'Overdue', 'মেয়াদোত্তীর্ণ'],
  cancelled: ['neutral', 'Cancelled', 'বাতিল'],
};

export function InvoiceState({ state }) {
  const { L } = useLang();
  const [tone, en, bn] = STATE[state];
  return <Badge tone={tone}>{L(en, bn)}</Badge>;
}

export const METHOD_LABEL = { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad', bank: 'Bank' };

export function FeeLedger({ studentId, actions, onInvoiceAction }) {
  const { L, money, date, num } = useLang();
  const { data, error, reload } = useApi(`/students/${studentId}/fees`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const t = data.totals;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('Due now', 'বর্তমান বকেয়া')} value={money(t.due)} tone={t.due ? 'bad' : 'ok'} icon={ReceiptIcon} />
        <Stat label={L('Overdue', 'মেয়াদোত্তীর্ণ')} value={money(t.overdue)} tone="warn" />
        <Stat label={L('Advance balance', 'অগ্রিম জমা')} value={money(t.advance)} tone="ok" />
        <Stat label={L('Discount', 'ছাড়')} value={`${num(data.student.discount_pct)}%`} />
      </div>
      {actions}
      <Card title={L('Invoices', 'ইনভয়েস')}>
        {data.invoices.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{L('Invoice', 'ইনভয়েস')}</Th>
                <Th>{L('Description', 'বিবরণ')}</Th>
                <Th>{L('Due date', 'শেষ তারিখ')}</Th>
                <Th className="text-right">{L('Amount', 'পরিমাণ')}</Th>
                <Th className="text-right">{L('Paid', 'পরিশোধ')}</Th>
                <Th>{L('Status', 'অবস্থা')}</Th>
                {onInvoiceAction && <Th />}
              </tr>
            </thead>
            <tbody>
              {data.invoices.map((i) => (
                <tr key={i.id} className={i.status === 'cancelled' ? 'opacity-50' : ''}>
                  <Td className="num text-xs text-muted">{i.invoice_no}</Td>
                  <Td>
                    <span className="font-medium text-navy">{i.description}</span>
                    {(i.discount > 0 || i.fine > 0) && (
                      <span className="block text-xs text-muted">
                        {i.discount > 0 && `${L('Discount', 'ছাড়')} −${money(i.discount)} `}
                        {i.fine > 0 && `${L('Late fine', 'বিলম্ব জরিমানা')} +${money(i.fine)}`}
                      </span>
                    )}
                  </Td>
                  <Td className="text-muted">{date(i.due_date)}</Td>
                  <Td className="num text-right font-semibold">{money(i.net)}</Td>
                  <Td className="num text-right">{money(i.paid)}</Td>
                  <Td>
                    <InvoiceState state={i.state} />
                  </Td>
                  {onInvoiceAction && <Td className="text-right">{onInvoiceAction(i, reload)}</Td>}
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty title={L('No invoices yet', 'কোনো ইনভয়েস নেই')} />
        )}
      </Card>
      <Card title={L('Payments & receipts', 'পেমেন্ট ও রসিদ')}>
        {data.payments.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{L('Receipt', 'রসিদ')}</Th>
                <Th>{L('Date', 'তারিখ')}</Th>
                <Th>{L('Method', 'মাধ্যম')}</Th>
                <Th className="text-right">{L('Amount', 'পরিমাণ')}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.payments.map((p) => (
                <tr key={p.id} className={p.voided ? 'opacity-50' : ''}>
                  <Td className="num font-medium text-navy">
                    {p.receipt_no} {p.voided ? <Badge tone="bad">{L('Void', 'বাতিল')}</Badge> : null}
                  </Td>
                  <Td className="text-muted">{date(p.paid_on)}</Td>
                  <Td>
                    {METHOD_LABEL[p.method]}
                    {p.trx_id && <span className="num block text-xs text-muted">{p.trx_id}</span>}
                  </Td>
                  <Td className="num text-right font-semibold">{money(p.amount)}</Td>
                  <Td className="text-right">
                    <Link to={`/fees/receipt/${p.id}`}>
                      <Button size="sm" variant="ghost" icon={Printer}>
                        {L('Receipt', 'রসিদ')}
                      </Button>
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty title={L('No payments yet', 'কোনো পেমেন্ট নেই')} />
        )}
      </Card>
    </div>
  );
}
