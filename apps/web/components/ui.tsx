'use client';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

/** The proof mark: a small tick that draws in beside whatever just changed (design brief §1, §6). */
export function ProofMark({ className = '' }: { className?: string }) {
  return (
    <svg className={`proof inline-block ${className}`} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 6.5l2.6 2.6L10 3.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet'; size?: 'md' | 'lg' };

export function Button({ variant = 'secondary', size = 'md', className = '', ...p }: BtnProps) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-input font-semibold text-ui disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const sizes = size === 'lg' ? 'h-12 px-4' : 'h-8 px-3';
  const look =
    variant === 'primary'
      ? 'bg-signal text-paper border border-signal'
      : variant === 'secondary'
        ? 'bg-transparent text-ink border border-ink'
        : 'bg-transparent text-ink-2 border border-transparent underline underline-offset-4';
  return <button type="button" className={`${base} ${sizes} ${look} ${className}`} {...p} />;
}

export function Field({ label, hint, error, id, ...p }: { label: string; hint?: string; error?: string | null; id: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-ui font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined}
        className="h-12 rounded-input border border-ink bg-transparent px-3 text-body text-ink placeholder:text-ink-3"
        {...p}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-ink-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} role="alert" className="text-ui text-signal font-medium">
          {error}
        </p>
      )}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`border px-3 py-2 text-ui ${tone === 'error' ? 'border-signal text-signal' : 'border-rule text-ink-2'}`}>
      {children}
    </div>
  );
}

export function Wordmark() {
  return <span className="font-serif text-lead italic text-ink">gayflo</span>;
}

export function relTime(iso: string | Date): string {
  const t = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime();
  const s = Math.round((t - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(s);
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86400), 'day');
}
