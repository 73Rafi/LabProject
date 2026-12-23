import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useApi, api, qs } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang } from '../lib/i18n.jsx';
import { Card, PageHeader, Select, Loading, ErrorBox, Modal, Field, Input, Button, Badge, cx, useAction } from '../components/ui.jsx';

export function RoutineGrid({ data, onEdit, mode }) {
  const { L, day, nm, num } = useLang();
  const slotAt = (d, p) => data.slots.find((s) => s.day === d && s.period === p);
  return (
    <div className="scrollbar-thin -mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[720px] border-separate border-spacing-1.5 text-sm">
        <thead>
          <tr>
            <th className="w-24 text-left text-xs text-muted" />
            {data.periods.map((time, i) => (
              <th key={time} className="text-center text-xs font-semibold text-muted">
                {L('Period', 'পিরিয়ড')} {num(i + 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.days.map((d) => (
            <tr key={d}>
              <th className="pr-2 text-left text-sm font-semibold text-navy">{day(d)}</th>
              {data.periods.map((_, i) => {
                const slot = slotAt(d, i + 1);
                return (
                  <td key={i} className="p-0">
                    <button
                      type="button"
                      disabled={!onEdit}
                      onClick={() => onEdit?.(d, i + 1, slot)}
                      className={cx(
                        'flex min-h-20 w-full flex-col items-center justify-center rounded-lg border px-1.5 py-2 text-center transition-colors',
                        slot ? 'border-brand/20 bg-brand-soft/50' : 'border-dashed border-line bg-white',
                        onEdit && 'hover:border-navy',
                      )}
                    >
                      {slot ? (
                        <>
                          <span className="num text-[11px] text-muted">{slot.time}</span>
                          <span className="line-clamp-1 text-xs font-semibold text-navy">{nm(slot, 'subject_name')}</span>
                          <span className="line-clamp-1 text-[11px] text-muted">
                            {mode === 'teacher' ? `${slot.class_name.replace('Class ', '')}-${slot.section_name}` : (slot.teacher_name ?? '—')}
                          </span>
                        </>
                      ) : (
                        <span className="text-xs text-muted/60">{onEdit ? '+' : L('Free', 'ফাঁকা')}</span>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SlotEditor({ section, target, onClose, onSaved }) {
  const { meta } = useAuth();
  const { L, day, nm } = useLang();
  const defaultTimes = meta.school.periods[target.period - 1].split('-');
  const [form, setForm] = useState({ subject_id: target.slot?.subject_id ?? '', teacher_id: target.slot?.teacher_id ?? '', room: target.slot?.room ?? '', start_time: target.slot?.start_time ?? defaultTimes[0], end_time: target.slot?.end_time ?? defaultTimes[1] });
  const [run, busy] = useAction();
  const subjects = meta.subjects.filter((s) => s.class_id === section.class_id);
  const save = async (clear = false) => {
    const body = { section_id: section.id, day: target.day, period: target.period, ...(clear ? { subject_id: null } : form) };
    const ok = await run(() => api('/routine', { method: 'PUT', body }), L('Routine updated.', 'রুটিন হালনাগাদ হয়েছে।'));
    if (ok) {
      onSaved();
      onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${day(target.day)} · ${L('Period', 'পিরিয়ড')} ${target.period}`}
      footer={
        <>
          {target.slot && (
            <Button variant="dangerGhost" onClick={() => save(true)} loading={busy}>
              {L('Clear', 'খালি করুন')}
            </Button>
          )}
          <Button onClick={() => save(false)} loading={busy} disabled={!form.subject_id}>
            {L('Save', 'সংরক্ষণ')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={L('Start time (BDT)', 'শুরুর সময় (বাংলাদেশ)')}><Input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></Field>
          <Field label={L('End time (BDT)', 'শেষের সময় (বাংলাদেশ)')}><Input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></Field>
        </div>
        <Field label={L('Subject', 'বিষয়')}>
          <Select value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })}>
            <option value="">—</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {nm(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={L('Teacher', 'শিক্ষক')} hint={L('The system blocks double-booking a teacher. The teacher also gets marks-entry rights for this subject.', 'একই সময়ে শিক্ষককে দুই ক্লাসে দেওয়া যাবে না। শিক্ষক এই বিষয়ের নম্বর এন্ট্রির অধিকারও পাবেন।')}>
          <Select value={form.teacher_id} onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}>
            <option value="">—</option>
            {meta.teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {nm(t)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={L('Room', 'কক্ষ')}>
          <Input value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Routine() {
  const { meta, user } = useAuth();
  const { L, num, nm } = useLang();
  const manager = isManager(user);
  const [view, setView] = useState(user.role === 'teacher' ? 'me' : `s${meta.sections[0]?.id}`);
  const [editing, setEditing] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const path = view === 'me' ? '/routine' : view.startsWith('t') ? `/routine${qs({ teacher_id: view.slice(1) })}` : `/routine${qs({ section_id: view.slice(1) })}`;
  const { data, error, reload } = useApi(path);
  const section = data?.mode === 'section' ? data.section : null;

  return (
    <>
      <PageHeader
        eyebrow={L('Teachers & routine', 'শিক্ষক ও রুটিন')}
        title={L('Class routine', 'ক্লাস রুটিন')}
        subtitle={L('Weekly timetable (Saturday–Thursday). Teacher clashes are prevented automatically.', 'সাপ্তাহিক রুটিন (শনি–বৃহস্পতি)। শিক্ষকের সময় সংঘাত স্বয়ংক্রিয়ভাবে আটকানো হয়।')}
        actions={
          manager &&
          section && (
            <Button variant={editMode ? 'primary' : 'secondary'} icon={Pencil} onClick={() => setEditMode((v) => !v)}>
              {editMode ? L('Done editing', 'সম্পাদনা শেষ') : L('Edit routine', 'রুটিন সম্পাদনা')}
            </Button>
          )
        }
      />
      <Card
        title={data?.mode === 'teacher' ? L('Teacher timetable', 'শিক্ষকের রুটিন') : section ? `${section.class_name} – ${section.name}` : ''}
        subtitle={data?.mode === 'teacher' ? `${num(data.weekly_periods)} ${L('periods per week', 'পিরিয়ড প্রতি সপ্তাহে')}` : undefined}
        actions={
          <Select value={view} onChange={(e) => setView(e.target.value)} className="w-60">
            {user.role === 'teacher' && <option value="me">{L('My timetable', 'আমার রুটিন')}</option>}
            <optgroup label={L('Sections', 'শাখা')}>
              {meta.sections.map((s) => (
                <option key={s.id} value={`s${s.id}`}>
                  {s.class_name} – {s.name}
                </option>
              ))}
            </optgroup>
            {manager && (
              <optgroup label={L('Teachers', 'শিক্ষক')}>
                {meta.teachers.map((t) => (
                  <option key={t.id} value={`t${t.id}`}>
                    {nm(t)}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        }
      >
        <ErrorBox error={error} />
        {!data ? <Loading /> : <RoutineGrid data={data} mode={data.mode} onEdit={editMode && section ? (day, period, slot) => setEditing({ day, period, slot }) : undefined} />}
        {editMode && <Badge tone="accent" className="mt-3">{L('Click any cell to change it', 'পরিবর্তন করতে যেকোনো ঘরে ক্লিক করুন')}</Badge>}
      </Card>
      {editing && section && <SlotEditor section={section} target={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}
