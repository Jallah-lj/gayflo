'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ConsoleRow, NetRow, Snapshot } from '@/lib/useBridge';
import { Button, Select } from './ui';

/** Rows actually put in the DOM. The buffers hold more; export has everything. Keeps a flood from freezing the page. */
const RENDER_LIMIT = 300;
type Tab = 'console' | 'network';
type Level = 'all' | 'warn' | 'error';

const time = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
const levelOf = (r: ConsoleRow) => (r.k === 'error' ? 'error' : r.level);
const tone = (l: string) => (l === 'error' ? 'text-signal' : l === 'warn' ? 'text-warn' : 'text-ink');
const netTone = (r: NetRow) => (r.error || (r.status !== null && r.status >= 400) ? 'text-signal' : r.status === null ? 'text-ink-3' : 'text-ink');

export function LogPanel({ snap, ready, onClear, onExport, sharing = false, compact = false, expand = false }: { snap: Snapshot; ready: boolean; onClear(): void; onExport(): void; sharing?: boolean; compact?: boolean; expand?: boolean }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('console');
  const [level, setLevel] = useState<Level>('all');
  const [query, setQuery] = useState('');
  const [openNet, setOpenNet] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);

  const visible = expand || (!compact && open);

  const errors = useMemo(() => snap.console.filter((r) => levelOf(r) === 'error').length, [snap.console]);
  const failed = useMemo(() => snap.network.filter((r) => r.error || (r.status !== null && r.status >= 400)).length, [snap.network]);

  const q = query.trim().toLowerCase();
  const consoleRows = useMemo(() => snap.console.filter((r) => {
    const l = levelOf(r);
    if (level === 'error' && l !== 'error') return false;
    if (level === 'warn' && l !== 'warn' && l !== 'error') return false;
    return !q || r.text.toLowerCase().includes(q);
  }), [snap.console, level, q]);
  const netRows = useMemo(() => snap.network.filter((r) => !q || r.url.toLowerCase().includes(q) || r.method.toLowerCase().includes(q)), [snap.network, q]);

  const shown = tab === 'console' ? consoleRows.slice(-RENDER_LIMIT) : netRows.slice(-RENDER_LIMIT);
  const hidden = (tab === 'console' ? consoleRows.length : netRows.length) - shown.length;

  // Follow the newest row unless the reader scrolled up to look at something.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [snap.version, tab, visible]);

  if (compact && !expand) return null;

  return (
    <div className={expand ? 'border-t flex min-h-0 flex-1 flex-col' : 'border-t'} data-testid="log-panel">
      <div className="flex flex-wrap items-center gap-x-3 px-3 py-1 text-ui">
        {!expand && <Button variant="quiet" className="px-1!" aria-expanded={open} aria-controls={open ? "log-body" : undefined} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide logs' : 'Show logs'}
        </Button>}
        <span className="text-ink-3" aria-live="off" data-testid="log-summary">
          Console {snap.consoleTotal}{errors > 0 && <span className="font-medium text-signal"> · {errors} error{errors === 1 ? '' : 's'}</span>} · Network {snap.networkTotal}{failed > 0 && <span className="font-medium text-signal"> · {failed} failed</span>}
          {snap.evicted > 0 && <span className="text-warn"> · {snap.evicted} older discarded</span>}
          {snap.dropped > 0 && <span className="text-warn"> · {snap.dropped} dropped at the rate cap</span>}
        </span>
        {sharing && <span className="ml-auto text-meta font-medium text-ink-2" role="status" data-testid="log-sharing">Logs are being shared with a connected tool</span>}
        {!ready && <span className={`${sharing ? '' : 'ml-auto '}text-meta text-ink-3`}>Waiting for the preview…</span>}
      </div>

      {visible && (
        <div id="log-body" className={expand ? 'border-t flex min-h-0 flex-1 flex-col' : 'border-t'}>
          <div className="flex flex-wrap items-center gap-2 px-3 py-1">
            <div role="tablist" aria-label="Log type" className="flex gap-1">
              {(['console', 'network'] as const).map((t) => (
                <button key={t} role="tab" type="button" aria-selected={tab === t} aria-controls="log-output"
                  tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}
                  onKeyDown={(event) => {
                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    const next = event.key === 'Home' ? 'console' : event.key === 'End' ? 'network' : t === 'console' ? 'network' : 'console';
                    setTab(next);
                    event.currentTarget.parentElement?.querySelectorAll('button')[next === 'console' ? 0 : 1]?.focus();
                  }}
                  className={`h-8 cursor-pointer px-2 text-ui font-medium ${tab === t ? 'border-b-2 border-signal text-ink' : 'text-ink-3'}`}>
                  {t === 'console' ? 'Console' : 'Network'}
                </button>
              ))}
            </div>
            {tab === 'console' && (
              <>
                <label className="sr-only" htmlFor="log-level">Level</label>
                <Select id="log-level" value={level} onChange={(e) => setLevel(e.target.value as Level)} className="h-8 pl-2 text-ui">
                  <option value="all">All levels</option><option value="warn">Warnings and errors</option><option value="error">Errors only</option>
                </Select>
              </>
            )}
            <label className="sr-only" htmlFor="log-filter">Filter</label>
            <input id="log-filter" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter" className="h-8 min-w-0 flex-[1_1_7rem] rounded-input border border-rule bg-transparent px-2 text-ui text-ink placeholder:text-ink-3" />
            <Button variant="quiet" className="px-1!" onClick={onClear}>Clear</Button>
            <Button variant="quiet" className="px-1!" onClick={onExport}>Export JSON</Button>
          </div>

          <div id="log-output" ref={scroller} role="tabpanel" tabIndex={0} aria-label={tab === 'console' ? 'Console output' : 'Network requests'} className={(expand ? 'min-h-0 flex-1 ' : 'max-h-[30dvh] ') + 'overflow-auto border-t font-mono text-meta'}
            style={expand ? undefined : { height: 224 }}
            onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
            {hidden > 0 && <p className="px-3 py-1 text-ink-3">{hidden} earlier rows hidden. Export JSON has everything the buffer holds.</p>}
            {shown.length === 0 && <p className="px-3 py-2 font-sans text-ui text-ink-3">{q || (tab === 'console' && level !== 'all') ? 'No entries match these filters.' : tab === 'console' ? 'Nothing logged yet. console.log, warnings and errors from your app appear here.' : 'No requests yet. fetch and XMLHttpRequest calls from your app appear here.'}</p>}
            {tab === 'console' && (shown as ConsoleRow[]).map((r) => (
              <div key={r.seq} data-level={levelOf(r)} className={`flex gap-3 border-b px-3 py-0_5 ${tone(levelOf(r))}`}>
                <span className="shrink-0 text-ink-3">{time(r.ts)}</span>
                <span className="w-[3rem] shrink-0 font-medium">{levelOf(r)}</span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{r.text}</span>
              </div>
            ))}
            {tab === 'network' && (shown as NetRow[]).map((r) => (
              <div key={r.key} className="border-b">
                <button type="button" aria-expanded={openNet === r.key} onClick={() => setOpenNet(openNet === r.key ? null : r.key)}
                  className={`flex min-h-[44px] w-full cursor-pointer gap-3 lg:min-h-6 px-3 py-0_5 text-left hover:bg-paper-2 ${netTone(r)}`}>
                  <span className="w-[3rem] shrink-0 font-medium">{r.method}</span>
                  <span className="w-8 shrink-0">{r.error ? 'ERR' : r.status ?? '…'}</span>
                  <span className="min-w-0 flex-1 truncate">{r.url}</span>
                  <span className="shrink-0 text-ink-3">{r.durationMs === null ? '' : `${r.durationMs} ms`}</span>
                </button>
                {openNet === r.key && <NetDetail r={r} />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function NetDetail({ r }: { r: NetRow }) {
  const H = ({ rows }: { rows: [string, string][] }) => (
    <dl className="grid gap-x-3" style={{ gridTemplateColumns: 'max-content 1fr' }}>
      {rows.map(([k, v], i) => (<div key={i} className="contents"><dt className="text-ink-3">{k}</dt><dd className="break-all text-ink">{v}</dd></div>))}
    </dl>
  );
  return (
    <div className="flex flex-col gap-2 bg-paper-2 px-3 py-2 text-ink-2" data-testid="net-detail">
      <p className="break-all">{r.method} {r.url}</p>
      {r.error && <p className="font-medium text-signal">{r.error}</p>}
      <p>{r.status ?? 'pending'} {r.statusText} · via {r.via}{r.resSize !== null ? ` · ${r.resSize} bytes` : ''}</p>
      {r.reqHeaders.length > 0 && <><p className="font-medium text-ink">Request headers</p><H rows={r.reqHeaders} /></>}
      {r.reqBody && <><p className="font-medium text-ink">Request body</p><pre className="whitespace-pre-wrap break-all">{r.reqBody}</pre></>}
      {r.resHeaders.length > 0 && <><p className="font-medium text-ink">Response headers</p><H rows={r.resHeaders} /></>}
      {r.resBody && <><p className="font-medium text-ink">Response body (first 2 KB)</p><pre className="whitespace-pre-wrap break-all">{r.resBody}</pre></>}
    </div>
  );
}
