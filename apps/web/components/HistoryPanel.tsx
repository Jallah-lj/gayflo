'use client';
import { useEffect, useRef, useState } from 'react';
import { api, type RevisionRow } from '@/lib/api';
import { Button, Notice, relTime } from './ui';

export function HistoryPanel({ projectId, onClose, onRestored }: { projectId: string; onClose(): void; onRestored(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [rows, setRows] = useState<RevisionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const restoreInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    const panel = dialog.current!;
    panel.showModal();
    void api.revisions(projectId).then(setRows).catch(() => setError(true)).finally(() => setLoading(false));
    return () => { panel.close(); opener.current?.focus(); };
  }, [projectId]);

  async function restore(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setRestoreError(null);
    try {
      const raw = JSON.parse(await file.text()) as { format?: unknown; version?: unknown; files?: unknown };
      if (raw.format !== 'gayflo-project' || raw.version !== 1 || !Array.isArray(raw.files)) throw new Error('Choose a Gayflo project archive created by Export.');
      const files = raw.files.filter((item): item is { path: string; content: string } => !!item && typeof item === 'object' && typeof (item as { path?: unknown }).path === 'string' && typeof (item as { content?: unknown }).content === 'string');
      if (files.length !== raw.files.length || files.length === 0) throw new Error('The archive contains an invalid file entry.');
      if (!window.confirm('Restore this backup? Current project files will be replaced.')) return;
      setRestoring(true);
      await api.restoreProject(projectId, files);
      onRestored();
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Could not restore this backup.');
      setRestoring(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="history-title" onCancel={onClose}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-[28rem] overflow-auto border-l bg-paper text-ink backdrop:bg-ink/40">
      <div className="flex flex-col gap-4 p-4 sm:gap-6 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="history-title" className="font-serif text-h2 text-ink">Version history</h2>
            <p className="mt-1 text-ui text-ink-2">Accepted file changes for this project.</p>
          </div>
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>
        {error ? <Notice tone="error">Could not load version history. Try again.</Notice> : loading ? (
          <p role="status" className="text-ui text-ink-3">Loading history…</p>
        ) : rows.length === 0 ? (
          <p role="status" className="text-ui text-ink-3">No revisions yet.</p>
        ) : (
          <ol aria-label="Project revisions" className="flex flex-col">
            {rows.map((row) => (
              <li key={row.id} className="border-b py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-ui font-medium text-ink">Revision {row.n}</span>
                  <time className="text-meta text-ink-3" dateTime={row.createdAt}>{relTime(row.createdAt)}</time>
                </div>
                <p className="mt-1 text-ui text-ink-2">{row.summary ?? 'Project updated'}</p>
                <p className="mt-1 text-meta text-ink-3">{row.authorKind === 'token' ? 'Connected tool' : row.authorKind === 'system' ? 'Gayflo' : 'You'}</p>
              </li>
            ))}
          </ol>
        )}
        <div className="border-t pt-3">
          <input ref={restoreInput} type="file" accept="application/json,.json" className="sr-only" aria-label="Choose project backup" onChange={(e) => void restore(e)} />
          <p className="text-meta text-ink-3">Restore replaces the current files with a local Export backup and creates a new revision.</p>
          {restoreError && <p role="alert" className="mt-2 text-ui text-signal">{restoreError}</p>}
          <Button className="mt-3" disabled={restoring} onClick={() => restoreInput.current?.click()}>{restoring ? 'Restoring…' : 'Restore from backup'}</Button>
        </div>
      </div>
    </dialog>
  );
}
