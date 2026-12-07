import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { useApi, qs } from '../lib/api.js';
import { PageHeader, Tabs, Empty, Card, Loading, ErrorBox, Notice } from '../components/ui.jsx';
import { AttendanceCalendar, ResultsList, FeeLedger } from '../components/StudentViews.jsx';
import { RoutineGrid } from './Routine.jsx';
import { Smartphone } from 'lucide-react';

function ChildRoutine({ sectionId }) {
  const { data, error } = useApi(`/routine${qs({ section_id: sectionId })}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <Card>
      <RoutineGrid data={data} mode="section" />
    </Card>
  );
}

export default function Child() {
  const { id } = useParams();
  const { meta } = useAuth();
  const { L, num, nm } = useLang();
  const [tab, setTab] = useState('attendance');
  const child = meta.children.find((c) => String(c.id) === id);
  if (!child) return <Empty title={L('Student not found', 'শিক্ষার্থী পাওয়া যায়নি')} />;
  return (
    <>
      <PageHeader eyebrow={`${child.class_name} – ${child.section_name} · ${L('Roll', 'রোল')} ${num(child.roll)} · ${child.student_code}`} title={nm(child)} />
      <Tabs
        tabs={[
          { id: 'attendance', label: L('Attendance', 'হাজিরা') },
          { id: 'results', label: L('Results', 'ফলাফল') },
          { id: 'fees', label: L('Fees & receipts', 'ফি ও রসিদ') },
          { id: 'routine', label: L('Class routine', 'ক্লাস রুটিন') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'attendance' && <AttendanceCalendar studentId={child.id} />}
      {tab === 'results' && <ResultsList studentId={child.id} />}
      {tab === 'fees' && (
        <FeeLedger
          studentId={child.id}
          actions={
            <Notice icon={Smartphone}>
              {L(
                'Pay at the school office or by bKash/Nagad to the school merchant number, then show the TrxID. You get an SMS receipt as soon as the office records it.',
                'স্কুল অফিসে বা স্কুলের বিকাশ/নগদ মার্চেন্ট নম্বরে পরিশোধ করে ট্রানজেকশন আইডি দেখান। অফিস জমা নিলেই এসএমএস রসিদ পাবেন।',
              )}
            </Notice>
          }
        />
      )}
      {tab === 'routine' && <ChildRoutine sectionId={child.section_id} />}
    </>
  );
}
