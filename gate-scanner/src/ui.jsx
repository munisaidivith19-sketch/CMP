// Small UI pieces for the gate console (class names from src/styles.css).
import { Loader2 } from 'lucide-react';

export const cn = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', loading, icon: Icon, children, className, ...props }) {
  return (
    <button className={cn('btn', `btn-${variant}`, className)} disabled={loading || props.disabled} {...props}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function Card({ className, children, ...props }) {
  return (
    <section className={cn('card', className)} {...props}>
      {children}
    </section>
  );
}

const TONES = {
  success: 'bg-emerald-500/12 text-emerald-800 ring-1 ring-inset ring-emerald-600/20 dark:text-emerald-300 dark:ring-emerald-400/25',
  error: 'bg-rose-500/12 text-rose-800 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300 dark:ring-rose-400/25',
  warning: 'bg-amber-500/15 text-amber-900 ring-1 ring-inset ring-amber-600/25 dark:text-amber-300 dark:ring-amber-400/25',
  pending: 'bg-sky-500/12 text-sky-800 ring-1 ring-inset ring-sky-600/20 dark:text-sky-300 dark:ring-sky-400/25',
  neutral: 'bg-slate-500/10 text-ink-soft ring-1 ring-inset ring-slate-500/15',
  primary: 'bg-primary-500/12 text-primary-800 ring-1 ring-inset ring-primary-600/20 dark:text-primary-200 dark:ring-primary-400/25',
};
export const toneClass = (tone) => TONES[tone] || TONES.neutral;

/** Full-strength fills for the scan result — white text, readable from across the gate (≥4.5:1). */
const SOLID = {
  success: 'bg-emerald-700 text-white',
  error: 'bg-rose-700 text-white',
  warning: 'bg-amber-500 text-slate-950',
  pending: 'bg-sky-700 text-white',
  neutral: 'bg-slate-700 text-white',
};
export const solidClass = (tone) => SOLID[tone] || SOLID.neutral;

export function Badge({ tone = 'neutral', icon: Icon, children, className }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold', toneClass(tone), className)}>
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {children}
    </span>
  );
}

/** A status pill with a coloured dot (server / scanner state). */
export function StatusDot({ tone = 'neutral', label, detail }) {
  const dot = { success: 'bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129/0.2)]', error: 'bg-rose-500 shadow-[0_0_0_3px_rgb(244_63_94/0.2)]', warning: 'bg-amber-500 shadow-[0_0_0_3px_rgb(245_158_11/0.2)]', pending: 'bg-sky-500 animate-pulse', neutral: 'bg-slate-400' }[tone];
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-sm" title={detail || label}>
      <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', dot)} aria-hidden />
      <span className="truncate font-semibold">{label}</span>
    </span>
  );
}

export function Stat({ icon: Icon, label, value, hint, tone = 'primary', onClick }) {
  const press = onClick
    ? {
        role: 'button',
        tabIndex: 0,
        onClick,
        onKeyDown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        },
        'aria-label': `${label}: ${value ?? 'no data'}. Show details`,
      }
    : {};
  return (
    <Card className={cn('flex flex-col gap-3', onClick && 'cursor-pointer transition-colors duration-150 hover:border-primary-400/60 hover:bg-raised')} {...press}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-[0.08em] muted">{label}</p>
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', toneClass(tone))}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
      </div>
      <p className="text-4xl font-extrabold tabular-nums leading-none tracking-tight">{value ?? '—'}</p>
      {hint && <p className="text-xs muted">{hint}</p>}
    </Card>
  );
}

export function Spinner({ className }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-primary-500', className)} aria-label="Loading" />;
}

export function Initials({ name, className }) {
  const text = String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  return <span className={cn('flex shrink-0 items-center justify-center rounded-2xl bg-primary-600 font-extrabold text-white dark:bg-primary-500', className)}>{text}</span>;
}

export const YEAR_LABELS = { 1: 'I Year', 2: 'II Year', 3: 'III Year', 4: 'IV Year' };
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const studentLine = (s) => [s?.rollNo, s?.department, YEAR_LABELS[s?.year] || (s?.year ? `Year ${s.year}` : null), s?.section ? `Sec ${s.section}` : null].filter(Boolean).join(' · ');
