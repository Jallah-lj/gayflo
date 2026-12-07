'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LogEvent } from '@gayflo/devices';
import { api } from './api';

const POLL_MS = 5_000;
const FLUSH_MS = 1_000;
const BATCH = 200;
const QUEUE_MAX = 500;

/**
 * Sends the console and network events this open workbench sees to the server, but ONLY while the server says some
 * active key can read logs for this project (ADR-033). The person's own browser is the only source of these events,
 * so nothing arrives when the project is not open. A request still in flight (no status yet) is not sent; the finished
 * request is.
 */
export function useLogShare(projectId: string) {
  const [sharing, setSharing] = useState(false);
  const collecting = useRef(false);
  const queue = useRef<LogEvent[]>([]);
  const busy = useRef(false);

  const set = useCallback((v: boolean) => {
    collecting.current = v;
    if (!v) queue.current = [];
    setSharing(v);
  }, []);

  useEffect(() => {
    let live = true;
    const poll = () => { void api.logsStatus(projectId).then((r) => live && set(r.collecting)).catch(() => live && set(false)); };
    poll();
    const t = setInterval(poll, POLL_MS);
    const onVis = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [projectId, set]);

  useEffect(() => {
    const t = setInterval(() => {
      if (!collecting.current || busy.current || queue.current.length === 0) return;
      const batch = queue.current.splice(0, BATCH);
      busy.current = true;
      api.uploadLogs(projectId, batch)
        .then((r) => { if (!r.collecting) set(false); })
        .catch(() => { /* dropped: logs are best effort */ })
        .finally(() => { busy.current = false; });
    }, FLUSH_MS);
    return () => clearInterval(t);
  }, [projectId, set]);

  const push = useCallback((events: LogEvent[]) => {
    if (!collecting.current) return;
    for (const e of events) {
      if (e.k === 'net' && e.status === null && e.error === null) continue;
      queue.current.push(e);
    }
    if (queue.current.length > QUEUE_MAX) queue.current.splice(0, queue.current.length - QUEUE_MAX);
  }, []);

  return { sharing, push };
}
