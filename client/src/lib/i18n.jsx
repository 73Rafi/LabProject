import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const LangContext = createContext(null);

const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_BN = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('sms_lang') || 'en');

  useEffect(() => {
    localStorage.setItem('sms_lang', lang);
    document.documentElement.lang = lang;
    document.body.classList.toggle('lang-bn', lang === 'bn');
  }, [lang]);

  const value = useMemo(() => {
    const bn = lang === 'bn';
    const locale = bn ? 'bn-BD' : 'en-IN';
    const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    const gpaFmt = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dateFmt = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const dateTimeFmt = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Dhaka',
    });
    const monthFmt = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const shortMonthFmt = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', { month: 'short', timeZone: 'UTC' });
    const dayMonthFmt = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return {
      lang,
      setLang,
      toggle: () => setLang((l) => (l === 'bn' ? 'en' : 'bn')),
      /** Inline bilingual text: L('Students', 'শিক্ষার্থী'). */
      L: (en, bnText) => (bn && bnText ? bnText : en),
      /** Picks name_bn when Bangla is active and a Bangla name exists. */
      nm: (o, key = 'name') => (o ? (bn && o[`${key}_bn`]) || o[key] : ''),
      num: (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : nf.format(n)),
      money: (n) => (n === null || n === undefined ? '—' : `৳${nf.format(Math.round(n))}`),
      gpa: (n) => (n === null || n === undefined ? '—' : gpaFmt.format(n)),
      pct: (n) => (n === null || n === undefined ? '—' : `${nf.format(n)}%`),
      date: (d) => (d ? dateFmt.format(new Date(`${String(d).slice(0, 10)}T00:00:00Z`)) : '—'),
      dayMonth: (d) => (d ? dayMonthFmt.format(new Date(`${String(d).slice(0, 10)}T00:00:00Z`)) : '—'),
      dateTime: (iso) => (iso ? dateTimeFmt.format(new Date(iso)) : '—'),
      month: (p) => (p ? monthFmt.format(new Date(`${p}-01T00:00:00Z`)) : '—'),
      shortMonth: (p) => shortMonthFmt.format(new Date(`${p}-01T00:00:00Z`)),
      day: (i) => (bn ? DAY_BN : DAY_EN)[i],
    };
  }, [lang]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);

/** Today's date in Bangladesh, as YYYY-MM-DD. */
export const todayDhaka = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const currentPeriod = () => todayDhaka().slice(0, 7);
export const addMonths = (p, n) => {
  const [y, m] = p.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

export function useRoleLabel() {
  const { L } = useLang();
  return useCallback(
    (role) =>
      ({
        superadmin: L('Platform admin', 'প্ল্যাটফর্ম অ্যাডমিন'),
        headteacher: L('Head teacher', 'প্রধান শিক্ষক'),
        staff: L('Office staff', 'অফিস স্টাফ'),
        teacher: L('Teacher', 'শিক্ষক'),
        student: L('Student', 'শিক্ষার্থী'),
        parent: L('Parent', 'অভিভাবক'),
      })[role] ?? role,
    [L],
  );
}
