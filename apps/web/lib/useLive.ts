'use client';
import { useEffect, useRef, useState } from 'react';
import { api, type ProjectState, type PublishInfo } from './api';
import { API_WS_ORIGIN } from './env';

export type Connection = 'connecting' | 'live' | 'offline';

/**
 * Editor WebSocket. Auth is a one-use ticket fetched over the cookie-authenticated API, so the socket needs neither
 * cookies nor a token in the URL (threat T-11). Reconnects with backoff; every connect delivers a fresh snapshot, so nothing is missed.
 */
export function useLive(projectId: string, onPublish?: (p: PublishInfo) => void) {
  const [state, setState] = useState<ProjectState | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');
  const publishCb = useRef(onPublish);
  publishCb.current = onPublish;

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (closed) return;
      setConnection('offline');
      timer = setTimeout(connect, Math.min(500 * 2 ** attempt++, 8000));
    };

    async function connect() {
      if (closed) return;
      setConnection('connecting');
      let ticket: string;
      try {
        ticket = (await api.ticket(projectId)).ticket;
      } catch {
        return schedule();
      }
      if (closed) return;
      const sock = new WebSocket(`${API_WS_ORIGIN}/v1/ws`);
      ws = sock;
      sock.onopen = () => sock.send(JSON.stringify({ t: 'hello', v: 1, ticket, project: projectId }));
      sock.onmessage = (ev) => {
        let f: any;
        try {
          f = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (f.t === 'ready') {
          attempt = 0;
          setConnection('live');
          setState(f.state);
        } else if (f.t === 'build') {
          setState((s) => (s ? { ...s, rev: Math.max(s.rev, f.rev), status: f.status, diagnostics: f.diagnostics } : s));
        } else if (f.t === 'publish') {
          setState((s) => (s ? { ...s, publish: f.publish } : s));
          publishCb.current?.(f.publish);
        }
      };
      sock.onclose = () => schedule();
      sock.onerror = () => sock.close();
    }

    void connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [projectId]);

  return { state, connection };
}
