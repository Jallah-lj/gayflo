import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '@gayflo/core';
import { eq, openDb, schema, sql, type OpenedDb } from '@gayflo/db';
import type { App } from '../src/app.ts';
import { APP_BROKEN, APP_OK, SECRET, login, testApp, type Client } from './helpers.ts';

let app: App;
let opened: OpenedDb;
let alice: Client;
let bob: Client;
let pid: string;

beforeAll(async () => {
  opened = await openDb(null);
  app = await testApp({}, { db: opened });
  alice = await login(app, 'alice@example.com');
  bob = await login(app, 'bob@example.com');
  const r = await alice.req('POST', '/v1/projects', { name: 'run-log', template: 'blank' });
  expect(r.status).toBe(201);
  pid = r.json.project.id;
  await app.builds.whenIdle();
}, 60_000);
afterAll(async () => {
  await app.close();
  await opened.close();
});

describe('RF-01 auth', () => {
  it('requires sign-in for everything under /v1 except auth and templates', async () => {
    for (const [m, u] of [['GET', '/v1/me'], ['GET', '/v1/projects'], ['POST', '/v1/projects'], ['GET', `/v1/projects/${pid}`], ['GET', `/v1/projects/${pid}/files`]]) {
      const r = await app.server.inject({ method: m as 'GET', url: u });
      expect(r.statusCode, `${m} ${u}`).toBe(401);
    }
    expect((await app.server.inject({ method: 'GET', url: '/v1/templates' })).statusCode).toBe(200);
  });

  it('signs in with an emailed-style code and sets a hardened cookie', async () => {
    const start = await app.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email: 'carol@example.com' }, remoteAddress: '10.9.9.1' });
    const code = start.json().devCode;
    expect(code).toMatch(/^\d{6}$/);
    const v = await app.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email: 'carol@example.com', code }, remoteAddress: '10.9.9.1' });
    expect(v.statusCode).toBe(200);
    const cookie = String(v.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\//);
    // the stored session is a hash, never the cookie value
    const raw = decodeURIComponent(cookie.split(';')[0]!.split('=')[1]!);
    const rows = await opened.db.select().from(schema.sessions);
    expect(rows.some((r) => r.secretHash === raw)).toBe(false);
    expect(rows.some((r) => r.secretHash === sha256Hex(raw))).toBe(true);
  });

  it('T-12: a code works once, and 5 wrong guesses lock the challenge', async () => {
    const ip = '10.9.9.2';
    const email = 'dave@example.com';
    const code = (await app.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email }, remoteAddress: ip })).json().devCode as string;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await app.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email, code: wrong }, remoteAddress: ip });
      expect(r.statusCode).toBe(400);
    }
    const late = await app.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email, code }, remoteAddress: ip });
    expect(late.statusCode).toBe(400); // right code, but the challenge is burned
    const code2 = (await app.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email }, remoteAddress: ip })).json().devCode;
    const ok = await app.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email, code: code2 }, remoteAddress: ip });
    expect(ok.statusCode).toBe(200);
    const reuse = await app.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email, code: code2 }, remoteAddress: ip });
    expect(reuse.statusCode).toBe(400);
  });

  it('T-12: start answers identically for allowed and disallowed emails (no enumeration)', async () => {
    const a2 = await testApp({ allowedEmails: ['ok@example.com'], devEchoCode: false });
    const r1 = await a2.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email: 'ok@example.com' } });
    const r2 = await a2.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email: 'stranger@example.com' } });
    expect(r1.statusCode).toBe(r2.statusCode);
    expect(r1.body).toBe(r2.body);
    await a2.close();
  });

  it('T-12: start is rate limited per email', async () => {
    let last = 200;
    for (let i = 0; i < 7; i++) {
      last = (await app.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email: 'spam@example.com' }, remoteAddress: '10.9.9.3' })).statusCode;
    }
    expect(last).toBe(429);
  });

  it('logout invalidates the session', async () => {
    const c = await login(app, 'erin@example.com');
    expect((await c.req('GET', '/v1/me')).status).toBe(200);
    expect((await c.req('POST', '/v1/auth/logout')).status).toBe(200);
    expect((await c.req('GET', '/v1/me')).status).toBe(401);
  });
});

describe('T-10 CSRF', () => {
  it('rejects cookie-authenticated mutations from other origins, or with no Origin', async () => {
    for (const origin of ['http://evil.example', 'null', undefined]) {
      const r = await app.server.inject({
        method: 'POST', url: '/v1/projects', payload: { name: 'csrf-test', template: 'blank' },
        headers: { cookie: alice.cookie, ...(origin ? { origin } : {}) },
      });
      expect(r.statusCode, String(origin)).toBe(403);
    }
    expect((await alice.req('GET', '/v1/projects')).json.projects.some((p: any) => p.name === 'csrf-test')).toBe(false);
  });
  it('allows the same mutation from the app origin', async () => {
    const r = await alice.req('POST', '/v1/projects', { name: 'csrf-ok', template: 'blank' });
    expect(r.status).toBe(201);
  });
});

describe('RF-02/03 projects and tenant isolation', () => {
  it('creates a project from a template with its files', async () => {
    const f = await alice.req('GET', `/v1/projects/${pid}/files`);
    expect(f.json.files.map((x: any) => x.path).sort()).toEqual(['App.tsx', 'theme.ts']);
  });
  it('rejects bad names and duplicate names', async () => {
    expect((await alice.req('POST', '/v1/projects', { name: 'Bad Name', template: 'blank' })).status).toBe(400);
    expect((await alice.req('POST', '/v1/projects', { name: 'run-log', template: 'blank' })).status).toBe(409);
    expect((await alice.req('POST', '/v1/projects', { name: 'x', template: 'nope' })).status).toBe(400);
  });
  it('renames a project and protects the name rules', async () => {
    const created = await alice.req('POST', '/v1/projects', { name: 'rename-me', template: 'blank' });
    const id = created.json.project.id as string;
    expect((await alice.req('PATCH', `/v1/projects/${id}`, { name: 'renamed-project' })).status).toBe(200);
    expect((await alice.req('GET', `/v1/projects/${id}`)).json.project.name).toBe('renamed-project');
    expect((await alice.req('PATCH', `/v1/projects/${id}`, { name: 'Bad Name' })).status).toBe(400);
    expect((await alice.req('PATCH', `/v1/projects/${id}`, { name: 'run-log' })).status).toBe(409);
  });
  it("another user gets 404 (not 403) for every project route, and cannot list it", async () => {
    const routes: Array<[string, string, unknown?]> = [
      ['GET', `/v1/projects/${pid}`], ['DELETE', `/v1/projects/${pid}`], ['GET', `/v1/projects/${pid}/files`],
      ['GET', `/v1/projects/${pid}/files/App.tsx`], ['PUT', `/v1/projects/${pid}/files/App.tsx`, { content: 'x' }],
      ['DELETE', `/v1/projects/${pid}/files/App.tsx`], ['POST', `/v1/projects/${pid}/builds`], ['GET', `/v1/projects/${pid}/state`],
      ['POST', `/v1/projects/${pid}/stage`], ['POST', `/v1/projects/${pid}/ws-ticket`], ['GET', `/v1/projects/${pid}/shares`],
      ['POST', `/v1/projects/${pid}/shares`, {}], ['POST', `/v1/projects/${pid}/rename`, { from: 'App.tsx', to: 'B.tsx' }],
      ['PATCH', `/v1/projects/${pid}`, { name: 'renamed-by-bob' }],
    ];
    for (const [m, u, b] of routes) {
      const r = await bob.req(m, u, b);
      expect(r.status, `${m} ${u}`).toBe(404);
    }
    expect((await bob.req('GET', '/v1/projects')).json.projects).toEqual([]);
    const a = await alice.req('GET', `/v1/projects/${pid}/files/App.tsx`);
    expect(a.json.content).not.toContain('hacked'); // and nothing was written
  });
  it('malformed ids are 404, not 500', async () => {
    for (const id of ['x', '../x', '%00', 'not-a-uuid-not-a-uuid-not-a-uuid-123456']) {
      const r = await alice.req('GET', `/v1/projects/${encodeURIComponent(id)}`);
      expect(r.status).toBe(404);
    }
  });
});

describe('local project archives and revision history', () => {
  it('exports a portable archive, imports it as a new project, and lists revision metadata', async () => {
    const exported = await alice.req('GET', `/v1/projects/${pid}/export`);
    expect(exported.status).toBe(200);
    expect(exported.json.format).toBe('gayflo-project');
    expect(exported.json.version).toBe(1);
    expect(exported.json.files.map((file: any) => file.path)).toContain('App.tsx');

    const imported = await alice.req('POST', '/v1/projects/import', {
      ...exported.json,
      name: 'run-log-imported',
    });
    expect(imported.status).toBe(201);
    const importedId = imported.json.project.id as string;

    const revisions = await alice.req('GET', `/v1/projects/${importedId}/revisions`);
    expect(revisions.status).toBe(200);
    expect(revisions.json.revisions[0].summary).toBe('Imported project archive');
  });

  it('does not expose another user\'s archive or revision metadata', async () => {
    expect((await bob.req('GET', `/v1/projects/${pid}/export`)).status).toBe(404);
    expect((await bob.req('GET', `/v1/projects/${pid}/revisions`)).status).toBe(404);
  });

  it('restores a local archive as one new revision', async () => {
    const archive = await alice.req('GET', `/v1/projects/${pid}/export`);
    const changed = await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: 'temporary change' });
    expect(changed.status).toBe(200);
    const restored = await alice.req('PUT', `/v1/projects/${pid}/restore`, { files: archive.json.files });
    expect(restored.status).toBe(200);
    const original = archive.json.files.find((file: any) => file.path === 'App.tsx').content;
    expect((await alice.req('GET', `/v1/projects/${pid}/files/App.tsx`)).json.content).toBe(original);
    const revisions = await alice.req('GET', `/v1/projects/${pid}/revisions`);
    expect(revisions.json.revisions.some((row: any) => row.summary === 'Restored from local backup')).toBe(true);
  });
});

describe('T-02 file paths through the HTTP layer', () => {
  const bad = ['..%2F..%2Fetc%2Fpasswd', '%2e%2e/x.ts', 'a/../../x.ts', '%2Fetc%2Fpasswd.ts', 'a%5Cb.ts', 'x.exe', '%00.ts', 'a%00b.ts', 'e%CC%81.ts', 'a//b.ts'];
  it.each(bad)('rejects write to %s', async (p) => {
    const r = await alice.req('PUT', `/v1/projects/${pid}/files/${p}`, { content: 'x' });
    expect([400, 404], `${p} -> ${r.status}`).toContain(r.status);
    expect(r.status).not.toBe(200);
  });
  it('lists no stray files afterwards', async () => {
    const f = await alice.req('GET', `/v1/projects/${pid}/files`);
    expect(f.json.files.map((x: any) => x.path).sort()).toEqual(['App.tsx', 'theme.ts']);
  });
  it('409 on a case-only clash, and ordinary create works', async () => {
    expect((await alice.req('PUT', `/v1/projects/${pid}/files/app.tsx`, { content: 'x' })).status).toBe(409);
    expect((await alice.req('PUT', `/v1/projects/${pid}/files/screens/Run.tsx`, { content: 'export const a = 1;' })).status).toBe(200);
    expect((await alice.req('POST', `/v1/projects/${pid}/rename`, { from: 'screens/Run.tsx', to: 'screens/Runs.tsx' })).status).toBe(200);
    expect((await alice.req('DELETE', `/v1/projects/${pid}/files/screens/Runs.tsx`)).status).toBe(200);
    expect((await alice.req('GET', `/v1/projects/${pid}/files/screens/Runs.tsx`)).status).toBe(404);
  });
  it('rejects an over-size file', async () => {
    const r = await alice.req('PUT', `/v1/projects/${pid}/files/big.ts`, { content: 'x'.repeat(2 * 1024 * 1024 + 1) });
    expect([400, 413]).toContain(r.status);
  });
  it('does not bump the revision when content is unchanged', async () => {
    const cur = (await alice.req('GET', `/v1/projects/${pid}/files/theme.ts`)).json.content;
    const before = (await alice.req('GET', `/v1/projects/${pid}`)).json.project.headRev;
    const r = await alice.req('PUT', `/v1/projects/${pid}/files/theme.ts`, { content: cur });
    expect(r.json.unchanged).toBe(true);
    expect((await alice.req('GET', `/v1/projects/${pid}`)).json.project.headRev).toBe(before);
  });
});

describe('RF-05/06/09 builds, publish and last-good', () => {
  beforeAll(() => app.builds.whenIdle()); // earlier tests edited files; let their builds settle

  it('first build publishes', async () => {
    const s = (await alice.req('GET', `/v1/projects/${pid}/state`)).json;
    expect(s.status).toBe('ok');
    expect(s.publish?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(s.publish.vendorHash).toBe(app.vendorHash);
  });

  it('an edit builds and publishes a new hash', async () => {
    const before = (await alice.req('GET', `/v1/projects/${pid}/state`)).json.publish.hash;
    await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK });
    await app.builds.whenIdle();
    const s = (await alice.req('GET', `/v1/projects/${pid}/state`)).json;
    expect(s.status).toBe('ok');
    expect(s.publish.hash).not.toBe(before);
    expect(s.publish.rev).toBe(s.rev);
  });

  it('a broken edit reports diagnostics and keeps the last good build published', async () => {
    const good = (await alice.req('GET', `/v1/projects/${pid}/state`)).json.publish;
    await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_BROKEN });
    await app.builds.whenIdle();
    const s = (await alice.req('GET', `/v1/projects/${pid}/state`)).json;
    expect(s.status).toBe('error');
    expect(s.diagnostics[0]).toMatchObject({ file: 'App.tsx', line: 2, severity: 'error' });
    expect(s.publish).toEqual(good); // viewers are unaffected (RF-09)
    await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK });
    await app.builds.whenIdle();
    expect((await alice.req('GET', `/v1/projects/${pid}/state`)).json.status).toBe('ok');
  });

  it('coalesces a burst of saves: far fewer builds than saves, and the final state matches the last save', async () => {
    const countBefore = await buildCount();
    for (let i = 0; i < 25; i++) {
      await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, { content: APP_OK + `// edit ${i}\n` });
    }
    await app.builds.whenIdle();
    const built = (await buildCount()) - countBefore;
    expect(built).toBeLessThan(25);
    expect(built).toBeGreaterThanOrEqual(1);
    const s = (await alice.req('GET', `/v1/projects/${pid}/state`)).json;
    expect(s.status).toBe('ok');
    expect(s.publish.rev).toBe(s.rev); // published == last save
    console.log(`25 saves -> ${built} builds`);
  });

  it('a project that imports a package outside the allow-list fails with a readable diagnostic', async () => {
    const r = await alice.req('POST', '/v1/projects', { name: 'bad-import', template: 'blank' });
    const id = r.json.project.id;
    await alice.req('PUT', `/v1/projects/${id}/files/App.tsx`, { content: `import _ from 'lodash';\nexport default () => _.noop;\n` });
    await app.builds.whenIdle();
    const s = (await alice.req('GET', `/v1/projects/${id}/state`)).json;
    expect(s.status).toBe('error');
    expect(s.diagnostics[0].message).toMatch(/lodash.*isn't supported in web preview/);
  });

  async function buildCount(): Promise<number> {
    const r = await opened.db.execute(sql`select count(*)::int as n from builds`);
    return (r.rows[0] as { n: number }).n;
  }
});

describe('T-01 share links', () => {
  let shareId: string;
  let token: string;
  const internal = async (body: object) => {
    const r = await app.server.inject({ method: 'POST', url: '/internal/share/resolve', headers: { 'x-internal-secret': SECRET }, payload: { ip: '203.0.113.7', ...body } });
    return { status: r.statusCode, json: r.json() };
  };

  it('creates a link; resolves with the current publish; counts views', async () => {
    const r = await alice.req('POST', `/v1/projects/${pid}/shares`, {});
    expect(r.status).toBe(201);
    ({ id: shareId, token } = r.json);
    expect(token.length).toBeGreaterThanOrEqual(22); // 128 bits, base64url
    const res = (await internal({ token, countView: true })).json;
    expect(res.ok).toBe(true);
    expect(res.projectId).toBe(pid);
    expect(res.publish.hash).toMatch(/^[0-9a-f]{64}$/);
    const list = (await alice.req('GET', `/v1/projects/${pid}/shares`)).json.shares;
    expect(list[0]).toMatchObject({ id: shareId, status: 'active', viewCount: 1, hasPassword: false });
    expect(JSON.stringify(list)).not.toContain(token); // the secret is not retrievable after creation
  });

  it('revoked, unknown and malformed tokens are indistinguishable', async () => {
    expect((await alice.req('DELETE', `/v1/projects/${pid}/shares/${shareId}`)).status).toBe(204);
    const revoked = (await internal({ token })).json;
    const unknown = (await internal({ token: 'A'.repeat(22) })).json;
    const malformed = (await internal({ token: 'x' })).json;
    expect(revoked).toEqual({ ok: false });
    expect(unknown).toEqual({ ok: false });
    expect(malformed).toEqual({ ok: false });
  });

  it('expired links stop resolving', async () => {
    const r = await alice.req('POST', `/v1/projects/${pid}/shares`, { expiresInSeconds: 60 });
    expect((await internal({ token: r.json.token })).json.ok).toBe(true);
    // age the link: move its expiry into the past
    await opened.db.update(schema.shareLinks).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.shareLinks.id, r.json.id));
    expect((await internal({ token: r.json.token })).json).toEqual({ ok: false });
  });

  it('password-protected links need the right password', async () => {
    const r = await alice.req('POST', `/v1/projects/${pid}/shares`, { password: 'correct horse' });
    const t = r.json.token;
    const none = (await internal({ token: t })).json;
    expect(none).toMatchObject({ ok: true, needsPassword: true, passwordOk: false, publish: null, state: null });
    expect((await internal({ token: t, password: 'wrong' })).json.passwordOk).toBe(false);
    const right = (await internal({ token: t, password: 'correct horse' })).json;
    expect(right.passwordOk).toBe(true);
    expect(right.publish.hash).toBeTruthy();
  });

  it('another user cannot revoke my link', async () => {
    const r = await alice.req('POST', `/v1/projects/${pid}/shares`, {});
    expect((await bob.req('DELETE', `/v1/projects/${pid}/shares/${r.json.id}`)).status).toBe(404);
    expect((await internal({ token: r.json.token })).json.ok).toBe(true);
  });

  it('the internal endpoint refuses callers without the shared secret', async () => {
    const r = await app.server.inject({ method: 'POST', url: '/internal/share/resolve', payload: { token, ip: '1.1.1.1' } });
    expect(r.statusCode).toBe(403);
    const r2 = await app.server.inject({ method: 'POST', url: '/internal/share/resolve', headers: { 'x-internal-secret': 'nope' }, payload: { token, ip: '1.1.1.1' } });
    expect(r2.statusCode).toBe(403);
  });

  it('guessing is rate limited per client address', async () => {
    let limited = 0;
    for (let i = 0; i < 70; i++) {
      const r = await app.server.inject({ method: 'POST', url: '/internal/share/resolve', headers: { 'x-internal-secret': SECRET }, payload: { token: 'G'.repeat(22), ip: '198.51.100.9' } });
      if (r.statusCode === 429) limited++;
    }
    expect(limited).toBeGreaterThan(0);
  });

  it('deleting a project revokes its links', async () => {
    const p = await alice.req('POST', '/v1/projects', { name: 'to-delete', template: 'blank' });
    const s = await alice.req('POST', `/v1/projects/${p.json.project.id}/shares`, {});
    expect((await internal({ token: s.json.token })).json.ok).toBe(true);
    expect((await alice.req('DELETE', `/v1/projects/${p.json.project.id}`)).status).toBe(204);
    expect((await internal({ token: s.json.token })).json).toEqual({ ok: false });
  });
});

describe('headers', () => {
  it('API responses are not cacheable and not sniffable', async () => {
    const r = await alice.req('GET', '/v1/projects');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });
  it('errors never leak internals', async () => {
    const r = await alice.req('PUT', `/v1/projects/${pid}/files/App.tsx`, 'not json' as unknown as object, { 'content-type': 'application/json' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.json)).not.toMatch(/at \w+|node_modules|\.ts:/);
  });
});

