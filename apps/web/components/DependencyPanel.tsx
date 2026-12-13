'use client';
import { useEffect, useRef, useState } from 'react';
import { api, type DependencyReport } from '@/lib/api';
import { Button, Notice } from './ui';

export function DependencyPanel({ projectId, onClose }: { projectId: string; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [report, setReport] = useState<DependencyReport | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    const panel = dialog.current!;
    panel.showModal();
    void api.dependencies(projectId).then(setReport).catch(() => setError(true));
    return () => { panel.close(); opener.current?.focus(); };
  }, [projectId]);

  const unsupported = report?.dependencies.filter((d) => !d.supported) ?? [];
  return (
    <dialog ref={dialog} aria-labelledby="dependency-title" onCancel={onClose}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-[28rem] overflow-auto border-l bg-paper text-ink backdrop:bg-ink/40">
      <div className="flex flex-col gap-4 p-4 sm:gap-6 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="dependency-title" className="font-serif text-h2 text-ink">Dependencies and assets</h2>
            <p className="mt-1 text-ui text-ink-2">A read-only audit of what the local web preview can load.</p>
          </div>
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>
        {error ? <Notice tone="error">Could not inspect this project. Try again.</Notice> : !report ? (
          <p role="status" className="text-ui text-ink-3">Scanning project files…</p>
        ) : (
          <>
            {unsupported.length > 0 ? (
              <section aria-labelledby="unsupported-heading" className="border border-signal p-3">
                <h3 id="unsupported-heading" className="font-semibold text-signal">Unsupported imports</h3>
                <ul className="mt-2 flex flex-col gap-2 text-ui">
                  {unsupported.map((d) => <li key={d.name}><code className="font-mono text-ink">{d.name}</code><span className="block text-meta text-ink-3">Used in {d.files.join(', ')}</span></li>)}
                </ul>
                <p className="mt-3 text-meta text-ink-2">The build will stop until these imports are removed or the preview gains support.</p>
              </section>
            ) : <Notice>All detected imports are supported by the local preview.</Notice>}

            <section aria-labelledby="dependencies-heading">
              <h3 id="dependencies-heading" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Detected imports</h3>
              {report.dependencies.length === 0 ? <p className="mt-2 text-ui text-ink-3">No package imports detected.</p> : (
                <ul className="mt-2 flex flex-col divide-y border-y">
                  {report.dependencies.map((d) => <li key={d.name} className="flex items-center justify-between gap-3 py-2 text-ui"><code className="font-mono text-ink">{d.name}</code><span className={d.supported ? 'text-ok' : 'text-signal'}>{d.supported ? 'Supported' : 'Blocked'}</span></li>)}
                </ul>
              )}
            </section>

            <section aria-labelledby="assets-heading">
              <h3 id="assets-heading" className="text-meta font-semibold uppercase tracking-wide text-ink-3">Project assets</h3>
              {report.assets.length === 0 ? <p className="mt-2 text-ui text-ink-3">No text or image assets detected.</p> : <ul className="mt-2 flex flex-col divide-y border-y">{report.assets.map((a) => <li key={a.path} className="flex items-center justify-between gap-3 py-2 font-mono text-ui text-ink"><span>{a.path}</span><span className="text-meta text-ink-3">{a.kind}</span></li>)}</ul>}
              <p className="mt-2 text-meta text-ink-3">PNG, JPEG and SVG uploads are supported. Fonts and native asset packages are not supported in this local preview yet.</p>
            </section>
          </>
        )}
      </div>
    </dialog>
  );
}
