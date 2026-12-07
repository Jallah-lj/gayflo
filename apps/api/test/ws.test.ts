import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerFrame } from '@gayflo/core';
import type { App } from '../src/app.ts';
import { APP_OK, ORIGIN, SECRET, login, testApp, type Client } from './helpers.ts';

let app: App;
let port: number;
let alice: Client;
let pid: string;

beforeAll(async () => {
  app = await testApp({}, { helloTimeoutMs: 300 });
  port = await app.listen(0, '127.0.0.1');
  alice = await login(app, 'alice@example.com');
  pid = (await alice.req('POST', '/v1/projects', { name: 'live', template: 'blank' })).json.project.id;
  await app.builds.whenIdle();
}, 60_000);
afterAll(() => app.close());

const url = (path: string) => `ws://127.0.0.1:${port}${path}`;

function open(path: string, headers: Record<string, string>): Promise<{ ws: WebSocket } | { error: string; status?: number }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url(path), { headers });
    ws.once('open', () => resolve({ ws }));
    ws.once('unexpected-response', (_req, res) => resolve({ error: 'rejected', status: res.statusCode }));
    ws.once('error', (e) => resolve({ error: String(e) }));
  });
}
const closeInfo = (ws: WebSocket) => new Promise<{ code: number }>((r) => ws.once('close', (code) => r({ code })));
const nextMessage = (ws: WebSocket) => new Promise<any>((r) => ws.once('message', (d) => r(JSON.parse(d.toString()))));

async function ticket(c: Client = alice, project = pid): Promise<string> {
  return (await c.req('POST', `/v1/projects/${project}/ws-ticket`)).json.ticket;
}

describe('editor WebSocket (T-11)', () => {
  it('rejects a handshake from a foreign origin or with no origin', async () => {
    for (const origin of ['http://evil.example', 'null']) {
      const r = await open('/v1/ws', { origin });
      expect('error' in r && r.status, origin).toBe(403);
    }
    const none = await open('/v1/ws', {});
    expect('error' in none && none.status).toBe(403);
  });

  it('closes a socket that sends no hello within the deadline', async () => {
    const r = await open('/v1/ws', { origin: ORIGIN });
    if (!('ws' in r)) throw new Error('should connect');
    expect((await closeInfo(r.ws)).code).toBe(4401);
  });

  it('closes on a bad ticket, and on a ticket for a different project', async () => {
    const r = await open('/v1/ws', { origin: ORIGIN });
    if (!('ws' in r)) throw new Error('connect');
    const c = closeInfo(r.ws);
    r.ws.send(JSON.stringify({ t: 'hello', v: 1, ticket: 'nope', project: pid }));
    expect((await c).code).toBe(4403);

    const t = await ticket();
    const r2 = await open('/v1/ws', { origin: ORIGIN });
    if (!('ws' in r2)) throw new Error('connect');
    const c2 = closeInfo(r2.ws);
    r2.ws.send(JSON.stringify({ t: 'hello', v: 1, ticket: t, project: '00000000-0000-7000-8000-000000000000' }));
    expect((await c2).code).toBe(4403);
  });

  it('a ticket works once', async () => {
    const t = await ticket();
    const hello = (t: string) => open('/v1/ws', { origin: ORIGIN }).then(async (r) => {
      if (!('ws' in r)) throw new Error('connect');
      const first = Promise.race([nextMessage(r.ws), closeInfo(r.ws).then((c) => ({ closed: c.code }))]);
      r.ws.send(JSON.stringify({ t: 'hello', v: 1, ticket: t, project: pid }));
      const out = await first;
      r.ws.close();
      return out;
    });
    expect((await hello(t)).t).toBe('ready');
    expect((await hello(t)).closed).toBe(4403);
  });

  it('ignores/ends oversized frames', async () => {
    const r = await open('/v1/ws', { origin: ORIGIN });
    if (!('ws' in r)) throw new Error('connect');
    const c = closeInfo(r.ws);
    r.ws.send('x'.repeat(10_000));
    expect((await c).code).toBe(1009);
  });

  it('after hello, delivers ready + ordered build and publish frames on edit (RF-06)', async () => {
    const r = await open('/v1/ws', { origin: ORIGIN });
    if (!('ws' in r)) throw new Error('connect');
    const frames: ServerFrame[] = [];
    r.ws.on('message', (d) => frames.push(JSON.parse(d.toString())));
    r.ws.send(JSON.stringify({ t: 'hello', v: 1, ticket: await ticket(), project: pid }));
    await until(() => frames.some((f) => f.t === 'ready'));
    const ready = frames.find((f) => f.t === 'ready') as Extract<ServerFrame, { t: 'ready' }>;
    expect(ready.state.status).toBe('ok');
    expect(ready.state.publish).not.toBeNull();

    await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK + '// live\n' });
    await until(() => frames.some((f) => f.t === 'publish'));
    const seqs = frames.filter((f): f is Extract<ServerFrame, { seq: number }> => 'seq' in f && f.t !== 'ready').map((f) => f.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    const statuses = frames.filter((f) => f.t === 'build').map((f: any) => f.status);
    expect(statuses[0]).toBe('queued');
    expect(statuses).toContain('building');
    expect(statuses.at(-1)).toBe('ok');
    r.ws.close();
  });

  it("a user cannot get a ticket for someone else's project", async () => {
    const bob = await login(app, 'bob@example.com');
    expect((await bob.req('POST', `/v1/projects/${pid}/ws-ticket`)).status).toBe(404);
  });
});

describe('internal event channel (preview server only)', () => {
  it('refuses connections without the shared secret', async () => {
    for (const h of [{}, { 'x-internal-secret': 'wrong' }, { origin: ORIGIN }] as Record<string, string>[]) {
      const r = await open('/internal/events', h);
      expect('error' in r && r.status).toBe(403);
    }
  });

  it('streams every project event and share revocations', async () => {
    const r = await open('/internal/events', { 'x-internal-secret': SECRET });
    if (!('ws' in r)) throw new Error('connect');
    const events: any[] = [];
    r.ws.on('message', (d) => events.push(JSON.parse(d.toString())));
    await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK + '// internal\n' });
    await until(() => events.some((e) => e.type === 'frame' && e.frame.t === 'publish'));
    expect(events.every((e) => e.projectId === pid)).toBe(true);

    const s = (await alice.req('POST', `/v1/projects/${pid}/shares`, {})).json;
    await alice.req('DELETE', `/v1/projects/${pid}/shares/${s.id}`);
    await until(() => events.some((e) => e.type === 'revoked'));
    const rev = events.find((e) => e.type === 'revoked');
    expect(rev.projectId).toBe(pid);
    expect(rev.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(events)).not.toContain(s.token); // the raw token never travels on this channel
    r.ws.close();
  });

  it('unknown WebSocket paths are refused', async () => {
    const r = await open('/anything', { origin: ORIGIN });
    expect('error' in r && r.status).toBe(404);
  });
});

async function until(fn: () => boolean, ms = 8000) {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 20));
  }
}
