import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, Search, Users } from 'lucide-react';
import { useApi, qs } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Input, Select, Table, Th, Td, Badge, Loading, ErrorBox, Empty } from '../components/ui.jsx';
import StudentForm from '../components/StudentForm.jsx';

export default function Students() {
  const { user, meta, refreshMeta } = useAuth();
  const { L, num, money, pct, nm } = useLang();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ class_id: '', section_id: '', q: '', status: 'active' });
  const [search, setSearch] = useState('');
  const [admit, setAdmit] = useState(false);
  const { data, error, loading, reload } = useApi(`/students${qs(filters)}`);
  const manager = isManager(user);
  const sections = meta.sections.filter((s) => !filters.class_id || String(s.class_id) === filters.class_id);

  return (
    <>
      <PageHeader
        eyebrow={L('Student & admission', 'শিক্ষার্থী ও ভর্তি')}
        title={L('Students', 'শিক্ষার্থী')}
        subtitle={L('Every student record in one place: class, roll, guardian contact, attendance and dues.', 'সব শিক্ষার্থীর তথ্য এক জায়গায়: শ্রেণি, রোল, অভিভাবক, উপস্থিতি ও বকেয়া।')}
        actions={
          manager && (
            <Button icon={UserPlus} variant="accent" onClick={() => setAdmit(true)}>
              {L('New admission', 'নতুন ভর্তি')}
            </Button>
          )
        }
      />
      <Card>
        <form
          className="mb-4 grid gap-3 sm:grid-cols-[1fr_10rem_10rem_9rem]"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters((f) => ({ ...f, q: search }));
          }}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input className="pl-9" placeholder={L('Search name, ID or guardian phone…', 'নাম, আইডি বা অভিভাবকের ফোন খুঁজুন…')} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => setFilters((f) => ({ ...f, q: search }))} />
          </div>
          <Select value={filters.class_id} onChange={(e) => setFilters((f) => ({ ...f, class_id: e.target.value, section_id: '' }))}>
            <option value="">{L('All classes', 'সব শ্রেণি')}</option>
            {meta.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {nm(c)}
              </option>
            ))}
          </Select>
          <Select value={filters.section_id} onChange={(e) => setFilters((f) => ({ ...f, section_id: e.target.value }))}>
            <option value="">{L('All sections', 'সব শাখা')}</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.class_name} – {s.name}
              </option>
            ))}
          </Select>
          <Select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="active">{L('Active', 'সক্রিয়')}</option>
            <option value="left">{L('Left (TC)', 'চলে গেছে (টিসি)')}</option>
            <option value="all">{L('All', 'সব')}</option>
          </Select>
        </form>
        <ErrorBox error={error} onRetry={reload} />
        {loading && !data ? (
          <Loading />
        ) : data?.length ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{L('Roll', 'রোল')}</Th>
                  <Th>{L('Student', 'শিক্ষার্থী')}</Th>
                  <Th>{L('Class', 'শ্রেণি')}</Th>
                  <Th>{L('Guardian', 'অভিভাবক')}</Th>
                  <Th className="text-right">{L('Attendance', 'উপস্থিতি')}</Th>
                  {manager && <Th className="text-right">{L('Due', 'বকেয়া')}</Th>}
                </tr>
              </thead>
              <tbody>
                {data.map((s) => (
                  <tr key={s.id} className="cursor-pointer hover:bg-sand/40" onClick={() => navigate(`/students/${s.id}`)}>
                    <Td className="num font-semibold text-navy">{num(s.roll)}</Td>
                    <Td>
                      <Link to={`/students/${s.id}`} className="font-semibold text-navy hover:underline" onClick={(e) => e.stopPropagation()}>
                        {nm(s)}
                      </Link>
                      <span className="num block text-xs text-muted">
                        {s.student_code}
                        {s.discount_pct > 0 && ` · ${num(s.discount_pct)}% ${L('discount', 'ছাড়')}`}
                        {s.status !== 'active' && ' · '}
                        {s.status !== 'active' && <Badge>{s.status}</Badge>}
                      </span>
                    </Td>
                    <Td className="text-muted">
                      {s.class_name} – {s.section_name}
                    </Td>
                    <Td>
                      <span className="block">{s.guardian_name}</span>
                      <span className="num text-xs text-muted">{s.guardian_phone}</span>
                    </Td>
                    <Td className="num text-right">
                      {s.attendance_pct === null ? '—' : <span className={s.attendance_pct < meta.school.min_attendance ? 'font-semibold text-bad' : ''}>{pct(s.attendance_pct)}</span>}
                    </Td>
                    {manager && <Td className={`num text-right font-semibold ${s.due > 0 ? 'text-bad' : 'text-muted'}`}>{s.due > 0 ? money(s.due) : '—'}</Td>}
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="mt-3 text-xs text-muted">
              {num(data.length)} {L('students', 'জন শিক্ষার্থী')}
            </p>
          </>
        ) : (
          <Empty icon={Users} title={L('No students found', 'কোনো শিক্ষার্থী পাওয়া যায়নি')} />
        )}
      </Card>
      {admit && (
        <StudentForm
          open
          onClose={() => setAdmit(false)}
          onSaved={(out) => {
            reload();
            refreshMeta();
            navigate(`/students/${out.id}`);
          }}
        />
      )}
    </>
  );
}
