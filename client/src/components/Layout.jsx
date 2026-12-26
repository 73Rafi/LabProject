import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  GraduationCap,
  Wallet,
  CalendarClock,
  Megaphone,
  UserCog,
  Settings,
  LogOut,
  Menu,
  X,
  Building2,
  Baby,
  Languages,
  KeyRound,
  Bus,
  BookOpenCheck,
} from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useLang, useRoleLabel } from '../lib/i18n.jsx';
import { cx, Modal, Field, Input, Button, useAction } from './ui.jsx';
import { api } from '../lib/api.js';

function useNav() {
  const { user, meta } = useAuth();
  const { L, nm } = useLang();
  const r = user?.role;
  if (r === 'superadmin') return [{ to: '/platform', label: L('Schools & billing', 'স্কুল ও বিলিং'), icon: Building2 }];
  const items = [{ to: '/', label: L('Dashboard', 'ড্যাশবোর্ড'), icon: LayoutDashboard, end: true }];
  if (r === 'student' || r === 'parent') {
    items.push({ to: '/transport', label: L('School bus', 'স্কুল বাস'), icon: Bus });
    for (const c of meta?.children ?? []) items.push({ to: `/child/${c.id}`, label: nm(c).split(' ')[0], icon: Baby });
    items.push({ to: '/notices', label: L('Notices', 'নোটিশ'), icon: Megaphone });
    return items;
  }
  items.push({ to: '/students', label: L('Students', 'শিক্ষার্থী'), icon: Users });
  items.push({ to: '/attendance', label: L('Attendance', 'হাজিরা'), icon: CalendarCheck });
  items.push({ to: '/exams', label: L('Exams & results', 'পরীক্ষা ও ফলাফল'), icon: GraduationCap });
  if (r !== 'teacher') items.push({ to: '/fees', label: L('Fees & accounts', 'ফি ও হিসাব'), icon: Wallet });
  items.push({ to: '/routine', label: L('Class routine', 'ক্লাস রুটিন'), icon: CalendarClock });
  items.push({ to: '/notices', label: r === 'teacher' ? L('Notices', 'নোটিশ') : L('Notices & SMS', 'নোটিশ ও এসএমএস'), icon: Megaphone });
  if (r !== 'teacher') {
    items.push({ to: '/transport', label: L('School bus', 'স্কুল বাস'), icon: Bus });
    items.push({ to: '/users', label: L('Users', 'ব্যবহারকারী'), icon: UserCog });
    items.push({ to: '/settings', label: L('Settings', 'সেটিংস'), icon: Settings });
  }
  return items;
}

function ChangePasswordModal({ open, onClose }) {
  const { L } = useLang();
  const [form, setForm] = useState({ current_password: '', new_password: '', confirm: '' });
  const [run, busy] = useAction();
  const submit = async () => {
    const ok = await run(
      () => api('/auth/change-password', { method: 'POST', body: { current_password: form.current_password, new_password: form.new_password } }),
      L('Password changed. Other devices are signed out.', 'পাসওয়ার্ড পরিবর্তন হয়েছে। অন্য ডিভাইস থেকে সাইন আউট হয়েছে।'),
    );
    if (ok) {
      setForm({ current_password: '', new_password: '', confirm: '' });
      onClose();
    }
  };
  const mismatch = form.confirm && form.confirm !== form.new_password;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={L('Change password', 'পাসওয়ার্ড পরিবর্তন')}
      size="sm"
      footer={
        <Button onClick={submit} loading={busy} disabled={!form.current_password || !form.new_password || mismatch}>
          {L('Save password', 'সংরক্ষণ')}
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label={L('Current password', 'বর্তমান পাসওয়ার্ড')}>
          <Input type="password" autoComplete="current-password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} />
        </Field>
        <Field label={L('New password', 'নতুন পাসওয়ার্ড')} hint={L('8+ characters with letters and numbers.', '৮+ অক্ষর, অক্ষর ও সংখ্যা মিলিয়ে।')}>
          <Input type="password" autoComplete="new-password" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} />
        </Field>
        <Field label={L('Confirm new password', 'নতুন পাসওয়ার্ড আবার')} hint={mismatch ? L('Passwords do not match.', 'পাসওয়ার্ড মিলছে না।') : undefined}>
          <Input type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Layout() {
  const { user, meta, logout } = useAuth();
  const { L, nm, lang, toggle } = useLang();
  const roleLabel = useRoleLabel();
  const nav = useNav();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const school = meta?.school;

  const signOut = async () => {
    await logout();
    navigate('/login');
  };

  const linkCls = ({ isActive }) =>
    cx(
      'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
      isActive ? 'bg-white/12 text-white' : 'text-white/70 hover:bg-white/8 hover:text-white',
    );

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-9" />
          <div>
            <p className="text-sm font-bold tracking-wide text-white">Pathshala360</p>
            <p className="text-[11px] text-white/60">{L('School Management System', 'স্কুল ম্যানেজমেন্ট সিস্টেম')}</p>
          </div>
        </div>
        {school && (
          <div className="mt-4 rounded-lg bg-white/6 px-3 py-2.5">
            <p className="text-sm leading-snug font-semibold text-white">{nm(school)}</p>
            <p className="mt-0.5 text-[11px] text-white/60">
              {school.eiin && `EIIN ${school.eiin} · `}
              {L('Session', 'সেশন')} {school.academic_year}
            </p>
          </div>
        )}
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {nav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={linkCls} onClick={() => setOpen(false)}>
            <item.icon className="size-4.5 shrink-0" />
            {item.label}
          </NavLink>
        ))}
        {user.role === 'student' && user.studynest_enabled && (
          <a
            href="/api/auth/studynest/launch"
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/70 transition-colors hover:bg-white/8 hover:text-white"
            onClick={() => setOpen(false)}
          >
            <BookOpenCheck className="size-4.5 shrink-0" />
            {L('Open StudyNest', 'StudyNest খুলুন')}
          </a>
        )}
      </nav>
      <div className="border-t border-white/10 p-3">
        <div className="px-2 pb-2">
          <p className="truncate text-sm font-semibold text-white">{nm(user)}</p>
          <p className="text-xs text-accent-soft">{roleLabel(user.role)}</p>
        </div>
        <button type="button" onClick={() => setPw(true)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/8 hover:text-white">
          <KeyRound className="size-4" /> {L('Change password', 'পাসওয়ার্ড পরিবর্তন')}
        </button>
        <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/8 hover:text-white">
          <LogOut className="size-4" /> {L('Sign out', 'সাইন আউট')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 bg-navy lg:block no-print">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div className="absolute inset-0 bg-navy/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-navy shadow-xl">
            <button type="button" className="absolute top-4 right-3 rounded-lg p-1.5 text-white/70 hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Close menu">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-cream/90 px-4 backdrop-blur sm:px-6 no-print">
        <button type="button" className="rounded-lg p-2 text-navy hover:bg-sand lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <p className="truncate text-sm font-semibold text-navy lg:hidden">{school ? nm(school) : 'Pathshala360'}</p>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={toggle}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-semibold text-navy hover:bg-sand"
            title={L('Switch language', 'ভাষা পরিবর্তন')}
          >
            <Languages className="size-4" />
            {lang === 'bn' ? 'English' : 'বাংলা'}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 lg:pb-10">
        <Outlet />
      </main>

      {/* Mobile bottom navigation (first four destinations). */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-paper lg:hidden no-print">
        {nav.slice(0, 4).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-accent-deep' : 'text-muted')}
          >
            <item.icon className="size-5" />
            <span className="max-w-full truncate px-1">{item.label.split(' ')[0]}</span>
          </NavLink>
        ))}
      </nav>
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}
