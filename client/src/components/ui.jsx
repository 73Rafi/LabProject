import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Inbox, Loader2, X, XCircle, Info } from 'lucide-react';
import { useLang } from '../lib/i18n.jsx';

export const cx = (...c) => c.filter(Boolean).join(' ');

// ---------- buttons ----------

const VARIANTS = {
  primary: 'bg-navy text-white hover:bg-navy-soft disabled:bg-navy/50',
  accent: 'bg-accent text-white hover:bg-accent-deep disabled:bg-accent/50',
  secondary: 'bg-white text-navy border border-line hover:bg-sand disabled:opacity-50',
  ghost: 'text-navy hover:bg-sand disabled:opacity-50',
  danger: 'bg-bad text-white hover:bg-bad/90 disabled:bg-bad/50',
  dangerGhost: 'text-bad hover:bg-bad-soft disabled:opacity-50',
};

export function Button({ variant = 'primary', size = 'md', icon: Icon, loading, className, children, ...props }) {
  const sizes = { sm: 'h-8 px-3 text-sm gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-5 text-base gap-2' };
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center rounded-lg font-semibold transition-colors disabled:cursor-not-allowed whitespace-nowrap',
        VARIANTS[variant],
        sizes[size],
        className,
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4 shrink-0" /> : null}
      {children}
    </button>
  );
}

// ---------- layout blocks ----------

export function Card({ title, subtitle, actions, children, className, bodyClass, accent }) {
  return (
    <section className={cx('rounded-xl border border-line bg-paper shadow-[0_1px_2px_rgba(19,32,58,0.04)]', accent && `border-t-4 ${accent}`, className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-navy">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('p-5', title && 'pt-3', bodyClass)}>{children}</div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent-deep">{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-bold text-navy sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-sand text-ink',
  brand: 'bg-brand-soft text-navy',
  accent: 'bg-accent-soft text-navy',
  ok: 'bg-ok-soft text-ok',
  bad: 'bg-bad-soft text-bad',
  warn: 'bg-warn-soft text-warn',
};

export function Badge({ tone = 'neutral', children, className }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', TONES[tone], className)}>{children}</span>;
}

export function Stat({ label, value, sub, icon: Icon, tone = 'brand', className }) {
  const iconTone = { brand: 'text-brand bg-brand-soft', accent: 'text-accent-deep bg-accent-soft', ok: 'text-ok bg-ok-soft', bad: 'text-bad bg-bad-soft', warn: 'text-warn bg-warn-soft' }[tone];
  return (
    <div className={cx('rounded-xl border border-line bg-paper p-4', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{label}</p>
        {Icon && (
          <span className={cx('grid size-8 place-items-center rounded-lg', iconTone)}>
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <p className="num mt-1 text-2xl font-bold text-navy">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function ProgressBar({ value, tone = 'brand', className }) {
  const color = { brand: 'bg-brand', ok: 'bg-ok', warn: 'bg-accent', bad: 'bg-bad' }[tone];
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-sand', className)}>
      <div className={cx('h-full rounded-full transition-all', color)} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('scrollbar-thin -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line px-1 no-print', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            '-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors',
            value === t.id ? 'border-accent text-navy' : 'border-transparent text-muted hover:text-navy',
          )}
        >
          {t.icon && <t.icon className="size-4" />}
          {t.label}
          {t.count !== undefined && <span className="num rounded-full bg-sand px-1.5 text-xs">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- states ----------

export function Loading({ label }) {
  const { L } = useLang();
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Loader2 className="size-5 animate-spin" />
      {label ?? L('Loading…', 'লোড হচ্ছে…')}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  const { L } = useLang();
  if (!error) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-bad/30 bg-bad-soft px-4 py-3 text-sm text-bad">
      <AlertTriangle className="size-4 shrink-0" />
      <span className="flex-1">{error.message ?? String(error)}</span>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {L('Try again', 'আবার চেষ্টা করুন')}
        </Button>
      )}
    </div>
  );
}

export function Empty({ icon: Icon = Inbox, title, text, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-sand text-muted">
        <Icon className="size-6" />
      </span>
      <p className="mt-3 font-semibold text-navy">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'brand', icon: Icon = Info, children, className }) {
  const tones = { brand: 'border-brand/25 bg-brand-soft/60 text-navy', warn: 'border-warn/25 bg-warn-soft text-warn', ok: 'border-ok/25 bg-ok-soft text-ok', bad: 'border-bad/25 bg-bad-soft text-bad' };
  return (
    <div className={cx('flex items-start gap-3 rounded-lg border px-4 py-3 text-sm', tones[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="flex-1">{children}</div>
    </div>
  );
}

// ---------- forms ----------

export function Field({ label, hint, children, className, required }) {
  return (
    <label className={cx('block', className)}>
      {label && (
        <span className="mb-1.5 block text-sm font-medium text-navy">
          {label}
          {required && <span className="text-bad"> *</span>}
        </span>
      )}
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-sand';

export const Input = ({ className, ...p }) => <input className={cx(inputCls, 'h-10', className)} {...p} />;
export const Textarea = ({ className, ...p }) => <textarea className={cx(inputCls, 'py-2', className)} rows={3} {...p} />;
export function Select({ className, children, ...p }) {
  return (
    <select className={cx(inputCls, 'h-10 pr-8', className)} {...p}>
      {children}
    </select>
  );
}

// ---------- modal ----------

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector('input, select, textarea, button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/40 p-0 sm:items-center sm:p-4 no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} role="dialog" aria-modal="true" className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-paper shadow-2xl sm:rounded-2xl', widths[size])}>
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
          <h2 className="text-lg font-semibold text-navy">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-sand" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Asks for a reason (void, cancel, unpublish …) before a sensitive action. */
export function ReasonModal({ open, title, text, confirmLabel, onClose, onConfirm, danger = true }) {
  const { L } = useLang();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const submit = async () => {
    setBusy(true);
    try {
      await onConfirm(reason);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {L('Cancel', 'বাতিল')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={reason.trim().length < 5} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {text && <p className="mb-3 text-sm text-muted">{text}</p>}
      <Field label={L('Reason (kept in the audit log)', 'কারণ (অডিট লগে সংরক্ষিত থাকবে)')} hint={L('At least 5 characters.', 'কমপক্ষে ৫ অক্ষর।')}>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

// ---------- toasts ----------

const ToastContext = createContext(() => {});

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((type, text) => {
    const id = Math.random();
    setItems((xs) => [...xs, { id, type, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), type === 'error' ? 7000 : 4500);
  }, []);
  const icons = { success: CheckCircle2, error: XCircle, info: Info };
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:pr-6 no-print" aria-live="polite">
        {items.map((t) => {
          const Icon = icons[t.type] ?? Info;
          return (
            <div
              key={t.id}
              className={cx(
                'pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-4 py-3 text-sm font-medium shadow-lg',
                t.type === 'error' ? 'bg-bad text-white' : t.type === 'success' ? 'bg-navy text-white' : 'bg-white text-navy',
              )}
            >
              <Icon className="mt-0.5 size-4 shrink-0" />
              {t.text}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/** Runs an async action with toast feedback; returns the result or undefined on error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn, successText) => {
      setBusy(true);
      try {
        const out = await fn();
        if (successText) toast('success', typeof successText === 'function' ? successText(out) : successText);
        return out;
      } catch (err) {
        toast('error', err.message);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [run, busy];
}

// ---------- tables ----------

export function Table({ children, className }) {
  return (
    <div className={cx('scrollbar-thin -mx-5 overflow-x-auto', className)}>
      <table className="w-full min-w-max border-collapse text-sm">{children}</table>
    </div>
  );
}
export const Th = ({ children, className, ...p }) => (
  <th className={cx('border-b border-line bg-sand/60 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted first:pl-5 last:pr-5', className)} {...p}>
    {children}
  </th>
);
export const Td = ({ children, className, ...p }) => (
  <td className={cx('border-b border-line/70 px-3 py-2.5 align-middle first:pl-5 last:pr-5', className)} {...p}>
    {children}
  </td>
);
