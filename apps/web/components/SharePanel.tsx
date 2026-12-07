'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ApiError, api, type ShareRow } from '@/lib/api';
import { PREVIEW_ORIGIN } from '@/lib/env';
import { Button, Notice, relTime } from './ui';

const EXPIRY = [
  { label: '1 hour', s: 3600 },
  { label: '1 day', s: 86400 },
  { label: '7 days', s: 7 * 86400 },
  { label: '30 days', s: 30 * 86400 },
  { label: 'Never', s: null },
] as const;

export function SharePanel({ projectId, onClose }: { projectId: string; onClose(): void }) {
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [expiry, setExpiry] = useState<number | null>(86400);
  const [password, setPassword] = useState('');
  const [created, setCreated] = useState<{ url: string; hasPassword: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  const refresh = useCallback(() => api.shares(projectId).then(setShares), [projectId]);
  useEffect(() => { void refresh(); }, [refresh]);

  // Escape closes; focus moves into the dialog and returns to the opener.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); opener?.focus(); };
  }, [onClose]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await api.createShare(projectId, { expiresInSeconds: expiry, password: password || null });
      setCreated({ url: `${PREVIEW_ORIGIN}/s/${r.token}`, hasPassword: !!password });
      setPassword('');
      setCopied(false);
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the link.');
    }
  }

  return (
    <div className="fixed inset-0 z-20 flex justify-end bg-ink/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="share-title" className="flex h-full w-full max-w-[28rem] flex-col gap-6 overflow-auto border-l bg-paper p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="share-title" className="font-serif text-h2 text-ink">Share a link</h2>
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>

        <p className="text-ui text-ink-2">
          Anyone with the link can open the running app on their phone, with no sign-in. They can run it and read its compiled code. They cannot see your source files or edit anything.
        </p>

        <form onSubmit={create} className="flex flex-col gap-3 border p-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="expiry" className="text-ui font-medium">Link expires</label>
            <select id="expiry" value={expiry ?? 'never'} onChange={(e) => setExpiry(e.target.value === 'never' ? null : Number(e.target.value))} className="h-8 rounded-input border border-ink bg-paper px-2 text-ui">
              {EXPIRY.map((o) => <option key={o.label} value={o.s ?? 'never'}>{o.label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pw" className="text-ui font-medium">Password <span className="font-normal text-ink-3">(optional)</span></label>
            <input id="pw" type="password" autoComplete="new-password" minLength={4} value={password} onChange={(e) => setPassword(e.target.value)} className="h-8 rounded-input border border-ink bg-transparent px-2 text-ui" />
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <Button variant="primary" type="submit">Create link</Button>
        </form>

        {created && (
          <div className="flex flex-col gap-3 border border-ink p-4" role="status">
            <p className="text-ui font-medium text-ink">Link created. Copy it now: it cannot be shown again.</p>
            <div className="flex gap-2">
              <input readOnly aria-label="Share link" value={created.url} onFocus={(e) => e.currentTarget.select()} className="h-8 min-w-0 flex-1 rounded-input border border-ink bg-transparent px-2 font-mono text-meta" />
              <Button onClick={async () => { await navigator.clipboard?.writeText(created.url); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</Button>
            </div>
            {created.hasPassword && <p className="text-meta text-ink-3">Viewers will be asked for the password. Share it separately.</p>}
            {/* QR codes are always dark on light, whatever the theme, so phone cameras can read them. */}
            <div className="self-start bg-white p-3" aria-label="QR code for the link" role="img">
              <QRCodeSVG value={created.url} size={160} level="M" fgColor="#000000" bgColor="#ffffff" />
            </div>
          </div>
        )}

        <section aria-labelledby="links-title" className="flex flex-col gap-2">
          <h3 id="links-title" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Your links</h3>
          {shares.length === 0 ? (
            <p className="text-ui text-ink-3">No links yet.</p>
          ) : (
            <ul className="flex flex-col">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 border-b py-2 text-ui">
                  <span>
                    <span className={`font-medium ${s.status === 'active' ? 'text-ok' : 'text-ink-3'}`}>{s.status === 'active' ? 'Active' : s.status === 'revoked' ? 'Turned off' : 'Expired'}</span>
                    <span className="block text-meta text-ink-3">
                      Created {relTime(s.createdAt)} · {s.expiresAt ? `${s.status === 'expired' ? 'expired' : 'expires'} ${relTime(s.expiresAt)}` : 'never expires'} · {s.viewCount} view{s.viewCount === 1 ? '' : 's'}{s.hasPassword ? ' · password' : ''}
                    </span>
                  </span>
                  {s.status === 'active' && <Button onClick={async () => { await api.revokeShare(projectId, s.id); void refresh(); }}>Turn off</Button>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
