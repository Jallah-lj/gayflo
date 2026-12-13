'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CAPTURE, isGfw, sanitizeEvents, type ConsoleEvent, type ErrorEvent_, type LogEvent, type NetEvent, type PreviewEnv, type ToShell } from '@gayflo/devices';
import { PREVIEW_ORIGIN } from './env';

export type ConsoleRow = (ConsoleEvent | ErrorEvent_) & { seq: number };
export type NetRow = NetEvent & { seq: number; key: string };

export interface Snapshot { console: ConsoleRow[]; network: NetRow[]; /** never left the app frame (rate cap) */ dropped: number; /** pushed out of a full buffer */ evicted: number; consoleTotal: number; networkTotal: number; version: number }

const REPAINT_MS = 200;
const previewOrigin = new URL(PREVIEW_ORIGIN).origin;

/**
 * The workbench side of the preview bridge.
 *  - Handshake: send `hello` when the frame loads and answer every `ready` with the environment.
 *  - Trust: a message counts only if it comes from OUR iframe window AND the preview origin.
 *  - Load: events go into ring buffers in refs immediately; React state is touched at most every 200 ms,
 *    so a flood (1,000 events/s) costs five renders per second, not a thousand.
 */
export function useBridge(env: PreviewEnv, onEvents?: (events: LogEvent[]) => void) {
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;
  const frame = useRef<HTMLIFrameElement | null>(null);
  const envRef = useRef(env);
  const helloSent = useRef(false);
  const seq = useRef(0);
  const con = useRef<ConsoleRow[]>([]);
  const net = useRef(new Map<string, NetRow>());
  const dropped = useRef(0);
  const evicted = useRef(0);
  const totals = useRef({ console: 0, network: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [snap, setSnap] = useState<Snapshot>({ console: [], network: [], dropped: 0, evicted: 0, consoleTotal: 0, networkTotal: 0, version: 0 });
  const [ready, setReady] = useState(false);
  const [renders, setRenders] = useState(0);

  const post = useCallback((m: ToShell) => { frame.current?.contentWindow?.postMessage(m, previewOrigin); }, []);

  const repaint = useCallback(() => {
    timer.current = null;
    setSnap((s) => ({
      console: con.current.slice(), network: [...net.current.values()], dropped: dropped.current, evicted: evicted.current,
      consoleTotal: totals.current.console, networkTotal: totals.current.network, version: s.version + 1,
    }));
  }, []);
  const schedule = useCallback(() => { if (!timer.current) timer.current = setTimeout(repaint, REPAINT_MS); }, [repaint]);

  // Push the environment whenever the selection changes.
  useEffect(() => {
    envRef.current = env;
    if (ready) post({ gfw: 1, type: 'env', env });
  }, [env, ready, post]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== previewOrigin || ev.source !== frame.current?.contentWindow || !isGfw(ev.data)) return;
      const d = ev.data as { type: string; events?: unknown; dropped?: unknown; gen?: unknown };
      if (d.type === 'ready') {
        if (!helloSent.current) { helloSent.current = true; post({ gfw: 1, type: 'hello' }); }
        post({ gfw: 1, type: 'env', env: envRef.current });
        setReady(true);
      } else if (d.type === 'rendered') {
        setRenders((n) => n + 1);
      } else if (d.type === 'events') {
        const events = sanitizeEvents(d.events);
        if (events.length) onEventsRef.current?.(events);
        const gen = typeof d.gen === 'number' && Number.isFinite(d.gen) ? d.gen : 0;
        if (typeof d.dropped === 'number' && Number.isFinite(d.dropped)) dropped.current += Math.max(0, Math.min(1e9, d.dropped));
        for (const e of events) {
          if (e.k === 'net') {
            const key = `${gen}:${e.id}`;
            const had = net.current.has(key);
            if (!had) totals.current.network++;
            const row: NetRow = { ...e, seq: had ? net.current.get(key)!.seq : ++seq.current, key };
            net.current.set(key, row);
            while (net.current.size > CAPTURE.netBuffer) { net.current.delete(net.current.keys().next().value as string); evicted.current++; }
          } else {
            totals.current.console++;
            con.current.push({ ...e, seq: ++seq.current });
            if (con.current.length > CAPTURE.consoleBuffer) { evicted.current += con.current.length - CAPTURE.consoleBuffer; con.current.splice(0, con.current.length - CAPTURE.consoleBuffer); }
          }
        }
        schedule();
      }
    };
    addEventListener('message', onMsg);
    return () => { removeEventListener('message', onMsg); if (timer.current) clearTimeout(timer.current); timer.current = null; };
  }, [post, schedule]);

  /** Attach to the iframe element; a fresh load of the shell restarts the handshake. */
  const attach = useCallback((el: HTMLIFrameElement | null) => { frame.current = el; helloSent.current = false; setReady(false); }, []);
  const onFrameLoad = useCallback(() => { helloSent.current = true; setReady(false); post({ gfw: 1, type: 'hello' }); }, [post]);

  const clear = useCallback(() => {
    con.current = []; net.current.clear(); dropped.current = 0; evicted.current = 0; totals.current = { console: 0, network: 0 };
    repaint();
  }, [repaint]);

  const exportData = useCallback(() => ({ console: con.current.slice(), network: [...net.current.values()], dropped: dropped.current, evicted: evicted.current }), []);

  return { attach, onFrameLoad, ready, renders, snap, clear, exportData };
}
