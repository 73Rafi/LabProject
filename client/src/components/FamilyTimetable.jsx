import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bus, CalendarDays, ChevronDown, ChevronLeft, ChevronRight,
  GraduationCap, MapPin, MessageSquare, Phone, School, Sun,
} from 'lucide-react';
import { useApi, qs } from '../lib/api.js';
import { todayDhaka, useLang } from '../lib/i18n.jsx';
import { Card, Input, Empty, ErrorBox, Loading, Button, cx } from './ui.jsx';

const CHILD_COLORS = [
  { color: '#2563a0', soft: '#edf4fc', line: '#c5d9ef' },
  { color: '#996018', soft: '#fff6e8', line: '#edd4ae' },
  { color: '#38734b', soft: '#eef7ef', line: '#c8e2ce' },
  { color: '#7750a3', soft: '#f5f0fb', line: '#ddcdec' },
  { color: '#a04769', soft: '#fcf0f5', line: '#edcbd8' },
];

function shiftDate(value, amount) {
  const next = new Date(`${value}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

function ClockTime({ value }) {
  const { L, lang } = useLang();
  if (!value) return <span className="text-muted">—</span>;
  const [hour, minute] = value.split(':').map(Number);
  const period = hour < 6 ? L('AM', 'রাত') : hour < 12 ? L('AM', 'সকাল') : hour < 16 ? L('PM', 'দুপুর') : hour < 18 ? L('PM', 'বিকেল') : L('PM', 'রাত');
  const time = `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`;
  const localized = lang === 'bn' ? time.replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[Number(digit)]) : time;
  return <time dateTime={value} className="num inline-flex flex-wrap items-baseline justify-center gap-x-1.5">
    <span>{localized}</span><span className="text-xs font-medium text-muted">{period}</span>
  </time>;
}

export function DriverContact({ enrollment, compact = false }) {
  const { L } = useLang();
  const links = [
    { Icon: Phone, href: `tel:${enrollment.driver_phone}`, label: L('Call driver', 'ড্রাইভারকে কল') },
    { Icon: MessageSquare, href: `sms:${enrollment.driver_phone}`, label: L('Message driver (SMS)', 'ড্রাইভারকে মেসেজ (SMS)') },
  ];
  return <div className={cx('flex flex-wrap gap-2 text-sm font-semibold text-brand', !compact && 'mt-3')}>
    {links.map(({ Icon, href, label }) => <a key={href} href={href} title={label} aria-label={label}
      className={cx('inline-flex items-center justify-center gap-1.5', compact ? 'size-11 rounded-xl border border-line bg-white hover:bg-sand' : 'hover:underline')}>
      <Icon className="size-4" />{!compact && label}
    </a>)}
  </div>;
}

function ChildDay({ child, color, schoolDay }) {
  const { L, nm, num } = useLang();
  const bus = child.transport;
  const active = child.status === 'active';
  const hasBus = active && !!bus?.active;
  const steps = [];
  if (schoolDay && active) {
    if (hasBus) steps.push({ key: 'pickup', Icon: Bus, label: L('Bus pickup', 'বাসে ওঠা'), time: bus.pickup_time, detail: bus.stop_name });
    if (child.start_time) {
      steps.push({ key: 'start', Icon: School, label: L('Classes start', 'ক্লাস শুরু'), time: child.start_time, detail: L(`${num(child.slots.length)} classes`, `${num(child.slots.length)}টি ক্লাস`) });
      steps.push({ key: 'end', Icon: GraduationCap, label: L('Classes end', 'ক্লাস শেষ'), time: child.end_time });
    }
    if (hasBus) steps.push({ key: 'dropoff', Icon: MapPin, label: L('Bus drop-off', 'বাস থেকে নামা'), time: bus.dropoff_time, detail: bus.stop_name });
  }
  return <article className="overflow-hidden rounded-2xl border border-line bg-white" aria-label={L(`${nm(child)}'s day`, `${nm(child)}-এর দিনের রুটিন`)}
    style={{ '--child-color': color.color, '--child-soft': color.soft, '--child-line': color.line }}>
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 px-4 py-4 sm:px-5" style={{ background: color.soft }}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white text-lg font-bold" style={{ color: color.color }} aria-hidden="true">{Array.from(nm(child))[0]}</span>
        <div className="min-w-0"><h3 className="font-bold text-navy">{nm(child)}</h3><p className="text-xs text-muted">{child.class_name} · {child.section_name}</p></div>
      </div>
      {hasBus && <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold" style={{ color: color.color }}><Bus className="size-3.5" />{L('School bus', 'স্কুল বাস')}</span>}
    </header>

    {steps.length ? <ol className="family-journey" style={{ '--journey-stops': steps.length }} aria-label={L('Scheduled journey', 'নির্ধারিত সময়সূচি')}>
      {steps.map(({ key, Icon, label, time, detail }) => <li key={key} className="family-journey-step">
        <span className="family-journey-icon" aria-hidden="true"><Icon className="size-6" strokeWidth={1.8} /></span>
        <div className="family-journey-content">
          <p className="text-xs font-semibold text-muted sm:text-sm">{label}</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-navy sm:text-3xl"><ClockTime value={time} /></p>
          {detail && <p className="mt-1 truncate text-xs text-muted" title={detail}>{detail}</p>}
        </div>
      </li>)}
    </ol> : <div className="flex items-center gap-3 px-5 py-6 text-sm text-muted"><CalendarDays className="size-5 shrink-0" />{!active ? L('Student is inactive', 'শিক্ষার্থী সক্রিয় নেই') : !schoolDay ? L('No classes scheduled', 'ক্লাসের সময়সূচি নেই') : L('Class times not added yet', 'এখনো ক্লাসের সময় যোগ করা হয়নি')}</div>}

    {schoolDay && active && !child.start_time && hasBus && <p className="px-5 pb-4 text-xs text-muted">{L('Class times not added yet', 'এখনো ক্লাসের সময় যোগ করা হয়নি')}</p>}
    {schoolDay && active && !!bus && !bus.active && <p className="px-5 pb-4 text-sm text-warn">{L('Bus route is inactive. Contact the school.', 'বাস রুট বন্ধ। স্কুলে যোগাযোগ করুন।')}</p>}

    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line/60 px-4 py-3 sm:px-5">
      {child.slots.length ? <details className="group min-w-0 flex-1 basis-40">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-muted hover:text-navy [&::-webkit-details-marker]:hidden"><ChevronDown className="size-4 transition-transform group-open:rotate-180" />{L('View classes', 'ক্লাসের বিস্তারিত')}</summary>
        <ol className="mt-2 space-y-2 pb-2" aria-label={L('Class details', 'ক্লাসের বিস্তারিত')}>
          {child.slots.map((slot) => <li key={slot.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-cream px-3 py-2 text-sm">
            <span className="num text-xs font-semibold text-muted">{slot.start_time}–{slot.end_time}</span><span className="font-semibold text-navy">{nm(slot, 'subject_name')}</span>
            {(slot.teacher_name || slot.room) && <span className="w-full text-xs text-muted">{[slot.teacher_name, slot.room && `${L('Room', 'কক্ষ')} ${slot.room}`].filter(Boolean).join(' · ')}</span>}
          </li>)}
        </ol>
      </details> : <span />}
      {active && <div className="flex flex-wrap items-center gap-2 self-start">
        {bus && <DriverContact enrollment={bus} compact />}
        <Link to={`/transport?child=${child.id}`} className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold', bus ? 'bg-navy text-white hover:bg-navy-soft' : 'border border-line text-brand hover:bg-sand')}><Bus className="size-4" />{bus ? L('Track bus', 'বাস দেখুন') : L('Add school bus', 'স্কুল বাস যোগ করুন')}</Link>
      </div>}
    </footer>
  </article>;
}

export default function FamilyTimetable() {
  const { L, nm, day, dayMonth } = useLang();
  const today = todayDhaka();
  const [selectedDate, setSelectedDate] = useState(today);
  const [childId, setChildId] = useState('');
  const { data, error, reload } = useApi(`/family/timetable${qs({ date: selectedDate })}`);
  const children = data?.children.map((child, index) => ({ ...child, color: CHILD_COLORS[index % CHILD_COLORS.length] })).filter((child) => !childId || String(child.id) === childId) ?? [];
  return <Card className="mb-5" title={L('The school day, at a glance', 'এক নজরে সন্তানদের দিনের রুটিন')} actions={<span className="text-xs text-muted">{L('Bangladesh time', 'বাংলাদেশ সময়')}</span>}>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cream p-3">
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" className="size-10 !px-0" aria-label={L('Previous day', 'আগের দিন')} disabled={selectedDate <= '1900-01-01'} onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}><ChevronLeft className="size-4" /></Button>
        <div className="min-w-28 text-center"><p className="font-bold text-navy">{selectedDate === today ? L('Today', 'আজ') : day(new Date(`${selectedDate}T00:00:00Z`).getUTCDay())}</p><p className="text-xs text-muted">{dayMonth(selectedDate)}</p></div>
        <Button variant="secondary" size="sm" className="size-10 !px-0" aria-label={L('Next day', 'পরের দিন')} disabled={selectedDate >= '9999-12-31'} onClick={() => setSelectedDate(shiftDate(selectedDate, 1))}><ChevronRight className="size-4" /></Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {selectedDate !== today && <Button variant="ghost" size="sm" onClick={() => setSelectedDate(today)}>{L('Today', 'আজ')}</Button>}
        <Input aria-label={L('Choose date', 'তারিখ বেছে নিন')} type="date" min="1900-01-01" max="9999-12-31" className="w-40" value={selectedDate} onChange={(event) => { const value = event.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(value)) setSelectedDate(value); }} />
      </div>
    </div>

    {data && data.children.length > 1 && <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label={L('Choose children', 'সন্তান বেছে নিন')}>
      <button type="button" aria-pressed={!childId} onClick={() => setChildId('')} className={cx('min-h-10 rounded-full border px-4 text-sm font-semibold', !childId ? 'border-navy bg-navy text-white' : 'border-line bg-white text-muted')}>{L('All children', 'সব সন্তান')}</button>
      {data.children.map((child, index) => <button key={child.id} type="button" aria-pressed={childId === String(child.id)} onClick={() => setChildId(String(child.id))} className={cx('inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold', childId === String(child.id) ? 'border-navy bg-white text-navy ring-1 ring-navy' : 'border-line bg-white text-muted')}><span className="size-2.5 rounded-full" style={{ background: CHILD_COLORS[index % CHILD_COLORS.length].color }} aria-hidden="true" />{nm(child)}</button>)}
    </div>}
    <ErrorBox error={error} onRetry={reload} />
    {!data && !error && <Loading />}
    {data && <>
      {!data.school_day && <div className="mb-4 flex items-center gap-3 rounded-xl bg-accent-soft/40 p-4"><Sun className="size-8 shrink-0 text-accent-deep" /><div><p className="font-bold text-navy">{L('A day off', 'ছুটির দিন')}</p><p className="text-sm text-muted">{data.holiday ?? L('Weekly holiday', 'সাপ্তাহিক ছুটি')}</p></div></div>}
      <div className="space-y-4">{children.map((child) => <ChildDay key={`${selectedDate}-${child.id}`} child={child} color={child.color} schoolDay={data.school_day} />)}</div>
      {!children.length && <Empty icon={CalendarDays} title={L('No children to show', 'দেখানোর মতো সন্তান নেই')} />}
    </>}
  </Card>;
}
