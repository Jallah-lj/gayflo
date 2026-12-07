import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { WS_LIMITS, safeEqual, sha256, type ClientFrame, type ProjectState, type ServerFrame } from '@gayflo/core';

type Sendable = Exclude<ServerFrame, { t: 'error' } | { t: 'pong' } | { t: 'ready' }>;
/** Frames the preview server receives over the internal channel. */
export type InternalEvent =
  | { type: 'frame'; projectId: string; frame: Sendable }
  | { type: 'revoked'; projectId: string; tokenHash: string };

export interface HubDeps {
  allowedOrigins: string[];
  internalSecret: string;
  /** Redeem a one-use ticket. Returns the project the editor may watch, or null. */
  redeemTicket(ticket: string, project: string): { userId: string; projectId: string } | null;
  getState(projectId: string): Promise<ProjectState>;
  /** Overridable for tests; defaults to 5 s. */
  helloTimeoutMs?: number;
}

/**
 * WebSocket hub. Two kinds of socket:
 *  - editor sockets (browser, `/v1/ws`): ticket-authenticated, Origin allow-listed, first frame within 5 s (T-11)
 *  - the internal channel (`/internal/events`): used only by the preview server, shared-secret authenticated.
 * Viewers of share links never connect here; they connect to the preview server (docs/phase-1/README.md).
 */
export class Hub {
  private seqs = new Map<string, number>();
  private editors = new Map<string, Set<WebSocket>>();
  private internal = new Set<WebSocket>();
  private wss = new WebSocketServer({ noServer: true, maxPayload: WS_LIMITS.maxFrameBytes });
  private heartbeat: NodeJS.Timeout;

  constructor(private readonly deps: HubDeps) {
    this.heartbeat = setInterval(() => {
      for (const ws of [...this.internal, ...[...this.editors.values()].flatMap((s) => [...s])]) {
        if ((ws as WebSocket & { alive?: boolean }).alive === false) {
          ws.terminate();
          continue;
        }
        (ws as WebSocket & { alive?: boolean }).alive = false;
        ws.ping();
      }
    }, WS_LIMITS.heartbeatMs);
    this.heartbeat.unref();
  }

  attach(server: Server): void {
    server.on('upgrade', (req, socket, head) => this.onUpgrade(req, socket, head));
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }

  private reject(socket: Duplex, code: number, text: string) {
    socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  private onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/v1/ws') {
      const origin = req.headers.origin;
      if (!origin || !this.deps.allowedOrigins.includes(origin)) return this.reject(socket, 403, 'Forbidden');
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onEditor(ws));
    } else if (url.pathname === '/internal/events') {
      const given = Buffer.from(String(req.headers['x-internal-secret'] ?? ''));
      const want = Buffer.from(this.deps.internalSecret);
      if (!safeEqual(sha256(given), sha256(want))) return this.reject(socket, 403, 'Forbidden');
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onInternal(ws));
    } else {
      this.reject(socket, 404, 'Not Found');
    }
  }

  private mark(ws: WebSocket) {
    (ws as WebSocket & { alive?: boolean }).alive = true;
    ws.on('pong', () => ((ws as WebSocket & { alive?: boolean }).alive = true));
  }

  private onInternal(ws: WebSocket) {
    this.mark(ws);
    this.internal.add(ws);
    ws.on('close', () => this.internal.delete(ws));
    ws.on('error', () => ws.terminate());
    ws.on('message', () => {}); // internal channel is one-way
  }

  private onEditor(ws: WebSocket) {
    this.mark(ws);
    let project: string | null = null;
    const timer = setTimeout(() => ws.close(4401, 'hello timeout'), this.deps.helloTimeoutMs ?? WS_LIMITS.helloTimeoutMs);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(timer);
      if (project) this.editors.get(project)?.delete(ws);
    });
    ws.on('message', async (data) => {
      let frame: ClientFrame;
      try {
        frame = JSON.parse(data.toString()) as ClientFrame;
      } catch {
        return ws.close(4400, 'bad frame');
      }
      if (frame.t === 'ping') return ws.send(JSON.stringify({ t: 'pong' } satisfies ServerFrame));
      if (project) return; // only `hello` and `ping` are accepted from editors in Phase 1
      if (frame.t !== 'hello' || frame.v !== 1 || !('ticket' in frame)) return ws.close(4401, 'hello required');
      const ok = this.deps.redeemTicket(frame.ticket, frame.project);
      if (!ok) return ws.close(4403, 'unauthorized');
      clearTimeout(timer);
      project = ok.projectId;
      let set = this.editors.get(project);
      if (!set) this.editors.set(project, (set = new Set()));
      set.add(ws);
      const state = await this.deps.getState(project);
      ws.send(JSON.stringify({ t: 'ready', seq: this.seqs.get(project) ?? 0, state } satisfies ServerFrame));
    });
  }

  emit(projectId: string, frame: DistributiveOmit<Sendable, 'seq'>): void {
    const seq = (this.seqs.get(projectId) ?? 0) + 1;
    this.seqs.set(projectId, seq);
    const full = { ...frame, seq } as Sendable;
    const json = JSON.stringify(full);
    for (const ws of this.editors.get(projectId) ?? []) if (ws.readyState === WebSocket.OPEN) ws.send(json);
    this.toInternal({ type: 'frame', projectId, frame: full });
  }

  /** A share link was revoked: tell the preview server so it can cut live viewers immediately. */
  emitRevoked(projectId: string, tokenHash: string): void {
    this.toInternal({ type: 'revoked', projectId, tokenHash });
  }

  private toInternal(ev: InternalEvent) {
    const json = JSON.stringify(ev);
    for (const ws of this.internal) if (ws.readyState === WebSocket.OPEN) ws.send(json);
  }

  get stats() {
    return { editors: [...this.editors.values()].reduce((n, s) => n + s.size, 0), internal: this.internal.size };
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
