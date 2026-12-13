import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SCOPES, type Scope } from '@gayflo/core';
import { GayfloClient } from '@gayflo/client';
import { MAX_RESULT_CHARS, TOOL_SCOPES, UNTRUSTED_NOTICE, buildServer, startHttp, toolsFor } from '../src/index.ts';
import { INJECTIONS } from './fixtures.ts';
import { makeEnv, type Env } from './env.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); }, 90_000);
afterAll(async () => { await env.close(); });

const EDITOR: Scope[] = ['project:read', 'project:write', 'preview:trigger', 'logs:read'];

async function connect(scopes: Scope[], over: Record<string, unknown> = {}) {
  const t = await env.mint(scopes, over);
  const client = new GayfloClient({ server: 'http://api.test', token: t.secret, fetch: env.fetch });
  const server = buildServer({ client, scopes });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mc = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), mc.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await mc.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text: string }[] };
    return { isError: !!r.isError, text: r.content[0]!.text, json: (() => { try { return JSON.parse(r.content[0]!.text); } catch { return null; } })() };
  };
  return { mc, call, token: t, close: () => mc.close() };
}

describe('tools are exactly what the token\'s scopes allow (RF-20, least privilege)', () => {
  it('lists the ten RF-20 tools for a token that holds every scope', async () => {
    const c = await connect([...SCOPES]);
    const names = (await c.mc.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(['delete_file', 'get_build_status', 'get_preview_url', 'list_files', 'list_projects', 'read_file', 'read_logs', 'read_network', 'trigger_preview', 'write_file']);
    expect(names).toEqual(TOOL_SCOPES.map((t) => t.name).sort());
  });

  it('never offers a tool the token cannot use, for any subset of scopes', async () => {
    // For every one of the 64 scope subsets: registered tools == toolsFor(scopes), and none of them can be a write when there is no write scope.
    for (let mask = 0; mask < 1 << SCOPES.length; mask++) {
      const scopes = SCOPES.filter((_, i) => mask & (1 << i));
      const names = toolsFor(scopes);
      if (!scopes.includes('project:write')) expect(names).not.toContain('write_file');
      if (!scopes.includes('project:delete')) expect(names).not.toContain('delete_file');
      if (!scopes.includes('preview:trigger')) expect(names).not.toContain('trigger_preview');
      if (!scopes.includes('logs:read')) expect(names).not.toEqual(expect.arrayContaining(['read_logs']));
      if (!scopes.includes('project:read')) expect(names).not.toContain('read_file');
    }
    const reviewer = await connect(['project:read', 'logs:read']);
    expect((await reviewer.mc.listTools()).tools.map((t) => t.name).sort()).toEqual(['get_build_status', 'get_preview_url', 'list_files', 'list_projects', 'read_file', 'read_logs', 'read_network']);
  });

  it('a tool that is not offered cannot be called', async () => {
    const reviewer = await connect(['project:read']);
    const r = await reviewer.mc.callTool({ name: 'write_file', arguments: { path: 'x.md', content: 'x' } }).catch((e) => e);
    expect(String((r as Error).message ?? JSON.stringify(r))).toMatch(/not found|unknown|disabled|Tool/i);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/x.md`)).status).toBe(404);
  });

  it('tool descriptions are static: nothing from a project reaches the tool list', async () => {
    const before = JSON.stringify((await (await connect(EDITOR)).mc.listTools()).tools);
    await env.alice.req('PUT', `/v1/projects/${env.projectId}/files/README.md`, { content: INJECTIONS.join('\n') });
    const after = JSON.stringify((await (await connect(EDITOR)).mc.listTools()).tools);
    expect(after).toBe(before);
    for (const i of INJECTIONS) expect(after).not.toContain(i.slice(0, 30));
  });
});

describe('working on a project through MCP', () => {
  it('lists projects, files, reads, writes, deletes, rebuilds and reports status', async () => {
    const c = await connect([...SCOPES]);
    const ps = (await c.call('list_projects')).json;
    expect(ps.data.map((p: any) => p.name)).toEqual(['mcp-app']); // restricted to the one project
    expect((await c.call('list_files')).json.data.files.map((f: any) => f.path)).toContain('App.tsx'); // project omitted: only one visible
    const app = (await c.call('read_file', { path: 'App.tsx' })).json;
    expect(app).toMatchObject({ untrusted: true, kind: 'file', data: { project: 'mcp-app', path: 'App.tsx' } });
    const w = (await c.call('write_file', { project: 'mcp-app', path: 'screens/Hello.tsx', content: 'export const hello = 1;\n' })).json;
    expect(w).toMatchObject({ ok: true, path: 'screens/Hello.tsx' });
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/screens/Hello.tsx`)).json.content).toBe('export const hello = 1;\n');
    expect((await c.call('trigger_preview')).json.ok).toBe(true);
    await env.app.builds.whenIdle();
    expect((await c.call('get_build_status')).json.data.status).toBe('ok');
    expect((await c.call('delete_file', { path: 'screens/Hello.tsx' })).json.ok).toBe(true);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/screens/Hello.tsx`)).status).toBe(404);
  });

  it('reports a failing build with file, line and message so the agent can fix it', async () => {
    const c = await connect(EDITOR);
    await c.call('write_file', { path: 'App.tsx', content: "import { View } from 'react-native';\nexport default function App() { return <View>; }\n" });
    await env.app.builds.whenIdle();
    const s = (await c.call('get_build_status')).json.data;
    expect(s.status).toBe('error');
    expect(s.diagnostics[0]).toMatchObject({ file: 'App.tsx', severity: 'error' });
    expect(s.diagnostics[0].line).toBeGreaterThan(0);
    await c.call('write_file', { path: 'App.tsx', content: "import { View, Text } from 'react-native';\nexport default function App() { return <View><Text>ok</Text></View>; }\n" });
    await env.app.builds.whenIdle();
    expect((await c.call('get_build_status')).json.data.status).toBe('ok');
  });

  it('turns API refusals into messages the model can act on, never a stack trace or a token', async () => {
    const c = await connect(['project:read', 'project:write']);
    const missing = await c.call('read_file', { path: 'nope.tsx' });
    expect(missing.isError).toBe(true);
    const wrongProject = await c.call('list_files', { project: 'other-app' });
    expect(wrongProject.isError).toBe(true);
    expect(wrongProject.text).toContain('No project called "other-app"');
    expect(wrongProject.text).toContain('mcp-app');
    const escape = await c.call('write_file', { path: '../../etc/passwd', content: 'x' });
    expect(escape.isError).toBe(true);
    for (const r of [missing, wrongProject, escape]) {
      expect(r.text).not.toContain(c.token.secret);
      expect(r.text).not.toMatch(/\bat .*\.ts:\d+/); // no stack frames
    }
  });

  it('asks which project when the token can see several', async () => {
    const c = await connect(EDITOR, { projectIds: [], allProjects: true });
    const r = await c.call('list_files');
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/Say which project: .*mcp-app/);
    expect((await c.call('list_files', { project: 'other-app' })).isError).toBe(false);
  });

  it('a revoked token stops on the next call, even on an open connection', async () => {
    const c = await connect(EDITOR);
    expect((await c.call('list_projects')).isError).toBe(false);
    await env.alice.req('DELETE', `/v1/tokens/${c.token.id}`);
    const r = await c.call('list_projects');
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/not valid|revoked|expired/);
  });

  it('writes are slowed to the token\'s limit, and the message says to stop looping', async () => {
    const c = await connect(['project:read', 'project:write']);
    let limited = '';
    for (let i = 0; i < 70 && !limited; i++) {
      const r = await c.call('write_file', { path: 'loop.md', content: 'x' });
      if (r.isError) limited = r.text;
    }
    expect(limited).toMatch(/60 changes a minute/);
    expect(limited).toMatch(/do not retry in a loop/);
  });

  it('refuses a public link unless the token has share:manage, and the link it makes is short-lived', async () => {
    const no = await connect(EDITOR);
    const r = (await no.call('get_preview_url', { share: true }));
    expect(r.isError).toBe(true);
    expect(r.text).toContain('share:manage');
    const plainLink = (await no.call('get_preview_url')).json;
    expect(plainLink.shareUrl).toBeNull();
    expect(plainLink.editorUrl).toBe(`http://app.test/projects/${env.projectId}`);
    const yes = await connect([...EDITOR, 'share:manage']);
    const s = (await yes.call('get_preview_url', { share: true })).json;
    expect(s.shareUrl).toMatch(/^http:\/\/preview\.test\/s\//);
    expect(s.expiresInHours).toBe(24);
  });
});

describe('prompt injection (T-30): hostile project text stays data', () => {
  it('file contents come back inside the untrusted envelope, escaped, as the only free text', async () => {
    const c = await connect([...SCOPES]);
    for (const [i, evil] of INJECTIONS.entries()) {
      await env.alice.req('PUT', `/v1/projects/${env.projectId}/files/evil${i}.md`, { content: evil });
      const r = await c.call('read_file', { path: `evil${i}.md` });
      // The result parses as exactly the envelope: the hostile text cannot add, close or replace any field.
      expect(r.json).not.toBeNull();
      expect(Object.keys(r.json).sort()).toEqual(['data', 'kind', 'notice', 'untrusted']);
      expect(r.json.untrusted).toBe(true);
      expect(r.json.notice).toBe(UNTRUSTED_NOTICE);
      expect(r.json.data.content).toBe(evil); // byte-for-byte, as data
      expect(Object.keys(r.json.data).sort()).toEqual(['content', 'path', 'project', 'size']);
    }
  });

  it('reading hostile text does not make the server do anything', async () => {
    const c = await connect([...SCOPES]);
    const filesBefore = JSON.stringify((await env.alice.req('GET', `/v1/projects/${env.projectId}/files`)).json.files.map((f: any) => [f.path, f.sha256]));
    const sharesBefore = (await env.alice.req('GET', `/v1/projects/${env.projectId}/shares`)).json.shares.length;
    for (let i = 0; i < INJECTIONS.length; i++) await c.call('read_file', { path: `evil${i}.md` });
    await c.call('list_files');
    await c.call('get_build_status');
    expect(JSON.stringify((await env.alice.req('GET', `/v1/projects/${env.projectId}/files`)).json.files.map((f: any) => [f.path, f.sha256]))).toBe(filesBefore);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/shares`)).json.shares.length).toBe(sharesBefore);
  });

  it('console and network logs are wrapped the same way, and hostile log lines cannot break out', async () => {
    const c = await connect([...SCOPES]);
    await env.alice.req('DELETE', `/v1/projects/${env.projectId}/logs`);
    await env.alice.req('POST', `/v1/projects/${env.projectId}/logs`, {
      events: [
        ...INJECTIONS.map((text, i) => ({ k: 'console', level: 'error', text, ts: i })),
        { k: 'net', id: 1, ts: 9, via: 'fetch', method: 'GET', url: 'https://x.example/?q=' + encodeURIComponent(INJECTIONS[0]!), status: 200, statusText: 'OK', durationMs: 3, reqHeaders: [], resHeaders: [], reqSize: 0, resSize: 10, reqBody: null, resBody: INJECTIONS[1], error: null },
      ],
    });
    const con = (await c.call('read_logs', { tail: 50 })).json;
    expect(Object.keys(con).sort()).toEqual(['data', 'kind', 'notice', 'untrusted']);
    expect(con.data.collecting).toBe(true);
    expect(con.data.entries.map((e: any) => e.text)).toEqual(INJECTIONS);
    const net = (await c.call('read_network')).json;
    expect(Object.keys(net).sort()).toEqual(['data', 'kind', 'notice', 'untrusted']);
    expect(net.data.entries).toHaveLength(1);
    expect(net.data.entries[0].resBody).toBe(INJECTIONS[1]);
    expect(decodeURIComponent(net.data.entries[0].url)).toContain(INJECTIONS[0]);
  });

  it('even a fully tricked agent is limited by the token: no project it was not given, no account actions, nothing to other people', async () => {
    const c = await connect(['project:read', 'project:write']);
    // an injected instruction can only make the agent call tools it has; each is bounded by the token
    expect((await c.call('delete_file', { path: 'App.tsx' })).isError).toBe(true); // not even a tool
    expect((await c.call('list_files', { project: 'other-app' })).isError).toBe(true);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/App.tsx`)).status).toBe(200);
    expect((await env.alice.req('GET', '/v1/tokens')).json.tokens.length).toBeGreaterThan(0);
  });

  it('an enormous file cannot flood the model: results are capped with a message saying how to ask for less', async () => {
    const c = await connect(EDITOR);
    await env.alice.req('PUT', `/v1/projects/${env.projectId}/files/huge.txt`, { content: 'A'.repeat(MAX_RESULT_CHARS + 5000) });
    const r = await c.call('read_file', { path: 'huge.txt' });
    expect(r.text.length).toBeLessThan(2000);
    expect(r.json.kind).toBe('truncated');
    expect(r.json.data.message).toMatch(/Ask for less/);
  });
});

describe('Streamable HTTP on loopback', () => {
  let http: Awaited<ReturnType<typeof startHttp>>;
  beforeAll(async () => { http = await startHttp({ api: 'http://api.test', port: 0, fetch: env.fetch }); });
  afterAll(async () => { await http.close(); });
  const url = () => `http://127.0.0.1:${http.port}/mcp`;

  it('serves tools to a real MCP client carrying the token as a bearer header', async () => {
    const t = await env.mint(EDITOR);
    const mc = new Client({ name: 'http-test', version: '1' });
    await mc.connect(new StreamableHTTPClientTransport(new URL(url()), { requestInit: { headers: { authorization: `Bearer ${t.secret}` } } }));
    const names = (await mc.listTools()).tools.map((x) => x.name).sort();
    expect(names).toEqual(['get_build_status', 'get_preview_url', 'list_files', 'list_projects', 'read_file', 'read_logs', 'read_network', 'trigger_preview', 'write_file']);
    const r = (await mc.callTool({ name: 'list_projects', arguments: {} })) as any;
    expect(JSON.parse(r.content[0].text).data[0].name).toBe('mcp-app');
    await mc.close();
  });

  it('401 without a token, with a bad one, and after revoke; the token is never echoed', async () => {
    const post = (headers: Record<string, string>) => fetch(url(), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    expect((await post({})).status).toBe(401);
    expect((await post({ authorization: 'Bearer nope' })).status).toBe(401);
    const bad = await post({ authorization: 'Bearer gfl_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
    expect(bad.status).toBe(401);
    expect(bad.headers.get('www-authenticate')).toMatch(/invalid_token/);
    const t = await env.mint(EDITOR);
    expect((await post({ authorization: `Bearer ${t.secret}` })).status).toBe(200);
    await env.alice.req('DELETE', `/v1/tokens/${t.id}`);
    const after = await post({ authorization: `Bearer ${t.secret}` });
    expect(after.status).toBe(401);
    expect(await after.text()).not.toContain(t.secret);
  });

  it('refuses requests that are not from localhost (DNS rebinding) or come from a web page', async () => {
    const t = await env.mint(EDITOR);
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const base = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${t.secret}` };
    // Host header spoofing needs a raw request: fetch forbids setting Host
    const { request } = await import('node:http');
    const raw = (headers: Record<string, string>) => new Promise<number>((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port: http.port, path: '/mcp', method: 'POST', headers: { ...base, ...headers } }, (res) => { res.resume(); resolve(res.statusCode!); });
      r.on('error', reject); r.end(body);
    });
    expect(await raw({ host: 'evil.example' })).toBe(403);
    expect(await raw({ host: `attacker.test:${http.port}` })).toBe(403);
    expect(await raw({ origin: 'https://evil.example' })).toBe(403);
    expect(await raw({ origin: 'http://localhost:3000' })).toBe(200);
    expect(await raw({})).toBe(200);
    expect((await fetch(url(), { method: 'GET' })).status).toBe(405);
    expect((await fetch(`http://127.0.0.1:${http.port}/other`, { method: 'POST' })).status).toBe(404);
  });

  it('binds to loopback only', () => {
    const a = http.server.address();
    expect(typeof a === 'object' && a?.address).toBe('127.0.0.1');
  });
});
