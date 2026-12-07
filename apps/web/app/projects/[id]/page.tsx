'use client';
import Link from 'next/link';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { EDITOR } from '@gayflo/core';
import { ApiError, api, type Diagnostic } from '@/lib/api';
import { useLive } from '@/lib/useLive';
import { CodeEditor } from '@/components/CodeEditor';
import { FileTree } from '@/components/FileTree';
import { SharePanel } from '@/components/SharePanel';
import { Splitter } from '@/components/Splitter';
import { LogPanel } from '@/components/LogPanel';
import { Stage } from '@/components/Stage';
import { deviceById, resolveEnvironment } from '@gayflo/devices';
import { useBridge } from '@/lib/useBridge';
import { useLogShare } from '@/lib/useLogShare';
import { useSim } from '@/lib/sim';
import { Button, ProofMark, Wordmark } from '@/components/ui';

const SAVE_DELAY_MS = EDITOR.saveDebounceMs;

export default function Workbench({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [name, setName] = useState('');
  const [files, setFiles] = useState<{ path: string; size: number }[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [initial, setInitial] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  const [treeW, setTreeW] = useState(208);
  const [stageW, setStageW] = useState(440);
  // A larger phone is easier to judge: start the preview pane at about 40% of the window (440 to 720 px). Set after mount so the server HTML matches.
  useEffect(() => { setStageW(Math.min(720, Math.max(440, Math.round(window.innerWidth * 0.4)))); }, []);

  const ownRev = useRef(0);
  const [external, setExternal] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const pending = useRef(new Map<string, string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const cache = useRef(new Map<string, string>());
  const { state, connection } = useLive(id);
  const [sim, setSim] = useSim();
  const resolved = useMemo(() => resolveEnvironment(deviceById(sim.deviceId)!, sim.orientation, sim.scheme), [sim]);
  const logShare = useLogShare(id);
  const bridge = useBridge(resolved.env, logShare.push);

  function exportLogs() {
    const data = bridge.exportData();
    const body = JSON.stringify({
      exportedAt: new Date().toISOString(), project: name,
      device: { id: resolved.device.id, name: resolved.device.name, orientation: sim.orientation, colorScheme: sim.scheme, width: resolved.width, height: resolved.height },
      note: 'dropped = events the app produced faster than the rate cap allows; evicted = oldest rows pushed out of a full buffer. Credential headers (authorization, cookie, set-cookie, x-api-key) are redacted. Request and response bodies are cut at 2 KB.',
      ...data,
    }, null, 2);
    const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name || 'app'}-logs.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // initial load
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [u, p, f] = await Promise.all([api.me(), api.project(id), api.files(id)]);
        if (!live) return;
        if (!u) return router.replace('/login');
        setName(p.project.name);
        ownRev.current = p.project.headRev;
        setFiles(f);
        const entry = f.find((x) => /^App\.(tsx|jsx|ts|js)$/.test(x.path))?.path ?? f[0]?.path ?? null;
        if (entry) {
          const c = (await api.readFile(id, entry)).content;
          cache.current.set(entry, c);
          setInitial(c);
        }
        setActive(entry);
        setLoaded(true);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 401)) router.replace(e.status === 401 ? '/login' : '/projects');
      }
    })();
    return () => { live = false; };
  }, [id, router]);

  const flush = useCallback(async (path: string) => {
    clearTimeout(timers.current.get(path));
    timers.current.delete(path);
    const content = pending.current.get(path);
    if (content === undefined) return;
    pending.current.delete(path);
    try {
      const w = await api.writeFile(id, path, content);
      ownRev.current = Math.max(ownRev.current, w.rev);
      setSaveError(null);
      setDirty((d) => { if (pending.current.has(path)) return d; const n = new Set(d); n.delete(path); return n; });
      setSaved((s) => new Set(s).add(path));
      setFiles((fs) => fs.map((f) => (f.path === path ? { ...f, size: new Blob([content]).size } : f)));
    } catch (e) {
      pending.current.set(path, content);
      setSaveError(e instanceof ApiError ? e.message : 'Offline. Changes are kept here and will be retried.');
      timers.current.set(path, setTimeout(() => void flush(path), 3000));
    }
  }, [id]);

  const onChange = useCallback((content: string) => {
    if (!active) return;
    cache.current.set(active, content);
    pending.current.set(active, content);
    setDirty((d) => (d.has(active) ? d : new Set(d).add(active)));
    setSaved((s) => { if (!s.has(active)) return s; const n = new Set(s); n.delete(active); return n; });
    clearTimeout(timers.current.get(active));
    timers.current.set(active, setTimeout(() => void flush(active), SAVE_DELAY_MS));
  }, [active, flush]);

  // never lose typing on navigation
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pending.current.size) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  async function open(path: string) {
    if (path === active) return;
    let c = cache.current.get(path);
    if (c === undefined) {
      c = (await api.readFile(id, path)).content;
      cache.current.set(path, c);
    }
    setInitial(c);
    setActive(path);
  }

  const diagnostics = state?.diagnostics ?? [];
  const forActive = useMemo(() => diagnostics.filter((d) => d.file === active), [diagnostics, active]);

  async function openDiag(d: Diagnostic) {
    if (d.file && d.file !== active) await open(d.file);
  }

  const anyDirty = dirty.size > 0;

  // A connected tool (or another tab) changed the project: say so instead of letting autosave quietly overwrite it.
  // The short wait lets this tab's own save response arrive first, so its own edits never trigger the notice.
  const liveRev = state?.rev ?? 0;
  useEffect(() => {
    if (!loaded) return;
    if (liveRev <= ownRev.current) { setExternal(false); return; }
    const t = setTimeout(() => { if (liveRev > ownRev.current) setExternal(true); }, 1500);
    return () => clearTimeout(t);
  }, [liveRev, loaded]);

  async function loadExternal() {
    await Promise.all([...pending.current.keys()].map((p) => flush(p)));
    cache.current.clear();
    const f = await api.files(id);
    setFiles(f);
    const target = active && f.some((x) => x.path === active) ? active : (f.find((x) => /^App\.(tsx|jsx|ts|js)$/.test(x.path))?.path ?? f[0]?.path ?? null);
    if (target) {
      const c = (await api.readFile(id, target)).content;
      cache.current.set(target, c);
      setInitial(c);
    }
    setActive(target);
    setEditorVersion((v) => v + 1);
    ownRev.current = Math.max(ownRev.current, liveRev);
    setExternal(false);
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-2">
        <div className="flex items-center gap-4">
          <Link href="/projects" aria-label="gayflo, all projects"><Wordmark /></Link>
          <span className="text-rule" aria-hidden="true">/</span>
          <h1 className="font-mono text-body font-medium text-ink">{name}</h1>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-meta text-ink-3" role="status">
            {connection === 'live' ? 'Connected' : connection === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
          </span>
          <Link href="/connect" className="text-ui text-ink-2 underline underline-offset-4">Connect tools</Link>
          <Link href="/docs" target="_blank" className="text-ui text-ink-2 underline underline-offset-4">Docs</Link>
          <Button variant="primary" onClick={() => setShare(true)}>Share</Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="shrink-0" style={{ width: treeW }}>
          <FileTree
            files={files}
            active={active}
            saved={saved}
            dirty={dirty}
            onOpen={(p) => void open(p)}
            onCreate={async (p) => {
              try {
                ownRev.current = Math.max(ownRev.current, (await api.writeFile(id, p, '')).rev);
                setFiles(await api.files(id));
                cache.current.set(p, '');
                await open(p);
                return null;
              } catch (e) { return e instanceof ApiError ? e.message : 'Could not create the file.'; }
            }}
            onRename={async (from, to) => {
              try {
                await flush(from);
                ownRev.current = Math.max(ownRev.current, (await api.renameFile(id, from, to)).rev);
                const c = cache.current.get(from);
                cache.current.delete(from);
                if (c !== undefined) cache.current.set(to, c);
                setFiles(await api.files(id));
                setActive(to);
                return null;
              } catch (e) { return e instanceof ApiError ? e.message : 'Could not rename the file.'; }
            }}
            onDelete={async (p) => {
              pending.current.delete(p);
              clearTimeout(timers.current.get(p));
              ownRev.current = Math.max(ownRev.current, (await api.deleteFile(id, p)).rev);
              cache.current.delete(p);
              const next = await api.files(id);
              setFiles(next);
              setDirty((d) => { const n = new Set(d); n.delete(p); return n; });
              if (next[0]) { setActive(null); await open(next[0].path); } else setActive(null);
            }}
          />
        </div>
        <Splitter label="Resize file list" value={treeW} min={144} max={360} onChange={setTreeW} />

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b px-3 py-1 text-meta text-ink-3">
            <span className="font-mono text-ui text-ink-2">{active ?? 'No file open'}</span>
            <span aria-live="polite">
              {saveError ? <span className="font-medium text-signal">{saveError}</span> : anyDirty ? 'Saving…' : active && saved.has(active) ? 'Saved' : ''}
            </span>
          </div>
          {external && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-signal px-3 py-2 text-ui text-ink" data-testid="external-change">
              <span>This project was changed outside this editor, by a connected tool or another tab. Your next edit would overwrite that change.</span>
              <Button onClick={() => void loadExternal()}>Load the changes</Button>
            </div>
          )}
          <div className="min-h-0 flex-1">
            {loaded && active ? (
              <CodeEditor docKey={active} initial={initial} version={editorVersion} diagnostics={diagnostics} onChange={onChange} onSaveNow={() => void flush(active)} label={`Editing ${active}`} />
            ) : loaded ? (
              <p className="p-6 text-ink-2">This project has no files. Use “New file” to add App.tsx.</p>
            ) : (
              <p className="p-6 text-ink-3">Loading…</p>
            )}
          </div>

          <LogPanel snap={bridge.snap} ready={bridge.ready} onClear={bridge.clear} onExport={exportLogs} sharing={logShare.sharing} />
          <BuildLine status={state?.status ?? 'none'} rev={state?.rev ?? 0} diagnostics={diagnostics} published={state?.publish?.rev ?? null} onOpen={(d) => void openDiag(d)} activeCount={forActive.length} />
        </main>

        <Splitter label="Resize preview" value={stageW} min={320} max={1200} onChange={setStageW} invert />
        <div className="shrink-0" style={{ width: stageW }}>
          <Stage projectId={id} state={state} sim={sim} onSim={setSim} attach={bridge.attach} onFrameLoad={bridge.onFrameLoad} />
        </div>
      </div>

      {share && <SharePanel projectId={id} onClose={() => setShare(false)} />}
    </div>
  );
}

function BuildLine({ status, rev, diagnostics, published, onOpen, activeCount }: { status: string; rev: number; diagnostics: Diagnostic[]; published: number | null; onOpen(d: Diagnostic): void; activeCount: number }) {
  const [open, setOpen] = useState(true);
  const failed = status === 'error' || status === 'timeout';
  const busy = status === 'building' || status === 'queued';
  const errors = diagnostics.filter((d) => d.severity === 'error');
  return (
    <div className="border-t">
      <div className="relative flex items-center gap-3 px-3 py-2 text-ui" role="status" aria-live="polite">
        {busy && <span className="build-line-run absolute inset-x-0 top-0 h-px bg-signal" aria-hidden="true" />}
        {busy ? (
          <span className="font-medium text-warn">Building revision {rev}…</span>
        ) : failed ? (
          <span className="font-medium text-signal">
            {status === 'timeout' ? 'Build timed out' : `Build failed · ${errors.length} error${errors.length === 1 ? '' : 's'}`}
            {published !== null && <span className="font-normal text-ink-2"> · preview still shows revision {published}</span>}
          </span>
        ) : status === 'ok' ? (
          <span className="inline-flex items-center gap-2 font-medium text-ok"><ProofMark /> Published revision {published ?? rev}</span>
        ) : (
          <span className="text-ink-3">No build yet</span>
        )}
        {diagnostics.length > 0 && (
          <Button variant="quiet" className="ml-auto h-6! px-1!" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide' : 'Show'} problems ({diagnostics.length})
          </Button>
        )}
      </div>
      {open && diagnostics.length > 0 && (
        <ul className="max-h-40 overflow-auto border-t">
          {diagnostics.map((d, i) => (
            <li key={i}>
              <button type="button" onClick={() => onOpen(d)} className="flex w-full cursor-pointer gap-3 px-3 py-1 text-left text-ui hover:bg-paper-2">
                <span className={`w-12 shrink-0 font-medium ${d.severity === 'error' ? 'text-signal' : 'text-warn'}`}>{d.severity}</span>
                <span className="font-mono text-ink-2">{d.file ? `${d.file}${d.line ? `:${d.line}` : ''}` : 'project'}</span>
                <span className="min-w-0 flex-1 text-ink">{d.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only">{activeCount} problems in the open file</span>
    </div>
  );
}
