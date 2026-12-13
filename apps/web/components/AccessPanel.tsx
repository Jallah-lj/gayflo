'use client';
import { useEffect, useRef, useState } from 'react';
import { api, type ShareRow, type TokenRow } from '@/lib/api';
import { Button, Notice, relTime } from './ui';

export function AccessPanel({ projectId, onClose, onManageSharing }: { projectId: string; onClose(): void; onManageSharing(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [email, setEmail] = useState('');
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [shares, setShares] = useState<ShareRow[] | null>(null);
  const [error, setError] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);

  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    const panel = dialog.current!;
    panel.showModal();
    void Promise.all([api.me(), api.tokens(), api.shares(projectId)])
      .then(([me, allTokens, projectShares]) => {
        if (!me) throw new Error('signed out');
        setEmail(me.email);
        setTokens(allTokens.filter((token) => token.projects.some((project) => project.id === projectId) || token.allProjects));
        setShares(projectShares);
      })
      .catch(() => setError(true));
    return () => { panel.close(); opener.current?.focus(); };
  }, [projectId]);

  async function revoke(id: string) {
    if (!window.confirm('Revoke this connected-tool key?')) return;
    setRevoking(id);
    try {
      await api.revokeToken(id);
      setTokens((current) => current?.filter((token) => token.id !== id) ?? null);
    } catch { setError(true); }
    finally { setRevoking(null); }
  }

  const activeShares = shares?.filter((share) => share.status === 'active') ?? [];
  return (
    <dialog ref={dialog} aria-labelledby="access-title" onCancel={onClose}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-[28rem] overflow-auto border-l bg-paper text-ink backdrop:bg-ink/40">
      <div className="flex flex-col gap-4 p-4 sm:gap-6 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="access-title" className="font-serif text-h2 text-ink">Access and permissions</h2>
            <p className="mt-1 text-ui text-ink-2">Who can reach this project and what each route allows.</p>
          </div>
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>
        {error && <Notice tone="error">Could not load the latest access list. Try again.</Notice>}
        {!tokens || !shares ? (
          !error && <p role="status" className="text-ui text-ink-3">Loading access…</p>
        ) : (
          <>
            <section aria-labelledby="owner-heading" className="border p-3">
              <h3 id="owner-heading" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Owner</h3>
              <p className="mt-2 font-mono text-ui text-ink">{email}</p>
              <p className="mt-1 text-meta text-ink-3">Full control of this local project.</p>
            </section>

            <section aria-labelledby="tools-heading">
              <div className="flex items-center justify-between gap-3">
                <h3 id="tools-heading" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Connected tools</h3>
                <span className="text-meta text-ink-3">{tokens.length} key{tokens.length === 1 ? '' : 's'}</span>
              </div>
              {tokens.length === 0 ? <p className="mt-2 text-ui text-ink-3">No connected-tool keys cover this project.</p> : (
                <ul className="mt-2 flex flex-col divide-y border-y">
                  {tokens.map((token) => <li key={token.id} className="flex items-start justify-between gap-3 py-3 text-ui">
                    <span className="min-w-0"><span className="block font-medium text-ink">{token.name}</span><span className="mt-1 block break-words text-meta text-ink-3">{token.scopes.join(' · ')} · {token.status}</span></span>
                    {token.status === 'active' && <Button disabled={revoking === token.id} onClick={() => void revoke(token.id)}>{revoking === token.id ? 'Revoking…' : 'Revoke'}</Button>}
                  </li>)}
                </ul>
              )}
            </section>

            <section aria-labelledby="shares-heading">
              <div className="flex items-center justify-between gap-3">
                <h3 id="shares-heading" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Share links</h3>
                <span className="text-meta text-ink-3">{activeShares.length} active</span>
              </div>
              {activeShares.length === 0 ? <p className="mt-2 text-ui text-ink-3">No active viewer links.</p> : <ul className="mt-2 flex flex-col divide-y border-y">{activeShares.map((share) => <li key={share.id} className="py-2 text-ui"><span className="font-medium text-ok">Active</span><span className="block text-meta text-ink-3">Created {relTime(share.createdAt)} · {share.hasPassword ? 'password protected' : 'no password'}</span></li>)}</ul>}
              <Button className="mt-3" onClick={onManageSharing}>Manage share links</Button>
            </section>

            <p className="border-t pt-3 text-meta text-ink-3">Human teams and collaborator roles are not enabled in this local preview. Connected tools use scoped keys, and viewers use share links.</p>
          </>
        )}
      </div>
    </dialog>
  );
}
