'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ApiError, api, type ShareRow } from '@/lib/api';
import { PREVIEW_ORIGIN } from '@/lib/env';
import { Button, Notice, Select, relTime } from './ui';

// A phone resolves loopback to itself. Never encode a local-only address as a phone link.
const previewHost = new URL(PREVIEW_ORIGIN).hostname.replace(/\.$/, '');
const localOnly = previewHost === 'localhost' || previewHost.endsWith('.localhost')
  || /^127\.\d+\.\d+\.\d+$/.test(previewHost) || ['0.0.0.0', '[::]', '[::1]'].includes(previewHost);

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
  const [created, setCreated] = useState<{ id: string; url: string; hasPassword: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setShares(await api.shares(projectId));
      setListError(false);
    } catch { setListError(true); }
  }, [projectId]);
  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    if (created) result.current?.scrollIntoView({ block: 'nearest' });
  }, [created]);

  // Native modal focus containment also covers controls inside the preview iframe.
  useEffect(() => {
    const panel = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    panel.showModal();
    return () => { panel.close(); opener?.focus(); };
  }, []);

  function cycleFocus(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return;
    const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input:enabled, select:enabled, a[href]');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first || !last) return;
    if (event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  async function revoke(id: string) {
    setRevokeError(null);
    try {
      await api.revokeShare(projectId, id);
      if (created?.id === id) setCreated(null);
      await refresh();
    } catch { setRevokeError('Could not turn off the link. Try again.'); }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api.createShare(projectId, { expiresInSeconds: expiry, password: password || null });
      setCreated({ id: r.id, url: new URL(`/s/${r.token}`, PREVIEW_ORIGIN).href, hasPassword: !!password });
      setPassword('');
      setCopied(false);
      setCopyFailed(false);
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the link.');
    } finally { setBusy(false); }
  }

  return (
    <dialog ref={dialog} aria-labelledby="share-title" onCancel={onClose} onKeyDown={cycleFocus}
      onMouseDown={(e) => { if (e.target === e.currentTarget && e.clientX < e.currentTarget.getBoundingClientRect().left) onClose(); }}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-[28rem] overflow-auto border-l bg-paper text-ink backdrop:bg-ink/40">
      <div className="flex flex-col gap-4 p-4 sm:gap-6 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="share-title" className="font-serif text-h2 text-ink">Share a link</h2>
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>

        {localOnly && (
          <section aria-label="Phone setup" className="flex flex-col gap-2 rounded-input border bg-paper-2 p-3 text-ui text-ink-2">
            <h3 className="font-semibold text-ink">This computer only</h3>
            <p>For a phone QR code, connect both devices to the same trusted Wi-Fi. Stop Gayflo with Ctrl+C and restart it from the project folder.</p>
            <code className="select-all font-mono text-ink">npm run dev:lan</code>
            <p>Refresh this page, then create a new link. See the <a className="underline underline-offset-4" href="/docs/iphone" target="_blank" rel="noreferrer">iPhone</a> or <a className="underline underline-offset-4" href="/docs/android" target="_blank" rel="noreferrer">Android</a> guide.</p>
          </section>
        )}
        {!localOnly && (
          <section aria-label="Phone test checklist" className="flex flex-col gap-2 rounded-input border bg-paper-2 p-3 text-ui text-ink-2">
            <h3 className="font-semibold text-ink">Phone test checklist</h3>
            <ul className="list-disc space-y-1 pl-4">
              <li>The link must start with <code className="font-mono text-ink">http://</code> and your computer’s Wi-Fi address, not <code className="font-mono text-ink">localhost</code> or <code className="font-mono text-ink">127.0.0.1</code>.</li>
              <li>Keep the phone and computer on the same trusted Wi-Fi.</li>
              <li>After creating a link, use <strong className="text-ink">Copy</strong> below if scanning does nothing, then paste it into Safari or Chrome.</li>
              <li>On Windows, allow Node.js through the firewall for Private networks.</li>
            </ul>
            <p>See the <a className="underline underline-offset-4" href="/docs/troubleshooting#the-phone-cannot-open-the-link" target="_blank" rel="noreferrer">phone connection troubleshooting</a> guide.</p>
          </section>
        )}
        <p className="text-ui text-ink-2">
          Viewers can run the app and read its compiled code without signing in. They cannot see your source files or edit anything.
        </p>

        <form onSubmit={create} className="flex flex-col gap-3 border p-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="expiry" className="text-ui font-medium">Link expires</label>
            <Select id="expiry" value={expiry ?? 'never'} onChange={(e) => setExpiry(e.target.value === 'never' ? null : Number(e.target.value))} className="h-8 px-2 text-ui">
              {EXPIRY.map((o) => <option key={o.label} value={o.s ?? 'never'}>{o.label}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pw" className="text-ui font-medium">Password <span className="font-normal text-ink-3">(optional)</span></label>
            <input id="pw" type="password" autoComplete="new-password" minLength={4} value={password} onChange={(e) => setPassword(e.target.value)} className="h-8 w-full min-w-0 rounded-input border border-ink bg-transparent px-2 text-ui" />
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create link'}</Button>
        </form>

        {created && (
          <div key={created.id} ref={result} className="flex flex-col gap-3 border border-ink p-4" role="status">
            <p className="text-ui font-medium text-ink">{localOnly ? 'Local link created.' : 'Link created.'} Copy it now. It only appears once.</p>
            <div className="flex gap-2">
              <input readOnly autoFocus aria-label="Share link" value={created.url} onFocus={(e) => e.currentTarget.select()} className="h-8 min-w-0 flex-1 rounded-input border border-ink bg-transparent px-2 font-mono text-meta" />
              <Button onClick={async () => {
                try { await navigator.clipboard.writeText(created.url); setCopied(true); setCopyFailed(false); }
                catch { setCopyFailed(true); }
              }}>{copied ? 'Copied' : 'Copy'}</Button>
            </div>
            {copyFailed && <p role="alert" className="text-ui text-signal">Select the link above and copy it manually.</p>}
            {created.hasPassword && <p className="text-meta text-ink-3">Viewers will be asked for the password. Share it separately.</p>}
            {!localOnly && (
              <figure className="flex flex-col items-center gap-2 text-center">
                <QRCodeSVG value={created.url} size={224} marginSize={4} level="M" className="h-auto max-w-full"
                  fgColor="#000000" bgColor="#ffffff" title="QR code for the share link" />
                <figcaption className="text-ui text-ink-2">
                  Scan with your phone. In LAN mode, use the same Wi-Fi as this computer.{' '}
                  <a className="underline underline-offset-4" href="/docs/troubleshooting#the-phone-cannot-open-the-link" target="_blank" rel="noreferrer">Connection help</a>
                </figcaption>
              </figure>
            )}
          </div>
        )}

        <section aria-labelledby="links-title" className="flex flex-col gap-2">
          <h3 id="links-title" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Your links</h3>
          {revokeError && <Notice tone="error">{revokeError}</Notice>}
          {listError ? (
            <div><Notice tone="error">Could not load links.</Notice><Button className="mt-2" onClick={() => void refresh()}>Try again</Button></div>
          ) : shares.length === 0 ? (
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
                  {s.status === 'active' && <Button onClick={() => void revoke(s.id)}>Turn off</Button>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </dialog>
  );
}
