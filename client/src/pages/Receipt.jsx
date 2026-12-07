import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useLang } from '../lib/i18n.jsx';
import { Button, Loading, ErrorBox } from '../components/ui.jsx';
import { METHOD_LABEL } from '../components/StudentViews.jsx';

export default function Receipt() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { L, money, date, num, nm, dateTime, toggle, lang } = useLang();
  const { data, error } = useApi(`/fees/receipts/${id}`);
  if (error) return <div className="p-6"><ErrorBox error={error} /></div>;
  if (!data) return <Loading />;
  const { payment: p, student: s, school, allocations, balance, advance } = data;

  const copy = (label) => (
    <article className="print-sheet rounded-xl border border-line bg-white p-6 shadow-sm">
      <header className="flex items-start justify-between gap-4 border-b-2 border-navy pb-3">
        <div>
          <h1 className="text-lg font-bold text-navy">{nm(school)}</h1>
          <p className="text-xs text-muted">
            {school.address} {school.phone && `· ${school.phone}`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-bold tracking-wide text-accent-deep uppercase">{L('Money receipt', 'টাকা প্রাপ্তির রসিদ')}</p>
          <p className="text-xs text-muted">{label}</p>
        </div>
      </header>
      {p.voided ? <p className="mt-3 rounded bg-bad-soft px-3 py-1.5 text-center text-sm font-bold text-bad">{L('VOID', 'বাতিল')} — {p.void_reason}</p> : null}
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <p>
          <span className="text-muted">{L('Receipt no', 'রসিদ নং')}: </span>
          <strong className="num">{p.receipt_no}</strong>
        </p>
        <p className="text-right">
          <span className="text-muted">{L('Date', 'তারিখ')}: </span>
          <strong>{date(p.paid_on)}</strong>
        </p>
        <p>
          <span className="text-muted">{L('Student', 'শিক্ষার্থী')}: </span>
          <strong>{nm(s)}</strong>
        </p>
        <p className="text-right">
          <span className="text-muted">ID: </span>
          <strong className="num">{s.student_code}</strong>
        </p>
        <p>
          <span className="text-muted">{L('Class', 'শ্রেণি')}: </span>
          {s.class_name} – {s.section_name}, {L('Roll', 'রোল')} {num(s.roll)}
        </p>
        <p className="text-right">
          <span className="text-muted">{L('Method', 'মাধ্যম')}: </span>
          {METHOD_LABEL[p.method]} {p.trx_id && <span className="num">({p.trx_id})</span>}
        </p>
      </div>
      <table className="mt-4 w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-line bg-sand/60 text-left text-xs text-muted uppercase">
            <th className="px-2 py-1.5">{L('Paid for', 'বিবরণ')}</th>
            <th className="px-2 py-1.5 text-right">{L('Amount', 'পরিমাণ')}</th>
          </tr>
        </thead>
        <tbody>
          {allocations.map((a) => (
            <tr key={a.invoice_no} className="border-b border-line/70">
              <td className="px-2 py-1.5">
                {a.description} <span className="num text-xs text-muted">({a.invoice_no})</span>
              </td>
              <td className="num px-2 py-1.5 text-right">{money(a.amount)}</td>
            </tr>
          ))}
          {advance > 0 && (
            <tr className="border-b border-line/70">
              <td className="px-2 py-1.5">{L('Advance (kept for future fees)', 'অগ্রিম (পরবর্তী ফির জন্য)')}</td>
              <td className="num px-2 py-1.5 text-right">{money(advance)}</td>
            </tr>
          )}
          <tr className="font-bold text-navy">
            <td className="px-2 py-2">{L('Total received', 'মোট গ্রহণ')}</td>
            <td className="num px-2 py-2 text-right text-lg">{money(p.amount)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-3 flex justify-between text-xs text-muted">
        <span>
          {L('Balance due after this payment', 'এই পেমেন্টের পর বকেয়া')}: <strong className="text-navy">{money(balance.due)}</strong>
          {balance.advance > 0 && ` · ${L('Advance', 'অগ্রিম')} ${money(balance.advance)}`}
        </span>
        <span>
          {L('Received by', 'গ্রহণকারী')}: {p.received_by_name} · {dateTime(p.created_at.replace(' ', 'T') + (p.created_at.includes('Z') ? '' : 'Z'))}
        </span>
      </div>
      <div className="mt-8 flex justify-end">
        <p className="w-40 border-t border-ink/40 pt-1 text-center text-xs text-muted">{L('Signature', 'স্বাক্ষর')}</p>
      </div>
    </article>
  );

  return (
    <div className="min-h-screen bg-sand/60 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-3 px-4 no-print">
        <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate(-1)}>
          {L('Back', 'ফিরে যান')}
        </Button>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={toggle}>
            {lang === 'bn' ? 'English' : 'বাংলা'}
          </Button>
          <Button icon={Printer} onClick={() => window.print()}>
            {L('Print', 'প্রিন্ট')}
          </Button>
        </div>
      </div>
      <div className="mx-auto max-w-3xl space-y-6 px-4 print:space-y-4 print:px-0">
        {copy(L('Guardian copy', 'অভিভাবকের কপি'))}
        <div className="border-t-2 border-dashed border-line print:block" />
        {copy(L('Office copy', 'অফিস কপি'))}
      </div>
    </div>
  );
}
