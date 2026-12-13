'use client';
import { useRef, useState } from 'react';
import { ProofMark, Button } from './ui';

interface Props {
  files: { path: string; size: number }[];
  active: string | null;
  saved: ReadonlySet<string>;
  dirty: ReadonlySet<string>;
  onOpen(path: string): void;
  onCreate(path: string): Promise<string | null>;
  onUpload(path: string, content: string): Promise<string | null>;
  onRename(from: string, to: string): Promise<string | null>;
  onDelete(path: string): Promise<void>;
}

export function FileTree({ files, active, saved, dirty, onOpen, onCreate, onUpload, onRename, onDelete }: Props) {
  const [mode, setMode] = useState<null | 'new' | 'rename' | 'delete'>(null);
  const [value, setValue] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'new' && files.some((file) => file.path === value.trim())) {
      setErr('That file already exists. Open it from Files or choose a different name.');
      return;
    }
    const msg = mode === 'new' ? await onCreate(value.trim()) : active ? await onRename(active, value.trim()) : null;
    if (msg) return setErr(msg);
    setMode(null);
    setErr(null);
  }

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const path = file.name;
    if (files.some((item) => item.path === path)) return setErr('That asset already exists. Choose a different file name.');
    setErr(null);
    try {
      const content = file.name.toLowerCase().endsWith('.svg') ? await file.text() : await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read the asset.'));
        reader.readAsDataURL(file);
      });
      const message = await onUpload(path, content);
      if (message) setErr(message);
    } catch { setErr('Could not upload the asset. Try again.'); }
  }

  return (
    <nav aria-label="Project files" className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-y-auto [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between border-b px-3 py-1 lg:py-2">
        <h2 className="text-meta font-semibold uppercase tracking-wide text-ink-3">Files</h2>
        <span className="flex items-center gap-1">
          <input ref={uploadInput} type="file" accept=".svg,.png,.jpg,.jpeg,image/svg+xml,image/png,image/jpeg" className="sr-only" aria-label="Upload asset" onChange={(e) => void upload(e)} />
          <Button variant="quiet" className="px-1!" aria-label="Upload asset" onClick={() => { setErr(null); uploadInput.current?.click(); }}>Upload</Button>
          <Button variant="quiet" className="px-1!" onClick={() => { setMode('new'); setValue(''); setErr(null); }}>New file</Button>
        </span>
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
                onClick={() => { setMode(null); setErr(null); onOpen(f.path); }}
                className={`flex min-h-[44px] w-full cursor-pointer lg:min-h-8 items-center gap-2 py-1 pr-3 text-left font-mono text-ui ${f.path === active ? 'bg-paper-2 font-medium text-ink' : 'text-ink-2'}`}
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
        {mode === null && err && <p role="alert" className="mb-2 text-meta font-medium text-signal">{err}</p>}
        {mode === 'new' || mode === 'rename' ? (
          <form onSubmit={submit} className="flex flex-col gap-2">
            <label htmlFor="file-path" className="text-meta font-medium text-ink-2">
              {mode === 'new' ? 'New file path' : `Rename ${active}`}
            </label>
            <input id="file-path" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="screens/Run.tsx" className="h-8 w-full min-w-0 rounded-input border border-ink bg-transparent px-2 font-mono text-ui" aria-describedby={err ? 'file-path-err' : undefined} />
            {err && <p id="file-path-err" role="alert" className="text-meta font-medium text-signal">{err}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" type="submit" disabled={!value.trim()}>{mode === 'new' ? 'Create' : 'Rename'}</Button>
              <Button onClick={() => setMode(null)}>Cancel</Button>
            </div>
          </form>
        ) : mode === 'delete' && active ? (
          <div className="flex flex-col gap-2">
            {err && <p role="alert" className="text-ui text-signal">{err}</p>}
            <p className="text-ui text-ink">Delete <span className="font-mono">{active}</span>?</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={async () => { try { await onDelete(active); setMode(null); } catch { setErr('Could not delete the file. Try again.'); } }}>Delete</Button>
              <Button onClick={() => setMode(null)}>Keep</Button>
            </div>
          </div>
        ) : (
          active && (
            <div className="flex gap-1">
              <Button variant="quiet" className="px-1!" onClick={() => { setMode('rename'); setValue(active); setErr(null); }}>Rename</Button>
              <Button variant="quiet" className="px-1!" onClick={() => { setErr(null); setMode('delete'); }}>Delete</Button>
            </div>
          )
        )}
      </div>
    </nav>
  );
}
