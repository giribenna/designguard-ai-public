import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Classification, Severity, Verification } from '../lib/types';
import { cx } from '../lib/util';

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'violet' | 'teal';
const variants: Record<BtnVariant, string> = {
  primary: 'bg-blue-700 text-white hover:bg-blue-800 disabled:bg-blue-700/50',
  teal: 'bg-teal-700 text-white hover:bg-teal-800 disabled:bg-teal-700/50',
  violet: 'bg-violet-700 text-white hover:bg-violet-800 disabled:bg-violet-700/50',
  secondary: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  ghost: 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
  danger: 'bg-red-700 text-white hover:bg-red-800 disabled:bg-red-700/50',
};
export function Button({ variant = 'primary', size = 'md', loading, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md'; loading?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:cursor-not-allowed', size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm', variants[variant], className)}>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
export function LinkButton({ to, variant = 'primary', className, children }: { to: string; variant?: BtnVariant; className?: string; children: ReactNode }) {
  return <Link to={to} className={cx('inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors', variants[variant], className)}>{children}</Link>;
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="muted mt-1 max-w-3xl text-sm">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, bodyClass }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          {typeof title === 'string' ? <h2 className="text-sm font-semibold">{title}</h2> : title}
          {actions}
        </div>
      )}
      <div className={cx('p-4', bodyClass)}>{children}</div>
    </section>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 px-6 py-12 text-center dark:border-slate-700">
      {icon && <div className="mb-3 text-slate-400" aria-hidden>{icon}</div>}
      <h3 className="font-semibold">{title}</h3>
      {body && <p className="muted mt-1 max-w-md text-sm">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Alert({ kind = 'info', title, children, className }: { kind?: 'info' | 'success' | 'warning' | 'error'; title?: string; children?: ReactNode; className?: string }) {
  const s = {
    info: ['border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-100', Info],
    success: ['border-green-200 bg-green-50 text-green-900 dark:border-green-900 dark:bg-green-950/50 dark:text-green-100', CheckCircle2],
    warning: ['border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100', AlertTriangle],
    error: ['border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100', XCircle],
  } as const;
  const [cls, Icon] = s[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-md border p-3 text-sm', cls, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{title && <div className="font-semibold">{title}</div>}{children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}</div>
    </div>
  );
}

export const sevStyle: Record<Severity, string> = {
  critical: 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800',
  high: 'bg-orange-100 text-orange-800 ring-orange-300 dark:bg-orange-950 dark:text-orange-200 dark:ring-orange-800',
  medium: 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800',
  low: 'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800',
  info: 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600',
};
export const sevDot: Record<Severity, string> = { critical: 'bg-red-600', high: 'bg-orange-500', medium: 'bg-amber-500', low: 'bg-sky-500', info: 'bg-slate-400' };
export const sevLabel: Record<Severity, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Informational' };

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', className ?? 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600')}>{children}</span>;
}
export const SeverityBadge = ({ s }: { s: Severity }) => <Badge className={sevStyle[s]}>{sevLabel[s]}</Badge>;

export const verifyMeta: Record<Verification, { label: string; cls: string; help: string }> = {
  measured: { label: 'Measured', cls: 'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-800', help: 'Calculated deterministically from the image pixels or file data.' },
  automated: { label: 'Automated test', cls: 'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-800', help: 'Confirmed by an automated rule (axe-core) on the live page.' },
  estimated: { label: 'Automated estimate', cls: 'bg-sky-100 text-sky-900 ring-sky-300 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800', help: 'Rule-based estimate from text and shapes detected in the image (no AI). Sizes and colours are approximate; confirm in your design file.' },
  'needs-manual-review': { label: 'Reviewer finding', cls: 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800', help: 'Recorded by a reviewer during the manual guideline review.' },
};
export const VerificationBadge = ({ v }: { v: Verification }) => <span title={verifyMeta[v].help}><Badge className={verifyMeta[v].cls}>{verifyMeta[v].label}</Badge></span>;

export const classMeta: Record<Classification, { label: string; cls: string }> = {
  improvement: { label: 'Improvement', cls: 'bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800' },
  'potential-regression': { label: 'Potential regression', cls: 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800' },
  neutral: { label: 'Neutral change', cls: 'bg-blue-100 text-blue-800 ring-blue-300 dark:bg-blue-950 dark:text-blue-200 dark:ring-blue-800' },
  'requires-review': { label: 'Requires review', cls: 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800' },
  'needs-decision': { label: 'Needs decision', cls: 'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950 dark:text-violet-200 dark:ring-violet-800' },
  missed: { label: 'Missed', cls: 'bg-pink-100 text-pink-800 ring-pink-300 dark:bg-pink-950 dark:text-pink-200 dark:ring-pink-800' },
};

export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal(); else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={cx('m-auto w-[calc(100%-2rem)] rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100', size === 'lg' ? 'max-w-3xl' : 'max-w-lg')}>
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <h2 id={id} className="font-semibold">{title}</h2>
            <button type="button" onClick={onClose} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close dialog"><X className="size-4" /></button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor: string }) {
  return <div><label htmlFor={htmlFor} className="label">{label}</label>{children}{hint && <p className="hint">{hint}</p>}</div>;
}

export function Spinner({ label }: { label: string }) {
  return <div role="status" className="muted flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" aria-hidden />{label}</div>;
}

export function Stat({ label, value, tone, sub, to }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode; to?: string }) {
  const body = (
    <>
      <div className="muted text-xs font-medium">{label}</div>
      <div className={cx('mt-1 text-2xl font-semibold tabular-nums', tone)}>{value}</div>
      {sub && <div className="muted mt-0.5 text-xs">{sub}</div>}
    </>
  );
  return to ? <Link to={to} className="card block p-4 hover:border-slate-300 dark:hover:border-slate-700">{body}</Link> : <div className="card p-4">{body}</div>;
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
      {items.map((i) => (
        <button key={i.id} role="tab" type="button" aria-selected={value === i.id} onClick={() => onChange(i.id)}
          className={cx('rounded px-3 py-1.5 text-sm font-medium', value === i.id ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function StepList({ steps, current, onStep }: { steps: string[]; current: number; onStep?: (i: number) => void }) {
  return (
    <ol className="mb-6 flex flex-wrap gap-2" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s}>
          <button type="button" disabled={!onStep || i > current} onClick={() => onStep?.(i)} aria-current={i === current ? 'step' : undefined}
            className={cx('flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium',
              i === current ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : i < current ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200' : 'border-slate-200 text-slate-500 dark:border-slate-800')}>
            <span className="tabular-nums">{i + 1}</span>{s}
          </button>
        </li>
      ))}
    </ol>
  );
}

export function ProgressSteps({ steps }: { steps: { key: string; label: string; state: string; detail?: string }[] }) {
  return (
    <ol className="space-y-3" aria-live="polite">
      {steps.map((s) => (
        <li key={s.key} className="flex gap-3">
          <span className="mt-0.5" aria-hidden>
            {s.state === 'running' ? <Loader2 className="size-5 animate-spin text-blue-600" /> : s.state === 'done' ? <CheckCircle2 className="size-5 text-green-600" /> : s.state === 'failed' ? <XCircle className="size-5 text-red-600" /> : s.state === 'skipped' ? <Info className="size-5 text-slate-400" /> : <span className="block size-5 rounded-full border-2 border-slate-300 dark:border-slate-600" />}
          </span>
          <div>
            <div className="text-sm font-medium">{s.label} <span className="sr-only">— {s.state}</span></div>
            {s.detail && <div className="muted text-xs">{s.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
