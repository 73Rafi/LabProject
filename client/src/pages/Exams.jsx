import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, GraduationCap, CheckCircle2, PencilLine } from 'lucide-react';
import { useApi, api } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Badge, Loading, ErrorBox, Empty, ProgressBar, Modal, Field, Input, Select, useAction } from '../components/ui.jsx';

function CreateExam({ open, onClose, onCreated }) {
  const { meta } = useAuth();
  const { L, nm } = useLang();
  const [form, setForm] = useState({ class_id: '', name: 'Annual Examination', name_bn: 'বার্ষিক পরীক্ষা', year: meta.school.academic_year });
  const [run, busy] = useAction();
  const presets = [
    ['Half-Yearly Examination', 'অর্ধ-বার্ষিক পরীক্ষা'],
    ['Annual Examination', 'বার্ষিক পরীক্ষা'],
    ['Test Examination', 'টেস্ট পরীক্ষা'],
    ['Class Test 1', 'ক্লাস টেস্ট ১'],
  ];
  const submit = async () => {
    const out = await run(() => api('/exams', { method: 'POST', body: form }), L('Exam created.', 'পরীক্ষা তৈরি হয়েছে।'));
    if (out) {
      onCreated(out);
      onClose();
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={L('New exam', 'নতুন পরীক্ষা')}
      footer={
        <Button onClick={submit} loading={busy} disabled={!form.class_id || !form.name}>
          {L('Create exam', 'তৈরি করুন')}
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label={L('Class', 'শ্রেণি')} required>
          <Select value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })}>
            <option value="">{L('Choose…', 'বাছাই করুন…')}</option>
            {meta.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {nm(c)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {presets.map(([en, bn]) => (
            <button key={en} type="button" className="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-navy hover:bg-sand" onClick={() => setForm({ ...form, name: en, name_bn: bn })}>
              {L(en, bn)}
            </button>
          ))}
        </div>
        <Field label={L('Exam name (English)', 'পরীক্ষার নাম (ইংরেজি)')} required>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={L('Exam name (Bangla)', 'পরীক্ষার নাম (বাংলা)')}>
          <Input value={form.name_bn} onChange={(e) => setForm({ ...form, name_bn: e.target.value })} />
        </Field>
        <Field label={L('Year', 'বছর')}>
          <Input type="number" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Exams() {
  const { user } = useAuth();
  const { L, num, pct, date, nm } = useLang();
  const { data, error, loading, reload } = useApi('/exams');
  const [create, setCreate] = useState(false);
  const drafts = data?.filter((e) => e.status === 'draft') ?? [];
  const published = data?.filter((e) => e.status === 'published') ?? [];

  const ExamCard = ({ e }) => (
    <Link to={`/exams/${e.id}`} className="block rounded-xl border border-line bg-paper p-4 transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-muted">{e.class_name}</p>
          <p className="mt-0.5 font-semibold text-navy">
            {nm(e)} {num(e.year)}
          </p>
        </div>
        {e.status === 'published' ? (
          <Badge tone="ok">
            <CheckCircle2 className="size-3" /> {L('Published', 'প্রকাশিত')}
          </Badge>
        ) : e.progress.complete ? (
          <Badge tone="accent">{L('Ready to publish', 'প্রকাশের জন্য প্রস্তুত')}</Badge>
        ) : (
          <Badge tone="warn">
            <PencilLine className="size-3" /> {L('Marks entry', 'নম্বর এন্ট্রি')}
          </Badge>
        )}
      </div>
      <div className="mt-3">
        <ProgressBar value={e.progress.percent} tone={e.progress.complete ? 'ok' : 'warn'} />
        <p className="mt-1.5 text-xs text-muted">
          {e.status === 'published'
            ? `${L('Published', 'প্রকাশিত')} ${date(e.published_at)}`
            : `${pct(e.progress.percent)} ${L('of marks entered', 'নম্বর দেওয়া হয়েছে')} (${num(e.progress.entered)}/${num(e.progress.expected)})`}
        </p>
      </div>
    </Link>
  );

  return (
    <>
      <PageHeader
        eyebrow={L('Exams & results', 'পরীক্ষা ও ফলাফল')}
        title={L('Exams', 'পরীক্ষা')}
        subtitle={L('Teachers enter marks; GPA, merit list and mark sheets are produced automatically using the Bangladesh grading system.', 'শিক্ষকেরা নম্বর দেন; বাংলাদেশের গ্রেডিং অনুযায়ী জিপিএ, মেধাতালিকা ও মার্কশিট স্বয়ংক্রিয়ভাবে তৈরি হয়।')}
        actions={
          isManager(user) && (
            <Button icon={Plus} variant="accent" onClick={() => setCreate(true)}>
              {L('New exam', 'নতুন পরীক্ষা')}
            </Button>
          )
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && !data.length && <Empty icon={GraduationCap} title={L('No exams yet', 'কোনো পরীক্ষা নেই')} />}
      {drafts.length > 0 && (
        <Card title={L('In progress', 'চলমান')} className="mb-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {drafts.map((e) => (
              <ExamCard key={e.id} e={e} />
            ))}
          </div>
        </Card>
      )}
      {published.length > 0 && (
        <Card title={L('Published results', 'প্রকাশিত ফলাফল')}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {published.map((e) => (
              <ExamCard key={e.id} e={e} />
            ))}
          </div>
        </Card>
      )}
      {create && <CreateExam open onClose={() => setCreate(false)} onCreated={reload} />}
    </>
  );
}
