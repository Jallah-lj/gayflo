import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LOGS, SCOPES, TOKEN, sha256Hex, type Scope } from '@gayflo/core';
import { eq, openDb, schema, sql, type OpenedDb } from '@gayflo/db';
import type { App } from '../src/app.ts';
import { login, testApp, type Client } from './helpers.ts';

let app: App;
let opened: OpenedDb;
let alice: Client;
let bob: Client;
let pA: string; // alice's project the restricted tokens are given
let pB: string; // alice's other project
let pBob: string;

const EDITOR: Scope[] = ['project:read', 'project:write', 'preview:trigger', 'logs:read'];

async function mint(over: Record<string, unknown> = {}, who: Client = alice) {
  const r = await who.req('POST', '/v1/tokens', { name: 'test token', scopes: EDITOR, projectIds: [pA], ...over });
  if (r.status !== 201) throw new Error(`mint failed ${r.status} ${JSON.stringify(r.json)}`);
  return { secret: r.json.secret as string, id: r.json.token.id as string, json: r.json };
}
let ipN = 1;
async function as(secret: string, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await app.server.inject({
    method: method as 'GET', url, remoteAddress: `10.77.0.${ipN++ % 250}`, headers: { authorization: `Bearer ${secret}`, ...headers },
    payload: body === undefined ? undefined : (body as object),
  });
  let json: any = null;
  try { json = r.json(); } catch { /* none */ }
  return { status: r.statusCode, json, headers: r.headers };
}

beforeAll(async () => {
  opened = await openDb(null);
  app = await testApp({}, { db: opened });
  alice = await login(app, 'alice@tokens.test');
  bob = await login(app, 'bob@tokens.test');
  pA = (await alice.req('POST', '/v1/projects', { name: 'proj-a', template: 'blank' })).json.project.id;
  pB = (await alice.req('POST', '/v1/projects', { name: 'proj-b', template: 'blank' })).json.project.id;
  pBob = (await bob.req('POST', '/v1/projects', { name: 'bobs-app', template: 'blank' })).json.project.id;
  await app.builds.whenIdle();
}, 90_000);
// Each test mints its own tokens; clear them between tests so the per-person limit (25) only matters in the test about it.
afterEach(async () => {
  await opened.db.update(schema.apiTokens).set({ revokedAt: new Date() }).where(sql`${schema.apiTokens.revokedAt} is null and ${schema.apiTokens.userId} not in (select id from users where email = 'carol@tokens.test')`);
});
afterAll(async () => {
  await app.builds.whenIdle();
  await app.close();
  await opened.close();
});

describe('creating tokens', () => {
  it('shows the secret once, stores only a hash, and never lists it again', async () => {
    const t = await mint({ name: 'Claude Code' });
    expect(t.secret).toMatch(/^gfl_[A-Za-z0-9_-]{32}$/);
    const rows = await opened.db.select().from(schema.apiTokens).where(eq(schema.apiTokens.id, t.id));
    expect(rows[0]!.tokenHash).toBe(sha256Hex(t.secret));
    expect(JSON.stringify(rows)).not.toContain(t.secret);
    const list = await alice.req('GET', '/v1/tokens');
    expect(JSON.stringify(list.json)).not.toContain(t.secret);
    expect(JSON.stringify(list.json)).not.toContain(sha256Hex(t.secret));
    const mine = list.json.tokens.find((x: any) => x.id === t.id);
    expect(mine).toMatchObject({ name: 'Claude Code', status: 'active', allProjects: false, scopes: [...EDITOR].sort() });
    expect(mine.projects).toEqual([{ id: pA, name: 'proj-a' }]);
    expect(mine.prefix).toBe(t.secret.slice(0, 10));
  });

  it('defaults to 7 days, caps at 90, and refuses anything else', async () => {
    const a = await mint();
    const days = (new Date(a.json.token.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThan(7.01);
    expect((await alice.req('POST', '/v1/tokens', { name: 'x', scopes: EDITOR, projectIds: [pA], expiresInDays: 91 })).status).toBe(400);
    expect((await alice.req('POST', '/v1/tokens', { name: 'x', scopes: EDITOR, projectIds: [pA], expiresInDays: 90 })).status).toBe(201);
  });

  it('needs an explicit choice of projects and refuses projects that are not yours', async () => {
    expect((await alice.req('POST', '/v1/tokens', { name: 'x', scopes: EDITOR })).status).toBe(400);
    expect((await alice.req('POST', '/v1/tokens', { name: 'x', scopes: EDITOR, allProjects: true, projectIds: [pA] })).status).toBe(400);
    const stranger = await alice.req('POST', '/v1/tokens', { name: 'x', scopes: EDITOR, projectIds: [pBob] });
    expect(stranger.status).toBe(400);
    expect(stranger.json.error.code).toBe('bad_project');
    expect((await alice.req('POST', '/v1/tokens', { name: 'x', scopes: EDITOR, allProjects: true })).status).toBe(201);
  });

  it('rejects unknown scopes and an empty scope list', async () => {
    for (const scopes of [[], ['account:admin'], ['project:read', 'tokens:create']]) {
      expect((await alice.req('POST', '/v1/tokens', { name: 'x', scopes, projectIds: [pA] })).status, JSON.stringify(scopes)).toBe(400);
    }
  });

  it('limits how many tokens one person can hold', async () => {
    const carol = await login(app, 'carol@tokens.test');
    const p = (await carol.req('POST', '/v1/projects', { name: 'carols', template: 'blank' })).json.project.id;
    for (let i = 0; i < TOKEN.maxActivePerUser; i++) expect((await carol.req('POST', '/v1/tokens', { name: `t${i}`, scopes: ['project:read'], projectIds: [p] })).status).toBe(201);
    const over = await carol.req('POST', '/v1/tokens', { name: 'one too many', scopes: ['project:read'], projectIds: [p] });
    expect(over.status).toBe(409);
    expect(over.json.error.code).toBe('too_many_tokens');
  });

  it('a person cannot see or revoke another person\'s tokens', async () => {
    const t = await mint();
    expect((await bob.req('GET', '/v1/tokens')).json.tokens.find((x: any) => x.id === t.id)).toBeUndefined();
    expect((await bob.req('DELETE', `/v1/tokens/${t.id}`)).status).toBe(404);
    expect((await as(t.secret, 'GET', `/v1/projects/${pA}`)).status).toBe(200);
  });
});

describe('what a token can never do (G3, T-30, T-34)', () => {
  it('with EVERY scope and all projects, still cannot reach any person-only endpoint', async () => {
    const t = await mint({ scopes: [...SCOPES], projectIds: [], allProjects: true });
    const probes: [string, string, unknown?][] = [
      ['GET', '/v1/me'], ['GET', '/v1/tokens'], ['POST', '/v1/tokens', { name: 'minted by a token', scopes: ['project:read'], allProjects: true }],
      ['DELETE', `/v1/tokens/${t.id}`], ['POST', '/v1/projects', { name: 'sneaky', template: 'blank' }], ['DELETE', `/v1/projects/${pA}`],
      ['POST', `/v1/projects/${pA}/stage`], ['POST', `/v1/projects/${pA}/ws-ticket`], ['GET', '/v1/activity'],
      ['POST', `/v1/projects/${pA}/logs`, { events: [] }], ['GET', `/v1/projects/${pA}/logs/status`], ['DELETE', `/v1/projects/${pA}/logs`],
      ['POST', `/v1/projects/${pA}/changes/01a2510c-144f-70b8-9b6f-538f5ee6b34f/revert`], ['POST', '/v1/auth/logout'],
    ];
    for (const [m, u, b] of probes) {
      const r = await as(t.secret, m, u, b);
      expect(r.status, `${m} ${u}`).toBe(403);
      expect(r.json.error.code, `${m} ${u}`).toBe('token_not_allowed');
    }
    // and nothing was minted, no project was created or deleted
    expect((await alice.req('GET', '/v1/tokens')).json.tokens.some((x: any) => x.name === 'minted by a token')).toBe(false);
    expect((await alice.req('GET', '/v1/projects')).json.projects.some((p: any) => p.name === 'sneaky')).toBe(false);
    expect((await alice.req('GET', `/v1/projects/${pA}`)).status).toBe(200);
  });

  it('cannot set a share password, and share links from a token are short', async () => {
    const t = await mint({ scopes: ['project:read', 'share:manage'] });
    const pw = await as(t.secret, 'POST', `/v1/projects/${pA}/shares`, { password: 'hunter22', expiresInSeconds: 3600 });
    expect(pw.status).toBe(403);
    const def = await as(t.secret, 'POST', `/v1/projects/${pA}/shares`, {});
    expect(def.status).toBe(201);
    expect(def.json.url).toBe(`http://preview.test/s/${def.json.token}`);
    const shareRow = (await opened.db.select().from(schema.shareLinks).where(eq(schema.shareLinks.id, def.json.id)))[0]!;
    const secs = (shareRow.expiresAt!.getTime() - Date.now()) / 1000;
    expect(secs).toBeGreaterThan(TOKEN.shareDefaultSeconds - 5);
    expect(secs).toBeLessThanOrEqual(TOKEN.shareDefaultSeconds + 1);
    const long = await as(t.secret, 'POST', `/v1/projects/${pA}/shares`, { expiresInSeconds: 90 * 24 * 3600 });
    const longRow = (await opened.db.select().from(schema.shareLinks).where(eq(schema.shareLinks.id, long.json.id)))[0]!;
    expect((longRow.expiresAt!.getTime() - Date.now()) / 1000).toBeLessThanOrEqual(TOKEN.shareMaxSeconds + 1);
    expect(shareRow.passwordHash).toBeNull();
    // without the scope there is no sharing at all
    const noShare = await mint({ scopes: EDITOR });
    expect((await as(noShare.secret, 'POST', `/v1/projects/${pA}/shares`, {})).json.error.code).toBe('insufficient_scope');
  });

  it('a bad bearer is a 401 even when a valid session cookie is also sent (no quiet fallback)', async () => {
    const r = await app.server.inject({ method: 'GET', url: '/v1/projects', headers: { authorization: 'Bearer gfl_notarealtokennotarealtoken123456', cookie: alice.cookie } });
    expect(r.statusCode).toBe(401);
    expect(r.headers['www-authenticate']).toMatch(/Bearer/);
    const mixed = await app.server.inject({ method: 'GET', url: '/v1/projects', headers: { authorization: 'Basic abc', cookie: alice.cookie } });
    expect(mixed.statusCode).toBe(401);
  });
});

describe('scopes and project restriction over HTTP', () => {
  it('each scope opens exactly its own doors', async () => {
    const reviewer = await mint({ scopes: ['project:read', 'logs:read'] });
    expect((await as(reviewer.secret, 'GET', `/v1/projects/${pA}/files`)).status).toBe(200);
    const w = await as(reviewer.secret, 'PUT', `/v1/projects/${pA}/files/notes.md`, { content: 'hi' });
    expect(w.status).toBe(403);
    expect(w.json.error.code).toBe('insufficient_scope');
    expect(w.json.error.message).toContain('project:write');
    expect((await as(reviewer.secret, 'POST', `/v1/projects/${pA}/builds`)).json.error.message).toContain('preview:trigger');

    const writer = await mint({ scopes: ['project:read', 'project:write'] });
    expect((await as(writer.secret, 'PUT', `/v1/projects/${pA}/files/scope-check.md`, { content: 'hi' })).status).toBe(200);
    const del = await as(writer.secret, 'DELETE', `/v1/projects/${pA}/files/scope-check.md`);
    expect(del.status).toBe(403);
    expect(del.json.error.message).toContain('project:delete');

    const deleter = await mint({ scopes: ['project:read', 'project:delete'] });
    expect((await as(deleter.secret, 'DELETE', `/v1/projects/${pA}/files/scope-check.md`)).status).toBe(200);
    expect((await as(deleter.secret, 'PUT', `/v1/projects/${pA}/files/x.md`, { content: 'x' })).status).toBe(403);

    const builder = await mint({ scopes: ['preview:trigger'] });
    expect((await as(builder.secret, 'POST', `/v1/projects/${pA}/builds`)).status).toBe(202);
    expect((await as(builder.secret, 'GET', `/v1/projects/${pA}/state`)).status).toBe(200); // build.read accepts preview:trigger
    expect((await as(builder.secret, 'GET', `/v1/projects/${pA}/files`)).status).toBe(403);

    const noLogs = await mint({ scopes: ['project:read'] });
    expect((await as(noLogs.secret, 'GET', `/v1/projects/${pA}/logs`)).json.error.code).toBe('insufficient_scope');
  });

  it('a project outside the token is "not found", exactly like one that does not exist', async () => {
    const t = await mint({ scopes: [...EDITOR] });
    const other = await as(t.secret, 'GET', `/v1/projects/${pB}`);
    const ghost = await as(t.secret, 'GET', '/v1/projects/01a2510c-144f-70b8-9b6f-538f5ee6b34f');
    const bobs = await as(t.secret, 'GET', `/v1/projects/${pBob}`);
    for (const r of [other, ghost, bobs]) {
      expect(r.status).toBe(404);
      expect(r.json.error.message).toBe('Project not found');
    }
    // even an action it has no scope for does not reveal that the project exists
    expect((await as(t.secret, 'DELETE', `/v1/projects/${pB}/files/App.tsx`)).status).toBe(404);
    const list = await as(t.secret, 'GET', '/v1/projects');
    expect(list.json.projects.map((p: any) => p.id)).toEqual([pA]);
  });

  it('"all projects" sees all of the owner\'s projects and still none of anyone else\'s', async () => {
    const t = await mint({ projectIds: [], allProjects: true });
    const list = await as(t.secret, 'GET', '/v1/projects');
    expect(list.json.projects.map((p: any) => p.id).sort()).toEqual([pA, pB].sort());
    expect((await as(t.secret, 'GET', `/v1/projects/${pBob}`)).status).toBe(404);
  });

  it('answers who it is, and only to a token', async () => {
    const t = await mint({ name: 'who am i' });
    const me = await as(t.secret, 'GET', '/v1/token');
    expect(me.status).toBe(200);
    expect(me.json.token).toMatchObject({ name: 'who am i', status: 'active', allProjects: false });
    expect(me.json.user.email).toBe('alice@tokens.test');
    expect(JSON.stringify(me.json)).not.toContain(t.secret);
    expect((await alice.req('GET', '/v1/token')).json.error.code).toBe('token_required');
  });

  it('gives a person link without any secret in it', async () => {
    const t = await mint();
    const l = await as(t.secret, 'GET', `/v1/projects/${pA}/links`);
    expect(l.json.editorUrl).toBe(`http://app.test/projects/${pA}`);
    expect(l.json.previewOrigin).toBe('http://preview.test');
  });
});

describe('revoke, expiry, rate limit (T-32, T-33, M3: revoke takes effect within 5 s)', () => {
  it('revoking takes effect on the very next request, well inside 5 seconds', async () => {
    const t = await mint();
    expect((await as(t.secret, 'GET', `/v1/projects/${pA}`)).status).toBe(200);
    const t0 = Date.now();
    expect((await alice.req('DELETE', `/v1/tokens/${t.id}`)).status).toBe(204);
    const after = await as(t.secret, 'GET', `/v1/projects/${pA}`);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(after.status).toBe(401);
    expect(after.json.error.code).toBe('invalid_token');
    // every kind of request, not just reads
    expect((await as(t.secret, 'PUT', `/v1/projects/${pA}/files/after-revoke.md`, { content: 'x' })).status).toBe(401);
    expect((await as(t.secret, 'GET', '/v1/token')).status).toBe(401);
    const row = (await alice.req('GET', '/v1/tokens')).json.tokens.find((x: any) => x.id === t.id);
    expect(row.status).toBe('revoked');
    // a revoked token cannot be revoked again
    expect((await alice.req('DELETE', `/v1/tokens/${t.id}`)).status).toBe(404);
  });

  it('stops working at its expiry time', async () => {
    const t = await mint();
    expect((await as(t.secret, 'GET', '/v1/token')).status).toBe(200);
    await opened.db.update(schema.apiTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.apiTokens.id, t.id));
    expect((await as(t.secret, 'GET', '/v1/token')).status).toBe(401);
    expect((await alice.req('GET', '/v1/tokens')).json.tokens.find((x: any) => x.id === t.id).status).toBe('expired');
  });

  it('stops working when its owner is suspended', async () => {
    const dave = await login(app, 'dave@tokens.test');
    const p = (await dave.req('POST', '/v1/projects', { name: 'daves', template: 'blank' })).json.project.id;
    const t = await mint({ projectIds: [p] }, dave);
    expect((await as(t.secret, 'GET', '/v1/token')).status).toBe(200);
    await opened.db.update(schema.users).set({ status: 'suspended' }).where(eq(schema.users.email, 'dave@tokens.test'));
    expect((await as(t.secret, 'GET', '/v1/token')).status).toBe(401);
  });

  it('a token can switch itself off, and that is all it can do to tokens', async () => {
    const t = await mint();
    expect((await as(t.secret, 'DELETE', '/v1/token')).status).toBe(204);
    expect((await as(t.secret, 'GET', '/v1/token')).status).toBe(401);
  });

  it('slows a looping agent to 60 changes a minute, says so, and records it', async () => {
    const t = await mint({ scopes: ['project:read', 'project:write'] });
    let ok = 0;
    let limited: Awaited<ReturnType<typeof as>> | null = null;
    for (let i = 0; i < TOKEN.writesPerMinute + 3; i++) {
      const r = await as(t.secret, 'PUT', `/v1/projects/${pA}/files/loop.md`, { content: 'same every time' });
      if (r.status === 200) ok++;
      else if (r.status === 429) limited ??= r;
    }
    expect(ok).toBe(TOKEN.writesPerMinute);
    expect(limited!.json.error.code).toBe('rate_limited');
    expect(limited!.headers['retry-after']).toBe('60');
    expect(limited!.json.error.message).toContain('60 changes a minute');
    // reads are a separate budget and still work
    expect((await as(t.secret, 'GET', `/v1/projects/${pA}/files`)).status).toBe(200);
    const act = (await alice.req('GET', '/v1/activity')).json.activity;
    expect(act.some((e: any) => e.action === 'token.rate_limited' && e.tokenId === t.id)).toBe(true);
  });
});

describe('every token change is recorded and can be reverted (RF-23)', () => {
  const file = (n: string) => `/v1/projects/${pA}/files/${n}`;
  const changeFor = async (path: string, action: string) => {
    const act = (await alice.req('GET', `/v1/activity?projectId=${pA}&limit=200`)).json.activity;
    const c = act.find((e: any) => e.kind === 'change' && e.path === path && e.action === action && !e.reverted);
    if (!c) throw new Error(`no ${action} change for ${path}`);
    return c;
  };

  it('shows who did what, and reverts an edit to the previous content', async () => {
    await alice.req('PUT', file('revert-edit.md'), { content: 'by a person' });
    const t = await mint({ name: 'Cursor', scopes: [...EDITOR, 'project:delete'] });
    await as(t.secret, 'PUT', file('revert-edit.md'), { content: 'by the agent' });
    const c = await changeFor('revert-edit.md', 'file.write');
    expect(c).toMatchObject({ tokenName: 'Cursor', projectName: 'proj-a', summary: 'Edited revert-edit.md', revertable: true });
    expect(JSON.stringify(c)).not.toContain('by the agent'); // the list never carries file contents
    expect((await alice.req('POST', `/v1/projects/${pA}/changes/${c.changeId}/revert`)).status).toBe(200);
    expect((await alice.req('GET', file('revert-edit.md'))).json.content).toBe('by a person');
    // the revert itself is on the list, and the change is marked reverted and cannot be reverted twice
    const again = await alice.req('POST', `/v1/projects/${pA}/changes/${c.changeId}/revert`);
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('already_reverted');
    const act = (await alice.req('GET', `/v1/activity?projectId=${pA}`)).json.activity;
    expect(act.some((e: any) => e.action === 'change.revert')).toBe(true);
  });

  it('reverting a created file deletes it; reverting a delete brings it back; reverting a rename moves it back', async () => {
    const t = await mint({ name: 'Codex', scopes: [...EDITOR, 'project:delete'] });
    await as(t.secret, 'PUT', file('made-by-agent.md'), { content: 'new file' });
    await alice.req('POST', `/v1/projects/${pA}/changes/${(await changeFor('made-by-agent.md', 'file.write')).changeId}/revert`);
    expect((await alice.req('GET', file('made-by-agent.md'))).status).toBe(404);

    await alice.req('PUT', file('doomed.md'), { content: 'precious' });
    expect((await as(t.secret, 'DELETE', file('doomed.md'))).status).toBe(200);
    expect((await alice.req('GET', file('doomed.md'))).status).toBe(404);
    expect((await alice.req('POST', `/v1/projects/${pA}/changes/${(await changeFor('doomed.md', 'file.delete')).changeId}/revert`)).status).toBe(200);
    expect((await alice.req('GET', file('doomed.md'))).json.content).toBe('precious');

    await alice.req('PUT', file('old-name.md'), { content: 'moving' });
    expect((await as(t.secret, 'POST', `/v1/projects/${pA}/rename`, { from: 'old-name.md', to: 'new-name.md' })).status).toBe(200);
    expect((await alice.req('POST', `/v1/projects/${pA}/changes/${(await changeFor('old-name.md', 'file.rename')).changeId}/revert`)).status).toBe(200);
    expect((await alice.req('GET', file('old-name.md'))).json.content).toBe('moving');
    expect((await alice.req('GET', file('new-name.md'))).status).toBe(404);
  });

  it('refuses to revert over a newer edit instead of losing it', async () => {
    const t = await mint({ scopes: EDITOR });
    await alice.req('PUT', file('contested.md'), { content: 'v1' });
    await as(t.secret, 'PUT', file('contested.md'), { content: 'v2 by agent' });
    await alice.req('PUT', file('contested.md'), { content: 'v3 by the person afterwards' });
    const r = await alice.req('POST', `/v1/projects/${pA}/changes/${(await changeFor('contested.md', 'file.write')).changeId}/revert`);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('changed_since');
    expect((await alice.req('GET', file('contested.md'))).json.content).toBe('v3 by the person afterwards');
  });

  it('only the project owner can revert, and only within that project', async () => {
    const t = await mint({ scopes: EDITOR });
    await as(t.secret, 'PUT', file('owner-only.md'), { content: 'x' });
    const c = await changeFor('owner-only.md', 'file.write');
    expect((await bob.req('POST', `/v1/projects/${pA}/changes/${c.changeId}/revert`)).status).toBe(404);
    expect((await alice.req('POST', `/v1/projects/${pB}/changes/${c.changeId}/revert`)).status).toBe(404);
    expect((await as(t.secret, 'POST', `/v1/projects/${pA}/changes/${c.changeId}/revert`)).status).toBe(403);
  });

  it('keeps no file contents in the audit trail, and a person\'s own edits are not recorded as token changes', async () => {
    await alice.req('PUT', file('mine.md'), { content: 'my own edit SECRET-CONTENT-MARKER' });
    const rows = await opened.db.select().from(schema.auditEvents);
    expect(JSON.stringify(rows)).not.toContain('SECRET-CONTENT-MARKER');
    const act = (await alice.req('GET', `/v1/activity?projectId=${pA}&limit=200`)).json.activity;
    expect(act.some((e: any) => e.path === 'mine.md')).toBe(false);
  });

  it('attributes a person\'s own actions to the person, not to the key they concern', async () => {
    const t = await mint({ name: 'victim of a revoke' });
    await alice.req('DELETE', `/v1/tokens/${t.id}`);
    const act = (await alice.req('GET', '/v1/activity?limit=200')).json.activity;
    const row = act.find((e: any) => e.action === 'token.revoke' && e.tokenId === t.id);
    expect(row).toBeTruthy();
    expect(row.tokenName).toBeNull();
  });

  it('records the build trigger, with the token that did it', async () => {
    const t = await mint({ name: 'builder bot', scopes: ['preview:trigger'] });
    await as(t.secret, 'POST', `/v1/projects/${pA}/builds`);
    const act = (await alice.req('GET', `/v1/activity?projectId=${pA}`)).json.activity;
    expect(act.some((e: any) => e.action === 'build.trigger' && e.tokenName === 'builder bot')).toBe(true);
  });
});

describe('logs for agents (ADR-033): collected only while a token needs them', () => {
  const NET = { k: 'net', id: 1, ts: Date.now(), via: 'fetch', method: 'get', url: 'https://api.example.com/x', status: 200, statusText: 'OK', durationMs: 12,
    reqHeaders: [['Authorization', 'Bearer SECRET-VALUE'], ['accept', 'json']], resHeaders: [['Set-Cookie', 'sid=SECRET-COOKIE']], reqSize: 0, resSize: 5, reqBody: null, resBody: 'hello', error: null };
  const logsUrl = (p: string, q = '') => `/v1/projects/${p}/logs${q}`;

  it('uploads nothing while no active token can read logs, and starts when one can', async () => {
    const lonely = await login(app, 'erin@tokens.test');
    const p = (await lonely.req('POST', '/v1/projects', { name: 'erins', template: 'blank' })).json.project.id;
    expect((await lonely.req('GET', logsUrl(p) + '/status')).json).toEqual({ collecting: false });
    const none = await lonely.req('POST', logsUrl(p), { events: [{ k: 'console', level: 'log', text: 'nobody asked', ts: 1 }] });
    expect(none.json).toEqual({ accepted: 0, collecting: false });
    expect(await opened.db.select().from(schema.previewLogs).where(eq(schema.previewLogs.projectId, p))).toHaveLength(0);

    const t = await mint({ projectIds: [p], scopes: ['project:read'] }, lonely); // no logs scope: still nothing
    expect((await lonely.req('GET', logsUrl(p) + '/status')).json.collecting).toBe(false);
    const withLogs = await mint({ projectIds: [p], scopes: ['logs:read'] }, lonely);
    expect((await lonely.req('GET', logsUrl(p) + '/status')).json.collecting).toBe(true);
    expect((await lonely.req('POST', logsUrl(p), { events: [{ k: 'console', level: 'log', text: 'now somebody asked', ts: 1 }] })).json).toEqual({ accepted: 1, collecting: true });

    // revoking the last reader switches collection off again
    await lonely.req('DELETE', `/v1/tokens/${withLogs.id}`);
    expect((await lonely.req('GET', logsUrl(p) + '/status')).json.collecting).toBe(false);
    void t;
  });

  it('a token restricted to another project does not make this one collect', async () => {
    const only = await login(app, 'frank@tokens.test');
    const p1 = (await only.req('POST', '/v1/projects', { name: 'franks-1', template: 'blank' })).json.project.id;
    const p2 = (await only.req('POST', '/v1/projects', { name: 'franks-2', template: 'blank' })).json.project.id;
    await mint({ projectIds: [p1], scopes: ['logs:read'] }, only);
    expect((await only.req('GET', logsUrl(p1) + '/status')).json.collecting).toBe(true);
    expect((await only.req('GET', logsUrl(p2) + '/status')).json.collecting).toBe(false);
  });

  it('sanitises on the server: credentials redacted by name, unknown kinds dropped, strings capped', async () => {
    const t = await mint({ scopes: ['logs:read'] });
    await alice.req('DELETE', logsUrl(pA));
    const r = await alice.req('POST', logsUrl(pA), {
      events: [NET, { k: 'evil', text: 'drop me' }, { k: 'console', level: 'bogus', text: 'x'.repeat(9000), ts: 5 }, 'not an object', null],
    });
    expect(r.json.accepted).toBe(2);
    const read = await as(t.secret, 'GET', logsUrl(pA));
    const text = JSON.stringify(read.json);
    expect(text).not.toContain('SECRET-VALUE');
    expect(text).not.toContain('SECRET-COOKIE');
    expect(text).toContain('[redacted]');
    const con = read.json.events.find((e: any) => e.kind === 'console');
    expect(con.event.level).toBe('log');
    expect(con.event.text.length).toBeLessThan(4100);
    expect(read.json.retentionHours).toBe(24);
    expect(read.json.note).toMatch(/open in the Gayflo workbench/);
  });

  it('filters by kind, pages with "after", and can read the latest N', async () => {
    const t = await mint({ scopes: ['logs:read'] });
    await alice.req('DELETE', logsUrl(pA));
    await alice.req('POST', logsUrl(pA), { events: Array.from({ length: 7 }, (_, i) => ({ k: 'console', level: 'info', text: `line ${i}`, ts: i })).concat([{ ...NET, id: 9 } as never]) });
    const net = await as(t.secret, 'GET', logsUrl(pA, '?kind=network'));
    expect(net.json.events).toHaveLength(1);
    const first = await as(t.secret, 'GET', logsUrl(pA, '?kind=console&limit=3'));
    expect(first.json.events.map((e: any) => e.event.text)).toEqual(['line 0', 'line 1', 'line 2']);
    const next = await as(t.secret, 'GET', logsUrl(pA, `?kind=console&after=${first.json.next}&limit=100`));
    expect(next.json.events.map((e: any) => e.event.text)).toEqual(['line 3', 'line 4', 'line 5', 'line 6']);
    const tail = await as(t.secret, 'GET', logsUrl(pA, '?kind=console&tail=2'));
    expect(tail.json.events.map((e: any) => e.event.text)).toEqual(['line 5', 'line 6']);
    expect((await as(t.secret, 'GET', logsUrl(pA, '?limit=9999'))).status).toBe(400);
  });

  it('keeps a bounded ring and forgets after 24 hours', async () => {
    const t = await mint({ scopes: ['logs:read'] });
    await alice.req('DELETE', logsUrl(pA));
    for (let i = 0; i < 11; i++) {
      await alice.req('POST', logsUrl(pA), { events: Array.from({ length: 200 }, (_, j) => ({ k: 'console', level: 'log', text: `n${i * 200 + j}`, ts: 1 })) });
    }
    const [{ n }] = ( await opened.db.select({ n: sql<number>`count(*)::int` }).from(schema.previewLogs).where(eq(schema.previewLogs.projectId, pA))) as [{ n: number }];
    expect(n).toBeLessThanOrEqual(LOGS.consoleCap + 200); // pruned on a short timer, so it may briefly overshoot by one batch
    const tail = await as(t.secret, 'GET', logsUrl(pA, '?tail=1'));
    expect(tail.json.events[0].event.text).toBe('n2199'); // the newest survive
    const [{ n: after }] = ( await opened.db.select({ n: sql<number>`count(*)::int` }).from(schema.previewLogs).where(eq(schema.previewLogs.projectId, pA))) as [{ n: number }];
    expect(after).toBeLessThanOrEqual(LOGS.consoleCap);
    await opened.db.execute(sql`update preview_logs set created_at = now() - interval '25 hours' where project_id = ${pA}`);
    expect((await as(t.secret, 'GET', logsUrl(pA))).json.events).toHaveLength(0);
  });

  it('only people upload, only the owner or a logs token reads, and logs are per project', async () => {
    const t = await mint({ scopes: ['logs:read'] });
    expect((await bob.req('GET', logsUrl(pA))).status).toBe(404);
    expect((await bob.req('POST', logsUrl(pA), { events: [] })).status).toBe(404);
    expect((await as(t.secret, 'GET', logsUrl(pB))).status).toBe(404);
    expect((await as(t.secret, 'POST', logsUrl(pA), { events: [] })).status).toBe(403);
    expect((await alice.req('GET', logsUrl(pA))).status).toBe(200);
  });

  it('refuses oversized batches', async () => {
    await mint({ scopes: ['logs:read'] });
    const big = await alice.req('POST', logsUrl(pA), { events: Array.from({ length: 201 }, () => ({ k: 'console', text: 'x' })) });
    expect(big.status).toBe(400);
  });
});
