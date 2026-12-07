import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Languages, LogIn, ShieldCheck, Smartphone, Wallet, GraduationCap } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useLang, useRoleLabel } from '../lib/i18n.jsx';
import { Button, Field, Input, ErrorBox } from '../components/ui.jsx';

const DEMO = [
  { role: 'headteacher', email: 'head@hmhs.test', password: 'Head@2026', name: 'Md. Shamsul Huda' },
  { role: 'staff', email: 'office@hmhs.test', password: 'Office@2026', name: 'Afroza Begum' },
  { role: 'teacher', email: 'teacher@hmhs.test', password: 'Teacher@2026', name: 'Rehana Parveen' },
  { role: 'parent', email: 'parent@hmhs.test', password: 'Parent@2026', name: 'Md. Rafiqul Islam' },
  { role: 'student', email: 'student@hmhs.test', password: 'Student@2026', name: 'Tanvir Ahmed' },
  { role: 'superadmin', email: 'admin@devloop.test', password: 'DevLoop@2026', name: 'DevLoop' },
];

export default function Login() {
  const { login } = useAuth();
  const { L, lang, toggle } = useLang();
  const roleLabel = useRoleLabel();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(email, password);
      navigate(u.role === 'superadmin' ? '/platform' : '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const features = [
    { icon: Smartphone, text: L('Attendance in 1 minute; parents get an SMS the same day', '১ মিনিটে হাজিরা; অভিভাবক একই দিনে এসএমএস পান') },
    { icon: GraduationCap, text: L('Automatic GPA, merit list and printable mark sheets', 'স্বয়ংক্রিয় জিপিএ, মেধাতালিকা ও মার্কশিট') },
    { icon: Wallet, text: L('Fees with bKash/Nagad/bank, receipts and due reminders', 'বিকাশ/নগদ/ব্যাংকে ফি, রসিদ ও বকেয়া রিমাইন্ডার') },
    { icon: ShieldCheck, text: L('Role-based access; every school’s data kept separate', 'ভূমিকাভিত্তিক প্রবেশাধিকার; প্রতিটি স্কুলের তথ্য আলাদা') },
  ];

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden flex-col justify-between bg-navy p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-10" />
          <p className="font-bold tracking-wide">DevLoop SMS</p>
        </div>
        <div>
          <p className="text-xs font-bold tracking-[0.16em] text-accent uppercase">{L('Bangla + English school platform', 'বাংলা + ইংরেজি স্কুল প্ল্যাটফর্ম')}</p>
          <h1 className="mt-3 text-4xl leading-tight font-bold xl:text-5xl">{L('School Management System', 'স্কুল ম্যানেজমেন্ট সিস্টেম')}</h1>
          <p className="mt-4 max-w-lg text-white/70">
            {L(
              'Admission, attendance, exams, fees and parent communication in one secure system, for BDT 12 per student per month.',
              'ভর্তি, হাজিরা, পরীক্ষা, ফি ও অভিভাবক যোগাযোগ এক নিরাপদ সিস্টেমে, প্রতি শিক্ষার্থী মাসে মাত্র ১২ টাকা।',
            )}
          </p>
          <ul className="mt-8 space-y-3">
            {features.map((f) => (
              <li key={f.text} className="flex items-center gap-3 text-sm text-white/85">
                <span className="grid size-8 place-items-center rounded-lg bg-white/8">
                  <f.icon className="size-4 text-accent" />
                </span>
                {f.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-white/50">Team DevLoop · {L('Software Engineering Project', 'সফটওয়্যার ইঞ্জিনিয়ারিং প্রজেক্ট')}</p>
      </section>

      <section className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex justify-end">
          <button type="button" onClick={toggle} className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-semibold text-navy hover:bg-sand">
            <Languages className="size-4" />
            {lang === 'bn' ? 'English' : 'বাংলা'}
          </button>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
          <div className="mb-6 lg:hidden">
            <img src="/favicon.svg" alt="" className="size-11" />
          </div>
          <h2 className="text-2xl font-bold text-navy">{L('Sign in', 'সাইন ইন')}</h2>
          <p className="mt-1 text-sm text-muted">{L('Use the account your school office gave you.', 'স্কুল অফিস থেকে দেওয়া অ্যাকাউন্ট ব্যবহার করুন।')}</p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label={L('Email', 'ইমেইল')}>
              <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@school.edu.bd" />
            </Field>
            <Field label={L('Password', 'পাসওয়ার্ড')}>
              <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <ErrorBox error={error} />
            <Button type="submit" size="lg" icon={LogIn} loading={busy} className="w-full">
              {L('Sign in', 'সাইন ইন')}
            </Button>
          </form>

          <div className="mt-8 rounded-xl border border-line bg-paper p-4">
            <p className="text-xs font-bold tracking-wide text-muted uppercase">{L('Demo accounts · pilot school', 'ডেমো অ্যাকাউন্ট · পাইলট স্কুল')}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {DEMO.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => {
                    setEmail(d.email);
                    setPassword(d.password);
                    setError(null);
                  }}
                  className="rounded-lg border border-line bg-white px-3 py-2 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
                >
                  <span className="block text-sm font-semibold text-navy">{roleLabel(d.role)}</span>
                  <span className="block truncate text-xs text-muted">{d.email}</span>
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">{L('Click an account to fill the form, then sign in.', 'একটি অ্যাকাউন্টে ক্লিক করে সাইন ইন করুন।')}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
