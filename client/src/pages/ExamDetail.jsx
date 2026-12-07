import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Send, Undo2, Trash2, Save, Printer, Lock, CheckCircle2, Trophy, AlertTriangle } from 'lucide-react';
import { useApi, api, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { previewSubject, passMarkFor } from '../lib/grading.js';
import { Card, PageHeader, Button, Badge, Loading, ErrorBox, Empty, Tabs, Table, Th, Td, Stat, Notice, Select, Input, ReasonModal, Modal, cx, useAction, useToast } from '../components/ui.jsx';
import { BarList } from '../components/charts.jsx';

function gradeTone(g) {
  if (g === 'F') return 'bad';
  if (g === 'A+' || g === 'A') return 'ok';
  return 'brand';
}

function MarksSheet({ examId, sectionId, subjectId, onSaved }) {
  const { L, num, nm } = useLang();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(`/exams/${examId}/marks${qs({ section_id: sectionId, subject_id: subjectId })}`);
  const [rows, setRows] = useState({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!data) return;
    setRows(
      Object.fromEntries(
        data.students.map((s) => [s.id, { cq: s.cq ?? '', mcq: s.mcq ?? '', prac: s.prac ?? '', absent: !!s.absent }]),
      ),
    );
    setDirty(false);
  }, [data]);

  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const sub = data.subject;
  const parts = [
    ['cq', 'CQ', sub.cq_full],
    ['mcq', 'MCQ', sub.mcq_full],
    ['prac', L('Practical', 'ব্যবহারিক'), sub.prac_full],
  ].filter(([, , full]) => full);

  const update = (id, key, value) => {
    setRows((r) => ({ ...r, [id]: { ...r[id], [key]: value } }));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const entries = data.students.map((s) => ({ student_id: s.id, roll: s.roll, ...rows[s.id] }));
      const out = await api(`/exams/${examId}/marks`, { method: 'PUT', body: { section_id: Number(sectionId), subject_id: Number(subjectId), entries } });
      toast('success', L(`Saved ${out.saved} students' marks.`, `${out.saved} জনের নম্বর সংরক্ষিত।`));
      reload();
      onSaved?.();
    } catch (err) {
      toast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title={`${nm(sub)} · ${data.exam.class_name} – ${data.section.name}`}
      subtitle={`${L('Full marks', 'পূর্ণমান')}: ${parts.map(([, label, full]) => `${label} ${num(full)} (${L('pass', 'পাস')} ${num(passMarkFor(full))})`).join(' · ')}`}
      actions={
        data.editable && (
          <Button icon={Save} loading={saving} onClick={save} disabled={!dirty}>
            {L('Save marks', 'নম্বর সংরক্ষণ')}
          </Button>
        )
      }
    >
      {data.locked && (
        <Notice icon={Lock} className="mb-4">
          {L('Results are published, so marks are locked.', 'ফলাফল প্রকাশিত, তাই নম্বর লক করা।')}
        </Notice>
      )}
      <Table>
        <thead>
          <tr>
            <Th>{L('Roll', 'রোল')}</Th>
            <Th>{L('Student', 'শিক্ষার্থী')}</Th>
            {parts.map(([k, label, full]) => (
              <Th key={k} className="text-center">
                {label} <span className="font-normal normal-case">/{num(full)}</span>
              </Th>
            ))}
            <Th className="text-center">{L('Absent', 'অনুপস্থিত')}</Th>
            <Th className="text-right">{L('Total', 'মোট')}</Th>
            <Th>{L('Grade', 'গ্রেড')}</Th>
          </tr>
        </thead>
        <tbody>
          {data.students.map((s) => {
            const row = rows[s.id] ?? {};
            const p = previewSubject(sub, row);
            return (
              <tr key={s.id}>
                <Td className="num font-semibold">{num(s.roll)}</Td>
                <Td className="font-medium text-navy">{nm(s)}</Td>
                {parts.map(([k, , full]) => {
                  const v = row[k];
                  const invalid = v !== '' && v !== undefined && (Number(v) < 0 || Number(v) > full || Number.isNaN(Number(v)));
                  const low = !invalid && v !== '' && v !== undefined && Number(v) < passMarkFor(full);
                  return (
                    <Td key={k} className="text-center">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max={full}
                        step="0.5"
                        value={row.absent ? '' : (v ?? '')}
                        disabled={!data.editable || row.absent}
                        onChange={(e) => update(s.id, k, e.target.value)}
                        className={cx('num h-9 w-20 text-center', invalid && 'border-bad bg-bad-soft', low && 'text-bad')}
                        aria-label={`${nm(s)} ${k}`}
                      />
                    </Td>
                  );
                })}
                <Td className="text-center">
                  <input type="checkbox" className="size-4 accent-navy" checked={!!row.absent} disabled={!data.editable} onChange={(e) => update(s.id, 'absent', e.target.checked)} aria-label={`${nm(s)} absent`} />
                </Td>
                <Td className="num text-right font-semibold">{p ? num(p.total) : '—'}</Td>
                <Td>{p ? <Badge tone={gradeTone(p.grade)}>{p.grade}</Badge> : <span className="text-xs text-muted">{L('Pending', 'বাকি')}</span>}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <p className="mt-3 text-xs text-muted">
        {L(
          'A subject is passed only if each part reaches 33% of its full marks. Leave a row blank if marks are not ready yet.',
          'প্রতিটি অংশে ৩৩% পেলে তবেই বিষয়ে পাস। নম্বর প্রস্তুত না হলে সারি খালি রাখুন।',
        )}
      </p>
    </Card>
  );
}

function ResultsTab({ exam }) {
  const { meta } = useAuth();
  const { L, num, pct, gpa, nm } = useLang();
  const [section, setSection] = useState('');
  const { data, error } = useApi(`/exams/${exam.id}/results${qs({ section_id: section })}`);
  const sections = meta.sections.filter((s) => s.class_id === exam.class_id);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const s = data.summary;
  return (
    <div className="space-y-5">
      {!data.published && (
        <Notice tone="warn" icon={AlertTriangle}>
          {L('Preview only: calculated from the marks entered so far. Parents see results after the head teacher publishes.', 'শুধু প্রিভিউ: এ পর্যন্ত দেওয়া নম্বর থেকে হিসাব। প্রধান শিক্ষক প্রকাশ করলে অভিভাবকেরা দেখতে পাবেন।')}
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('Pass rate', 'পাসের হার')} value={pct(s.pass_rate)} sub={`${num(s.passed)}/${num(s.students)} ${L('passed', 'পাস')}`} tone="ok" />
        <Stat label={L('GPA 5.00', 'জিপিএ ৫.০০')} value={num(s.golden)} sub={L('students', 'জন')} tone="accent" icon={Trophy} />
        <Stat label={L('Average GPA (passed)', 'গড় জিপিএ (পাস)')} value={gpa(s.average_gpa)} />
        <Stat label={L('Failed', 'অকৃতকার্য')} value={num(s.failed)} tone="bad" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <Card title={L('Grade distribution', 'গ্রেড বণ্টন')}>
          <BarList data={s.grades.map((g) => ({ label: g.grade, value: g.count }))} format={num} />
        </Card>
        <Card title={L('Subject analysis', 'বিষয়ভিত্তিক বিশ্লেষণ')}>
          <Table>
            <thead>
              <tr>
                <Th>{L('Subject', 'বিষয়')}</Th>
                <Th className="text-right">{L('Pass', 'পাস')}</Th>
                <Th className="text-right">{L('Average', 'গড়')}</Th>
                <Th className="text-right">{L('Highest', 'সর্বোচ্চ')}</Th>
                <Th className="text-right">A+</Th>
              </tr>
            </thead>
            <tbody>
              {data.subjects.map((x) => (
                <tr key={x.subject_id}>
                  <Td className="font-medium text-navy">
                    {x.name} {x.is_optional && <Badge>4th</Badge>}
                  </Td>
                  <Td className={cx('num text-right', x.pass_rate !== null && x.pass_rate < 80 && 'font-semibold text-bad')}>{pct(x.pass_rate)}</Td>
                  <Td className="num text-right">{num(x.average)}</Td>
                  <Td className="num text-right">{num(x.highest)}</Td>
                  <Td className="num text-right">{num(x.a_plus)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
      <Card
        title={L('Merit list', 'মেধাতালিকা')}
        actions={
          sections.length > 1 && (
            <Select value={section} onChange={(e) => setSection(e.target.value)} className="w-44">
              <option value="">{L('Whole class', 'পুরো শ্রেণি')}</option>
              {sections.map((x) => (
                <option key={x.id} value={x.id}>
                  {L('Section', 'শাখা')} {x.name}
                </option>
              ))}
            </Select>
          )
        }
      >
        <Table>
          <thead>
            <tr>
              <Th className="text-right">{L('Class pos.', 'শ্রেণি মেধা')}</Th>
              <Th className="text-right">{L('Section pos.', 'শাখা মেধা')}</Th>
              <Th>{L('Student', 'শিক্ষার্থী')}</Th>
              <Th className="text-right">{L('Total', 'মোট')}</Th>
              <Th className="text-right">GPA</Th>
              <Th>{L('Grade', 'গ্রেড')}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.student_id}>
                <Td className="num text-right font-bold text-navy">{r.class_position ? num(r.class_position) : '—'}</Td>
                <Td className="num text-right">{r.section_position ? num(r.section_position) : '—'}</Td>
                <Td>
                  <span className="font-medium text-navy">{nm(r)}</span>
                  <span className="block text-xs text-muted">
                    {L('Section', 'শাখা')} {r.section_name} · {L('Roll', 'রোল')} {num(r.roll)}
                  </span>
                </Td>
                <Td className="num text-right">
                  {num(r.total_marks)}/{num(r.full_marks)}
                </Td>
                <Td className="num text-right font-bold">{gpa(r.gpa)}</Td>
                <Td>{r.passed ? <Badge tone={gradeTone(r.grade)}>{r.grade}</Badge> : <Badge tone="bad">F · {num(r.failed_subjects)}</Badge>}</Td>
                <Td className="text-right">
                  <Link to={`/exams/${exam.id}/marksheet/${r.student_id}`}>
                    <Button size="sm" variant="ghost" icon={Printer}>
                      {L('Mark sheet', 'মার্কশিট')}
                    </Button>
                  </Link>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

export default function ExamDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { L, num, nm, dateTime } = useLang();
  const { data, error, reload } = useApi(`/exams/${id}`);
  const [tab, setTab] = useState(params.get('tab') ?? 'marks');
  const [unpublish, setUnpublish] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [run, busy] = useAction();
  const cell = { section: params.get('section'), subject: params.get('subject') };

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const { exam, progress } = data;
  const head = user.role === 'headteacher';
  const sections = [...new Map(progress.cells.map((c) => [c.section_id, c.section_name])).entries()];
  const openCell = (c) => setParams({ section: c.section_id, subject: c.subject_id });

  const publish = async () => {
    const out = await run(
      () => api(`/exams/${exam.id}/publish`, { method: 'POST', body: {} }),
      (o) => L(`Published. Pass rate ${o.pass_rate}%, ${o.sms_queued} SMS sent to guardians.`, `প্রকাশিত। পাসের হার ${o.pass_rate}%, ${o.sms_queued}টি এসএমএস পাঠানো হয়েছে।`),
    );
    setConfirmPublish(false);
    if (out) {
      reload();
      setTab('results');
    }
  };

  return (
    <>
      <Link to="/exams" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
        <ArrowLeft className="size-4" /> {L('All exams', 'সব পরীক্ষা')}
      </Link>
      <PageHeader
        eyebrow={exam.class_name}
        title={`${nm(exam)} ${num(exam.year)}`}
        subtitle={
          exam.status === 'published'
            ? `${L('Published', 'প্রকাশিত')} ${dateTime(exam.published_at)}${exam.published_by_name ? ` · ${exam.published_by_name}` : ''}`
            : `${L('Marks entered', 'নম্বর দেওয়া')}: ${num(progress.entered)}/${num(progress.expected)} (${num(progress.percent)}%)`
        }
        actions={
          head &&
          (exam.status === 'published' ? (
            <Button variant="secondary" icon={Undo2} onClick={() => setUnpublish(true)}>
              {L('Unpublish to correct', 'সংশোধনের জন্য প্রত্যাহার')}
            </Button>
          ) : (
            <>
              <Button
                variant="dangerGhost"
                icon={Trash2}
                onClick={() =>
                  window.confirm(L('Delete this exam and all its marks?', 'এই পরীক্ষা ও সব নম্বর মুছবেন?')) &&
                  run(() => api(`/exams/${exam.id}`, { method: 'DELETE' }), L('Exam deleted.', 'পরীক্ষা মুছে ফেলা হয়েছে।')).then((o) => o && navigate('/exams'))
                }
              >
                {L('Delete', 'মুছুন')}
              </Button>
              <Button variant="accent" icon={Send} disabled={!progress.complete} onClick={() => setConfirmPublish(true)} title={progress.complete ? '' : L('All marks must be entered first', 'আগে সব নম্বর দিতে হবে')}>
                {L('Publish results', 'ফলাফল প্রকাশ')}
              </Button>
            </>
          ))
        }
      />
      <Tabs
        tabs={[
          { id: 'marks', label: L('Marks entry', 'নম্বর এন্ট্রি') },
          { id: 'results', label: exam.status === 'published' ? L('Results & merit list', 'ফলাফল ও মেধাতালিকা') : L('Result preview', 'ফলাফল প্রিভিউ') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'marks' && (
        <div className="space-y-5">
          <Card title={L('Progress by section and subject', 'শাখা ও বিষয়ভিত্তিক অগ্রগতি')} subtitle={L('Click a cell to open its mark sheet.', 'মার্কশিট খুলতে ঘরে ক্লিক করুন।')}>
            <Table>
              <thead>
                <tr>
                  <Th>{L('Subject', 'বিষয়')}</Th>
                  {sections.map(([sid, name]) => (
                    <Th key={sid} className="text-center">
                      {L('Section', 'শাখা')} {name}
                    </Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.subjects.map((sub) => (
                  <tr key={sub.id}>
                    <Td className="font-medium text-navy">
                      {nm(sub)} {sub.is_optional ? <Badge>4th</Badge> : null}
                    </Td>
                    {sections.map(([sid]) => {
                      const c = progress.cells.find((x) => x.section_id === sid && x.subject_id === sub.id);
                      const done = c.entered >= c.students && c.students > 0;
                      const active = String(c.section_id) === cell.section && String(c.subject_id) === cell.subject;
                      const canOpen = c.can_enter || user.role !== 'teacher';
                      return (
                        <Td key={sid} className="text-center">
                          <button
                            type="button"
                            disabled={!canOpen}
                            onClick={() => openCell(c)}
                            className={cx(
                              'inline-flex min-w-28 flex-col items-center rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:cursor-default disabled:opacity-50',
                              active ? 'border-navy bg-navy text-white' : done ? 'border-ok/30 bg-ok-soft text-ok' : c.entered ? 'border-accent/40 bg-warn-soft text-warn' : 'border-line bg-white text-muted',
                              canOpen && !active && 'hover:border-navy',
                            )}
                          >
                            <span className="num font-bold">
                              {done ? <CheckCircle2 className="inline size-3.5" /> : null} {num(c.entered)}/{num(c.students)}
                            </span>
                            <span className="max-w-28 truncate">{c.teacher_name ?? L('Unassigned', 'নির্ধারিত নয়')}</span>
                          </button>
                        </Td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          {cell.section && cell.subject ? (
            <MarksSheet key={`${cell.section}-${cell.subject}`} examId={exam.id} sectionId={cell.section} subjectId={cell.subject} onSaved={reload} />
          ) : (
            <Empty title={L('Choose a subject above to enter marks', 'নম্বর দিতে উপরে একটি বিষয় বাছুন')} />
          )}
        </div>
      )}
      {tab === 'results' && <ResultsTab exam={exam} />}
      <Modal
        open={confirmPublish}
        onClose={() => setConfirmPublish(false)}
        size="sm"
        title={L('Publish results?', 'ফলাফল প্রকাশ করবেন?')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmPublish(false)}>
              {L('Cancel', 'বাতিল')}
            </Button>
            <Button variant="accent" icon={Send} loading={busy} onClick={publish}>
              {L('Publish & notify', 'প্রকাশ ও জানান')}
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
          <li>{L('GPA, grades and merit positions are calculated for every student.', 'প্রত্যেকের জিপিএ, গ্রেড ও মেধাক্রম হিসাব হবে।')}</li>
          <li>{L('Marks are locked against further changes.', 'নম্বর আর পরিবর্তন করা যাবে না।')}</li>
          <li>{L('Guardians receive the result by SMS; students and parents can open the mark sheet.', 'অভিভাবকেরা এসএমএসে ফলাফল পাবেন; শিক্ষার্থী ও অভিভাবক মার্কশিট দেখতে পারবেন।')}</li>
        </ul>
      </Modal>
      <ReasonModal
        open={unpublish}
        onClose={() => setUnpublish(false)}
        title={L('Unpublish results', 'ফলাফল প্রত্যাহার')}
        text={L('Results are hidden from parents and marks are unlocked for correction. Re-publish when done.', 'ফলাফল অভিভাবকদের কাছ থেকে লুকানো হবে এবং নম্বর সংশোধনের জন্য খুলে যাবে।')}
        confirmLabel={L('Unpublish', 'প্রত্যাহার')}
        onConfirm={async (reason) => {
          const ok = await run(() => api(`/exams/${exam.id}/unpublish`, { method: 'POST', body: { reason } }), L('Results unpublished.', 'ফলাফল প্রত্যাহার করা হয়েছে।'));
          if (ok) {
            setUnpublish(false);
            reload();
          }
        }}
      />
    </>
  );
}
