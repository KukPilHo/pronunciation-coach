import type { ButtonHTMLAttributes, ReactNode } from 'react';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm disabled:bg-indigo-300',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 disabled:text-slate-300',
  danger: 'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 disabled:text-rose-300',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2.5 text-sm',
        VARIANT[variant],
        className,
      )}
    />
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('bg-white rounded-2xl border border-slate-200 shadow-xs', className)}>{children}</div>;
}

export function Badge({ tone = 'slate', children }: { tone?: 'slate' | 'indigo' | 'emerald' | 'amber' | 'rose'; children: ReactNode }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    rose: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap', tones[tone])}>
      {children}
    </span>
  );
}

export const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-600 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

/** One scoring scale for every student: green 80+, amber 60–79, red below 60. */
export function scoreTone(score: number | null | undefined) {
  if (score === null || score === undefined) return { text: 'text-slate-400', bg: 'bg-slate-100', border: 'border-slate-200', fill: 'bg-slate-300', stroke: '#cbd5e1' };
  if (score >= 80) return { text: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', fill: 'bg-emerald-500', stroke: '#10b981' };
  if (score >= 60) return { text: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', fill: 'bg-amber-500', stroke: '#f59e0b' };
  return { text: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200', fill: 'bg-rose-500', stroke: '#f43f5e' };
}

export function ScoreRing({ score, size = 96, label }: { score: number | null; size?: number; label?: string }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(score);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={7} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone.stroke}
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - (score ?? 0) / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cx('font-extrabold leading-none', tone.text)} style={{ fontSize: size * 0.3 }}>
          {score ?? '–'}
        </span>
        {label && <span className="text-[10px] font-semibold text-slate-500 mt-0.5">{label}</span>}
      </div>
    </div>
  );
}

export function ScoreBar({ label, value, note }: { label: string; value: number | null; note?: string }) {
  const tone = scoreTone(value);
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs mb-1">
        <span className="font-semibold text-slate-600">
          {label}
          {note && <span className="ml-1 font-medium text-slate-400">{note}</span>}
        </span>
        <span className={cx('font-bold', tone.text)}>{value ?? '–'}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
        <div className={cx('h-full rounded-full', tone.fill)} style={{ width: `${value ?? 0}%` }} />
      </div>
    </div>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cx('h-2 rounded-full bg-slate-100 overflow-hidden', className)}>
      <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }} />
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6 rounded-2xl border border-dashed border-slate-300 bg-white">
      <p className="font-bold text-slate-700">{title}</p>
      {body && <p className="text-sm text-slate-500 mt-1">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
