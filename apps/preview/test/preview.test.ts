import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { FsObjectStore } from '@gayflo/storage';
import { createApp, type App } from '../../api/src/app.ts';
import { loadConfig } from '../../api/src/config.ts';
import { createPreview } from '../src/server.ts';

const APP_ORIGIN = 'http://app.test';
const SECRET = 'preview-test-secret-123';
const APP_OK = `import { View, Text } from 'react-native';\nexport default function App() { return <View><Text>Morning run</Text></View>; }\n`;
const APP_BROKEN = `export default function App() { return <View>; }\n`;

let api: App;
let prev: Awaited<ReturnType<typeof createPreview>>;
let P: string; // preview base url
let cookie: string;
let pid: string;
let token: string;
let shareId: string;

const call = async (method: string, path: string, body?: unknown) => {
  const r = await api.server.inject({ method: method as 'GET', url: path, headers: { cookie, origin: APP_ORIGIN }, payload: body === undefined ? undefined : (body as object) });
  let json: any = null;
  try { json = r.json(); } catch { /* none */ }
  return { status: r.statusCode, json };
};

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gf-prev-'));
  const store = new FsObjectStore(join(dir, 'objects'));
  const cfg = loadConfig({ NODE_ENV: 'test', INTERNAL_SECRET: SECRET, ALLOWED_ORIGINS: APP_ORIGIN, DEV_ECHO_CODE: '1', DATA_DIR: 'memory' });
  api = await createApp({ cfg, store, quiet: true });
  const apiPort = await api.listen(0, '127.0.0.1');
  prev = await createPreview({ apiUrl: `http://127.0.0.1:${apiPort}`, internalSecret: SECRET, store, frameAncestors: [APP_ORIGIN], quiet: true });
  P = `http://127.0.0.1:${await prev.listen(0, '127.0.0.1')}`;

  const start = await api.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email: 'a@example.com' } });
  const v = await api.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email: 'a@example.com', code: start.json().devCode } });
  cookie = String(v.headers['set-cookie']).split(';')[0]!;
  pid = (await call('POST', '/v1/projects', { name: 'demo', template: 'blank' })).json.project.id;
  await api.builds.whenIdle();
  const s = (await call('POST', `/v1/projects/${pid}/shares`, {})).json;
  token = s.token;
  shareId = s.id;
}, 60_000);
afterAll(async () => {
  await prev.close();
  await api.close();
});

const get = (path: string, headers: Record<string, string> = {}) => fetch(P + path, { redirect: 'manual', headers });
const publishOf = async () => (await call('GET', `/v1/projects/${pid}/state`)).json.publish as { hash: string; vendorHash: string };

describe('share page', () => {
  it('serves the shell with isolation headers, and never writes the token into the HTML', async () => {
    const r = await get(`/s/${token}`);
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).not.toContain(token);
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    const csp = r.headers.get('content-security-policy')!;
    expect(csp).toContain(`frame-ancestors ${APP_ORIGIN}`);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(r.headers.get('set-cookie')).toBeNull(); // the preview origin never sets session cookies
  });

  it('T-01: unknown, malformed, hostile and revoked links return byte-identical 404s', async () => {
    const s2 = (await call('POST', `/v1/projects/${pid}/shares`, {})).json;
    await call('DELETE', `/v1/projects/${pid}/shares/${s2.id}`);
    const bodies = new Set<string>();
    for (const p of [`/s/${'A'.repeat(22)}`, `/s/${s2.token}`, '/s/x', '/s/../etc/passwd', '/s/%2e%2e/x', `/s/${token}/../x`, '/s/', '/', '/nope']) {
      const r = await get(p);
      expect(r.status, p).toBe(404);
      bodies.add(await r.text());
    }
    expect(bodies.size).toBe(1);
  });

  it('counts a view', async () => {
    const list = (await call('GET', `/v1/projects/${pid}/shares`)).json.shares;
    expect(list.find((s: any) => s.id === shareId).viewCount).toBeGreaterThanOrEqual(1);
  });
});

describe('device simulation bridge', () => {
  it('stage pages list the allowed workbench origins; share pages carry no bridge data', async () => {
    const st = (await call('POST', `/v1/projects/${pid}/stage`)).json.token as string;
    const stage = await (await get(`/s/${st}`)).text();
    expect(stage).toContain('data-kind="stage"');
    expect(stage).toContain(`data-parents="${APP_ORIGIN}"`);
    const share = await (await get(`/s/${token}`)).text();
    expect(share).toContain('data-kind="share"');
    expect(share).not.toContain('data-parents');
  });

  it('serves a shell script that contains the app-frame capture code and handshake check', async () => {
    const html = await (await get(`/s/${token}`)).text();
    const src = /src="(\/_shell\/[^"]+)"/.exec(html)![1]!;
    const js = await (await get(src)).text();
    expect(js).toContain('prefers-color-scheme'); // matchMedia patch is embedded
    expect(js).toContain('devicePixelRatio');
    expect(js).toContain('[redacted]');
  });
});

describe('bundle serving', () => {
  it('serves the current app and vendor bundles to a valid token', async () => {
    const pub = await publishOf();
    const a = await get(`/s/${token}/b/${pub.hash}.js`);
    expect(a.status).toBe(200);
    expect(a.headers.get('content-type')).toContain('text/javascript');
    expect(await a.text()).toContain('Morning run');
    const v = await get(`/s/${token}/v/${pub.vendorHash}.js`);
    expect(v.status).toBe(200);
    expect((await v.text()).length).toBeGreaterThan(100_000);
  });

  it('refuses a wrong hash, a stale hash, and bundles without a valid token', async () => {
    const pub = await publishOf();
    expect((await get(`/s/${token}/b/${'0'.repeat(64)}.js`)).status).toBe(404);
    expect((await get(`/s/${'A'.repeat(22)}/b/${pub.hash}.js`)).status).toBe(404);
    expect((await get(`/s/${token}/b/nothex.js`)).status).toBe(404);
    // after an edit the old hash stops being served
    await call('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK + '// v2\n' });
    await api.builds.whenIdle();
    expect((await get(`/s/${token}/b/${pub.hash}.js`)).status).toBe(404);
    const now = await publishOf();
    expect(now.hash).not.toBe(pub.hash);
    expect((await get(`/s/${token}/b/${now.hash}.js`)).status).toBe(200);
  });

  it('a bundle for project A is not reachable with project B\'s token', async () => {
    const other = (await call('POST', '/v1/projects', { name: 'other', template: 'tabs' })).json.project.id;
    await api.builds.whenIdle();
    const otherTok = (await call('POST', `/v1/projects/${other}/shares`, {})).json.token;
    const pubA = await publishOf();
    expect((await get(`/s/${otherTok}/b/${pubA.hash}.js`)).status).toBe(404);
  });
});

describe('password-protected links', () => {
  let t: string;
  beforeAll(async () => {
    t = (await call('POST', `/v1/projects/${pid}/shares`, { password: 'correct horse' })).json.token;
  });

  it('shows a password page and serves nothing else until unlocked', async () => {
    const r = await get(`/s/${t}`);
    expect(r.status).toBe(401);
    expect(await r.text()).toContain('type="password"');
    const pub = await publishOf();
    expect((await get(`/s/${t}/b/${pub.hash}.js`)).status).toBe(401);
    expect((await get(`/s/${t}/v/${pub.vendorHash}.js`)).status).toBe(401);
  });

  it('rejects a wrong password, accepts the right one with a scoped HttpOnly cookie', async () => {
    const wrong = await fetch(`${P}/s/${t}/unlock`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    const ok = await fetch(`${P}/s/${t}/unlock`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=correct%20horse' });
    expect(ok.status).toBe(303);
    const sc = ok.headers.get('set-cookie')!;
    expect(sc).toMatch(/HttpOnly/);
    expect(sc).toMatch(new RegExp(`Path=/s/${t}`));
    const ck = sc.split(';')[0]!;
    const page = await get(`/s/${t}`, { cookie: ck });
    expect(page.status).toBe(200);
    const pub = await publishOf();
    expect((await get(`/s/${t}/b/${pub.hash}.js`, { cookie: ck })).status).toBe(200);
    // the cookie for this link does not open another link
    expect((await get(`/s/${token}/b/${pub.hash}.js`, { cookie: ck })).status).toBe(200); // token has no password anyway
    const t2 = (await call('POST', `/v1/projects/${pid}/shares`, { password: 'another one' })).json.token;
    expect((await get(`/s/${t2}`, { cookie: ck })).status).toBe(401);
  });

  it('a forged unlock cookie does nothing', async () => {
    const r = await get(`/s/${t}`, { cookie: 'gf_u_abc=forged' });
    expect(r.status).toBe(401);
  });
});

describe('viewer WebSocket', () => {
  const wsUrl = (tok: string) => P.replace('http', 'ws') + `/s/${tok}/ws`;
  // Frames are collected from the moment the socket is created: the server sends `ready` immediately on connect.
  const open = (tok: string, headers: Record<string, string>) =>
    new Promise<{ ws?: WebSocket; status?: number; frames: any[] }>((resolve) => {
      const ws = new WebSocket(wsUrl(tok), { headers });
      const frames: any[] = [];
      ws.on('message', (d) => frames.push(JSON.parse(d.toString())));
      ws.once('open', () => resolve({ ws, frames }));
      ws.once('unexpected-response', (_q, res) => resolve({ status: res.statusCode, frames }));
      ws.once('error', () => resolve({ frames }));
    });
  const host = () => new URL(P).host;

  it('refuses cross-site and origin-less handshakes (capability URLs must not be rideable)', async () => {
    expect((await open(token, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await open(token, {})).status).toBe(403);
  });
  it('refuses unknown tokens and password links without unlock', async () => {
    expect((await open('A'.repeat(22), { origin: `http://${host()}` })).status).toBe(404);
    const t = (await call('POST', `/v1/projects/${pid}/shares`, { password: 'secret one' })).json.token;
    expect((await open(t, { origin: `http://${host()}` })).status).toBe(401);
  });

  it('sends a snapshot, then publish pointers only (no build diagnostics), and survives a broken edit', async () => {
    const r = await open(token, { origin: `http://${host()}` });
    const ws = r.ws!;
    const frames = r.frames;
    await until(() => frames.some((f) => f.t === 'ready'));
    const ready = frames.find((f) => f.t === 'ready');
    expect(ready.state.publish.hash).toBe((await publishOf()).hash);
    expect(ready.state.diagnostics).toEqual([]);

    await call('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_BROKEN });
    await api.builds.whenIdle();
    await new Promise((r) => setTimeout(r, 150));
    expect(frames.filter((f) => f.t !== 'ready')).toEqual([]); // nothing: viewers keep the last good build and never see errors

    await call('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK + '// fixed\n' });
    await until(() => frames.some((f) => f.t === 'publish'));
    expect(frames.every((f) => f.t === 'ready' || f.t === 'publish')).toBe(true);
    expect(JSON.stringify(frames)).not.toContain('App.tsx'); // no file names leak
    ws.close();
  });

  it('a render acknowledgement reaches the API latency stats', async () => {
    const r = await open(token, { origin: `http://${host()}` });
    const before = api.stats.renderedMs.length;
    r.ws!.send(JSON.stringify({ t: 'rendered', rev: 1, ms: 123 }));
    await until(() => api.stats.renderedMs.length > before);
    expect(api.stats.renderedMs.at(-1)).toBe(123);
    r.ws!.send(JSON.stringify({ t: 'rendered', rev: 1, ms: -5 }));
    r.ws!.send('not json');
    await new Promise((x) => setTimeout(x, 100));
    expect(api.stats.renderedMs.includes(-5)).toBe(false);
    r.ws!.close();
  });

  it('T-01: revoking a link cuts a connected viewer within a second', async () => {
    const s = (await call('POST', `/v1/projects/${pid}/shares`, {})).json;
    const r = await open(s.token, { origin: `http://${host()}` });
    const ws = r.ws!;
    const frames = r.frames;
    const closed = new Promise<number>((res) => ws.once('close', (c) => res(c)));
    await until(() => frames.length > 0);
    const t0 = Date.now();
    await call('DELETE', `/v1/projects/${pid}/shares/${s.id}`);
    expect(await closed).toBe(4410);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(frames.some((f) => f.t === 'revoked')).toBe(true);
    expect((await get(`/s/${s.token}`)).status).toBe(404);
  });

  it('deleting the project cuts viewers on its links too (via the periodic re-check or on next request)', async () => {
    const p = (await call('POST', '/v1/projects', { name: 'gone-soon', template: 'blank' })).json.project.id;
    await api.builds.whenIdle();
    const tok = (await call('POST', `/v1/projects/${p}/shares`, {})).json.token;
    expect((await get(`/s/${tok}`)).status).toBe(200);
    await call('DELETE', `/v1/projects/${p}`);
    await new Promise((r) => setTimeout(r, 2100)); // resolve cache is 2 s
    expect((await get(`/s/${tok}`)).status).toBe(404);
  });
});

async function until(fn: () => boolean, ms = 8000) {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 20));
  }
}
