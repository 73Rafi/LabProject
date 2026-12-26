import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useLang } from '../lib/i18n.jsx';
import { Button, Loading, ErrorBox, cx } from '../components/ui.jsx';

export default function Marksheet() {
  const { id, studentId } = useParams();
  const navigate = useNavigate();
  const { L, num, gpa, date, nm, toggle, lang } = useLang();
  const { data, error } = useApi(`/exams/${id}/marksheet/${studentId}`);

  if (error) return <div className="p-6"><ErrorBox error={error} /></div>;
  if (!data) return <Loading />;
  const { school, exam, student, subjects, result } = data;

  return (
    <div className="min-h-screen bg-sand/60 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-4xl items-center justify-between gap-3 px-4 no-print">
        <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate(-1)}>
          {L('Back', 'ফিরে যান')}
        </Button>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={toggle}>
            {lang === 'bn' ? 'English' : 'বাংলা'}
          </Button>
          <Button icon={Printer} onClick={() => window.print()}>
            {L('Print / save PDF', 'প্রিন্ট / পিডিএফ')}
          </Button>
        </div>
      </div>
      <article className="print-sheet mx-auto max-w-4xl rounded-xl border border-line bg-white p-8 shadow-sm">
        <header className="border-b-2 border-navy pb-4 text-center">
          <h1 className="text-2xl font-bold text-navy">{nm(school)}</h1>
          <p className="text-sm text-muted">
            {school.address}
            {school.eiin && ` · EIIN ${school.eiin}`}
          </p>
          <p className="mt-3 inline-block rounded-full bg-navy px-4 py-1 text-sm font-semibold tracking-wide text-white">
            {L('ACADEMIC TRANSCRIPT', 'একাডেমিক ট্রান্সক্রিপ্ট')} · {nm(exam)} {num(exam.year)}
          </p>
          {result.provisional && <p className="mt-2 text-xs font-semibold text-bad">{L('PROVISIONAL — not yet published', 'অস্থায়ী — এখনো প্রকাশিত নয়')}</p>}
        </header>

        <section className="mt-5 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
          {[
            [L('Name', 'নাম'), nm(student)],
            [L('Student ID', 'আইডি'), student.student_code],
            [L('Class', 'শ্রেণি'), `${student.class_name} – ${student.section_name}`],
            [L('Roll', 'রোল'), num(student.roll)],
            [L('Guardian', 'অভিভাবক'), student.guardian_name],
            [L('Date of birth', 'জন্ম তারিখ'), date(student.dob)],
          ].map(([k, v]) => (
            <p key={k}>
              <span className="text-muted">{k}: </span>
              <strong className="text-navy">{v}</strong>
            </p>
          ))}
        </section>

        <table className="mt-5 w-full border-collapse text-sm">
          <thead>
            <tr className="bg-navy text-white">
              <th className="border border-navy px-2 py-2 text-left">{L('Subject', 'বিষয়')}</th>
              <th className="border border-navy px-2 py-2 text-right">{L('Full', 'পূর্ণমান')}</th>
              <th className="border border-navy px-2 py-2 text-right">CQ</th>
              <th className="border border-navy px-2 py-2 text-right">MCQ</th>
              <th className="border border-navy px-2 py-2 text-right">{L('Prac.', 'ব্যব.')}</th>
              <th className="border border-navy px-2 py-2 text-right">{L('Total', 'মোট')}</th>
              <th className="border border-navy px-2 py-2 text-center">{L('Grade', 'গ্রেড')}</th>
              <th className="border border-navy px-2 py-2 text-right">{L('Point', 'পয়েন্ট')}</th>
              <th className="border border-navy px-2 py-2 text-right">{L('Highest', 'সর্বোচ্চ')}</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((s) => (
              <tr key={s.subject_id} className="odd:bg-cream/60">
                <td className="border border-line px-2 py-1.5">
                  {nm(s)}
                  {s.is_optional && <span className="ml-1 text-xs text-muted">({L('4th subject', '৪র্থ বিষয়')})</span>}
                </td>
                <td className="num border border-line px-2 py-1.5 text-right">{num(s.full)}</td>
                {['cq', 'mcq', 'prac'].map((k) => (
                  <td key={k} className={cx('num border border-line px-2 py-1.5 text-right', s.failedComponents?.includes(k) && 'font-bold text-bad')}>
                    {s.absent ? (k === 'cq' ? L('Absent', 'অনুপস্থিত') : '') : s[`${k}_full`] ? num(s[k]) : '—'}
                  </td>
                ))}
                <td className="num border border-line px-2 py-1.5 text-right font-semibold">{num(s.total)}</td>
                <td className={cx('border border-line px-2 py-1.5 text-center font-bold', s.grade === 'F' ? 'text-bad' : 'text-navy')}>{s.grade}</td>
                <td className="num border border-line px-2 py-1.5 text-right">{gpa(s.point)}</td>
                <td className="num border border-line px-2 py-1.5 text-right text-muted">{num(s.highest)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['GPA', gpa(result.gpa), true],
            [L('Letter grade', 'লেটার গ্রেড'), result.grade],
            [L('Total marks', 'মোট নম্বর'), `${num(result.total_marks)}/${num(result.full_marks)}`],
            [L('Result', 'ফলাফল'), result.passed ? L('Passed', 'উত্তীর্ণ') : `${L('Failed', 'অকৃতকার্য')} (${num(result.failed_subjects)})`],
            [L('Section position', 'শাখায় মেধাক্রম'), result.section_position ? `${num(result.section_position)} / ${num(data.section_size)}` : '—'],
            [L('Class position', 'শ্রেণিতে মেধাক্রম'), result.class_position ? `${num(result.class_position)} / ${num(data.class_size)}` : '—'],
            [L('Attendance', 'উপস্থিতি'), data.attendance.percent !== null ? `${num(data.attendance.percent)}%` : '—'],
          ].map(([k, v, big]) => (
            <div key={k} className={cx('rounded-lg border border-line px-3 py-2', big && 'bg-navy text-white')}>
              <p className={cx('text-xs', big ? 'text-white/70' : 'text-muted')}>{k}</p>
              <p className={cx('num font-bold', big ? 'text-2xl' : 'text-base text-navy')}>{v}</p>
            </div>
          ))}
        </section>

        <section className="mt-6 grid gap-6 sm:grid-cols-[1fr_auto]">
          <div className="text-xs text-muted">
            <p className="mb-1 font-semibold text-navy">{L('Grading scale (NCTB)', 'গ্রেডিং পদ্ধতি (এনসিটিবি)')}</p>
            <p>{data.grade_scale.map((g) => `${g.grade} ${g.min}+ = ${g.point.toFixed(2)}`).join(' · ')}</p>
            <p className="mt-1">
              {L(
                'Each part (CQ/MCQ/practical) needs 33% to pass. For the 4th subject only points above 2.00 are added.',
                'প্রতিটি অংশে ৩৩% পাস নম্বর। ৪র্থ বিষয়ে ২.০০ এর বেশি পয়েন্ট যোগ হয়।',
              )}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-10 pt-8 text-center text-xs text-muted">
            <p className="border-t border-ink/40 pt-1">{L('Class teacher', 'শ্রেণি শিক্ষক')}</p>
            <p className="border-t border-ink/40 pt-1">{L('Head teacher', 'প্রধান শিক্ষক')}</p>
          </div>
        </section>
        <p className="mt-6 text-center text-[11px] text-muted">
          {L('Generated by Pathshala360 School Management System', 'পাঠশালা৩৬০ স্কুল ম্যানেজমেন্ট সিস্টেম দ্বারা তৈরি')}
          {exam.published_at && ` · ${L('Published', 'প্রকাশিত')} ${date(exam.published_at)}`}
        </p>
      </article>
    </div>
  );
}
