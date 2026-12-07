'use client';
import { useState } from 'react';
import { ProofMark, Button } from './ui';

interface Props {
  files: { path: string; size: number }[];
  active: string | null;
  saved: ReadonlySet<string>;
  dirty: ReadonlySet<string>;
  onOpen(path: string): void;
  onCreate(path: string): Promise<string | null>;
  onRename(from: string, to: string): Promise<string | null>;
  onDelete(path: string): Promise<void>;
}

export function FileTree({ files, active, saved, dirty, onOpen, onCreate, onRename, onDelete }: Props) {
  const [mode, setMode] = useState<null | 'new' | 'rename' | 'delete'>(null);
  const [value, setValue] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const msg = mode === 'new' ? await onCreate(value.trim()) : active ? await onRename(active, value.trim()) : null;
    if (msg) return setErr(msg);
    setMode(null);
    setErr(null);
  }

  return (
    <nav aria-label="Project files" className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <h2 className="text-meta font-semibold uppercase tracking-wide text-ink-3">Files</h2>
        <Button variant="quiet" className="h-6! px-1!" onClick={() => { setMode('new'); setValue(''); setErr(null); }}>
          New file
        </Button>
      </div>

      <ul className="min-h-0 flex-1 overflow-auto py-1">
        {sorted.map((f) => {
          const depth = f.path.split('/').length - 1;
          const name = f.path.split('/').pop()!;
          const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : '';
          return (
            <li key={f.path}>
              <button
                type="button"
                aria-current={f.path === active ? 'true' : undefined}
                title={f.path}
                onClick={() => onOpen(f.path)}
                className={`flex w-full cursor-pointer items-center gap-2 py-1 pr-3 text-left font-mono text-ui ${f.path === active ? 'bg-paper-2 font-medium text-ink' : 'text-ink-2'}`}
                style={{ paddingLeft: 12 + depth * 8 }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {dir && <span className="text-ink-3">{dir}</span>}
                  {name}
                </span>
                {dirty.has(f.path) ? (
                  <span className="text-meta text-ink-3" aria-label="unsaved changes">
                    ●
                  </span>
                ) : saved.has(f.path) ? (
                  <span className="text-signal" aria-label="saved">
                    <ProofMark />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="border-t px-3 py-2">
        {mode === 'new' || mode === 'rename' ? (
          <form onSubmit={submit} className="flex flex-col gap-2">
            <label htmlFor="file-path" className="text-meta font-medium text-ink-2">
              {mode === 'new' ? 'New file path' : `Rename ${active}`}
            </label>
            <input id="file-path" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="screens/Run.tsx" className="h-8 rounded-input border border-ink bg-transparent px-2 font-mono text-ui" aria-describedby={err ? 'file-path-err' : undefined} />
            {err && <p id="file-path-err" role="alert" className="text-meta font-medium text-signal">{err}</p>}
            <div className="flex gap-2">
              <Button variant="primary" type="submit" disabled={!value.trim()}>{mode === 'new' ? 'Create' : 'Rename'}</Button>
              <Button onClick={() => setMode(null)}>Cancel</Button>
            </div>
          </form>
        ) : mode === 'delete' && active ? (
          <div className="flex flex-col gap-2">
            <p className="text-ui text-ink">Delete <span className="font-mono">{active}</span>?</p>
            <div className="flex gap-2">
              <Button variant="primary" onClick={async () => { await onDelete(active); setMode(null); }}>Delete</Button>
              <Button onClick={() => setMode(null)}>Keep</Button>
            </div>
          </div>
        ) : (
          active && (
            <div className="flex gap-1">
              <Button variant="quiet" className="px-1!" onClick={() => { setMode('rename'); setValue(active); setErr(null); }}>Rename</Button>
              <Button variant="quiet" className="px-1!" onClick={() => setMode('delete')}>Delete</Button>
            </div>
          )
        )}
      </div>
    </nav>
  );
}
