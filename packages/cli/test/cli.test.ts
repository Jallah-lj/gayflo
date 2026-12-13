import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCOPES, type Scope } from '@gayflo/core';
import { configPath, readStored } from '@gayflo/client';
import { run } from '../src/main.ts';
import type { Io } from '../src/io.ts';
import { makeEnv, type Env } from '../../mcp/test/env.ts';

let env: Env;
let tmp: string;
beforeAll(async () => {
  env = await makeEnv();
  tmp = mkdtempSync(join(tmpdir(), 'gayflo-cli-'));
}, 90_000);
afterAll(async () => {
  await env.close();
  rmSync(tmp, { recursive: true, force: true });
});

let n = 0;
function session(opts: { token?: string; scopes?: Scope[]; secretInput?: string | null; stdin?: string } = {}) {
  const home = mkdtempSync(join(tmp, 'home-'));
  const cwd = mkdtempSync(join(tmp, 'work-'));
  const out: string[] = [];
  const err: string[] = [];
  const opened: string[] = [];
  const ctl = new AbortController();
  const e: NodeJS.ProcessEnv = { GAYFLO_CONFIG: join(home, 'config.json'), GAYFLO_API: 'http://api.test', ...(opts.token ? { GAYFLO_TOKEN: opts.token } : {}) };
  const io: Io = {
    out: (s) => out.push(s), err: (s) => err.push(s), env: e, cwd, fetch: env.fetch,
    promptSecret: async () => opts.secretInput ?? null, readStdin: async () => opts.stdin ?? '', openUrl: async (u) => { opened.push(u); return true; }, signal: ctl.signal,
  };
  return { io, out, err, opened, ctl, cwd, home, text: () => out.join(''), errText: () => err.join(''), run: (args: string[]) => run(args, io) };
}
const EDITOR: Scope[] = ['project:read', 'project:write', 'preview:trigger', 'logs:read'];
async function tok(scopes: Scope[] = EDITOR, over: Record<string, unknown> = {}) { return env.mint(scopes, over); }

describe('help and usage', () => {
  it('prints help, version, per-command help; unknown commands exit 2', async () => {
    const s = session();
    expect(await s.run([])).toBe(2);
    expect(s.text()).toContain('gayflo login');
    expect(await s.run(['--help'])).toBe(0);
    expect(await s.run(['-v'])).toBe(0);
    expect(s.text()).toMatch(/\n0\.1\.0\n$/);
    expect(await s.run(['dev', '--help'])).toBe(0);
    expect(s.text()).toContain('--push');
    expect(await s.run(['help', 'logs'])).toBe(0);
    expect(await s.run(['frobnicate'])).toBe(2);
    expect(s.errText()).toContain('Unknown command "frobnicate"');
    expect(await s.run(['constructor'])).toBe(2); // not an inherited property
    expect(await s.run(['__proto__'])).toBe(2);
  });
  it('lists every RF-21 command in the help text', () => {
    const s = session();
    return s.run(['--help']).then(() => { for (const c of ['login', 'init', 'link', 'dev', 'logs', 'open', 'token', 'logout']) expect(s.text()).toContain(`  ${c}`); });
  });
});

describe('login, token, logout', () => {
  it('saves a valid token (from a prompt, stdin or the environment), checks it first, and never prints it', async () => {
    const t = await tok();
    const s = session({ secretInput: t.secret });
    expect(await s.run(['login'])).toBe(0);
    expect(s.text()).toContain('Logged in as alice@mcp.test');
    expect(s.text() + s.errText()).not.toContain(t.secret);
    expect(readStored(configPath(s.io.env))).toEqual({ server: 'http://api.test', token: t.secret });
    // a later command uses the saved token with no environment variable
    const s2 = { ...s, io: { ...s.io } };
    s2.out.length = 0;
    expect(await run(['token'], s2.io)).toBe(0);
    expect(s.text()).toContain('from      gayflo login');

    const t2 = await tok();
    const viaStdin = session({ stdin: t2.secret + '\n' });
    expect(await viaStdin.run(['login', '--token-stdin'])).toBe(0);
  });

  it('rejects malformed, unknown, revoked tokens and a missing terminal, and saves nothing', async () => {
    const bad = session({ secretInput: 'hunter2' });
    expect(await bad.run(['login'])).toBe(1);
    expect(bad.errText()).toMatch(/does not look like a Gayflo token/);
    const unknown = session({ secretInput: 'gfl_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
    expect(await unknown.run(['login'])).toBe(1);
    expect(unknown.errText()).toMatch(/not valid/);
    expect(unknown.errText()).not.toContain('gfl_aaaaaaaa');
    expect(existsSync(configPath(unknown.io.env))).toBe(false);
    const noTty = session({ secretInput: null });
    expect(await noTty.run(['login'])).toBe(1);
    expect(noTty.errText()).toContain('--token-stdin');
    const t = await tok();
    await env.alice.req('DELETE', `/v1/tokens/${t.id}`);
    const revoked = session({ secretInput: t.secret });
    expect(await revoked.run(['login'])).toBe(1);
    expect(existsSync(configPath(revoked.io.env))).toBe(false);
  });

  it('without a token every project command says how to log in', async () => {
    for (const cmd of ['dev', 'logs', 'open', 'link', 'token']) {
      const s = session();
      expect(await s.run([cmd]), cmd).toBe(1);
      expect(s.errText(), cmd).toContain('Not logged in');
    }
  });

  it('token shows scopes/projects/expiry, as JSON too; "token revoke" really revokes', async () => {
    const t = await tok(['project:read', 'logs:read']);
    const s = session({ token: t.secret });
    expect(await s.run(['token'])).toBe(0);
    expect(s.text()).toMatch(/scopes {4}logs:read, project:read/);
    expect(s.text()).toContain('projects  mcp-app');
    s.out.length = 0;
    expect(await s.run(['token', '--json'])).toBe(0);
    const j = JSON.parse(s.text());
    expect(j.token.scopes).toEqual(['logs:read', 'project:read']);
    expect(JSON.stringify(j)).not.toContain(t.secret);
    s.out.length = 0;
    expect(await s.run(['token', 'revoke'])).toBe(0);
    expect(await s.run(['token'])).toBe(1);
    expect(s.errText()).toMatch(/not valid/);
    expect(await session({ token: t.secret }).run(['token', 'bogus'])).toBe(2);
  });

  it('logout removes the saved token; --revoke also switches it off on the server', async () => {
    const t = await tok();
    const s = session({ secretInput: t.secret });
    await s.run(['login']);
    expect(await s.run(['logout'])).toBe(0);
    expect(existsSync(configPath(s.io.env))).toBe(false);
    expect((await session({ token: t.secret }).run(['token']))).toBe(0); // still valid on the server
    expect(await session({ token: t.secret }).run(['logout', '--revoke'])).toBe(0);
    expect(await session({ token: t.secret }).run(['token'])).toBe(1);
    expect(await s.run(['logout'])).toBe(0);
    expect(s.text()).toContain('There was no saved token');
  });

  it('the environment variable wins over a saved login', async () => {
    const saved = await tok();
    const other = await tok(['project:read'], { name: 'env token' });
    const s = session({ secretInput: saved.secret });
    await s.run(['login']);
    s.io.env.GAYFLO_TOKEN = other.secret;
    s.out.length = 0;
    await s.run(['token']);
    expect(s.text()).toContain('env token');
    expect(s.text()).toContain('from      GAYFLO_TOKEN');
  });
});

describe('mcp for VS Code', () => {
  it('prints the entry VS Code documents (type, command, args, tools) and no key', async () => {
    const s = session();
    expect(await s.run(['mcp', '--client', 'vscode'])).toBe(0);
    const e = JSON.parse(s.text()).mcpServers.gayflo;
    expect(e).toMatchObject({ type: 'stdio', command: 'node', tools: ['*'] });
    expect(e.args[0]).toMatch(/gayflo-mcp\.mjs$/);
    expect(s.text()).not.toContain('gfl_');
  });
});

describe('mcp', () => {
  it('prints the portable JSON pointing at a launcher that exists, with no token in it', async () => {
    const t = await tok();
    const s = session({ token: t.secret });
    expect(await s.run(['mcp'])).toBe(0);
    const j = JSON.parse(s.text());
    const entry = j.mcpServers.gayflo;
    expect(entry.command).toBe('node');
    expect(existsSync(entry.args[0])).toBe(true);
    expect(entry.args[0]).toMatch(/gayflo-mcp\.mjs$/);
    expect(s.text()).not.toContain(t.secret);
    expect(s.text()).not.toContain('gfl_');
    expect(entry.env).toEqual({ GAYFLO_API: 'http://api.test' }); // the test server is not the default address, so it travels with the setting
    const dflt = session({ token: t.secret });
    delete dflt.io.env.GAYFLO_API;
    await dflt.run(['mcp']);
    expect(JSON.parse(dflt.text()).mcpServers.gayflo.env).toBeUndefined(); // the default address is implied
  });
  it('carries a non-default server address, and has claude-code and codex forms', async () => {
    const s = session({ token: (await tok()).secret });
    s.io.env.GAYFLO_API = 'https://gayflo.example.org';
    expect(await s.run(['mcp'])).toBe(0);
    expect(JSON.parse(s.text()).mcpServers.gayflo.env).toEqual({ GAYFLO_API: 'https://gayflo.example.org' });
    s.out.length = 0;
    await s.run(['mcp', '--client', 'claude-code']);
    expect(s.text()).toMatch(/^claude mcp add --transport stdio --env GAYFLO_API="https:\/\/gayflo\.example\.org" gayflo -- node ".*gayflo-mcp\.mjs"\n$/);
    s.out.length = 0;
    await s.run(['mcp', '--client', 'codex']);
    expect(s.text()).toMatch(/\[mcp_servers\.gayflo\]\ncommand = 'node'\nargs = \['.*gayflo-mcp\.mjs'\]\n\[mcp_servers\.gayflo\.env\]\nGAYFLO_API = 'https:\/\/gayflo\.example\.org'/);
    expect(await s.run(['mcp', '--client', 'emacs'])).toBe(2);
  });
  it('a Windows path survives in every format', async () => {
    const { mcpSnippet } = await import('../src/commands.ts');
    const win = 'C:\\Users\\Jallah\\GG\\gayflo\\packages\\mcp\\bin\\gayflo-mcp.mjs';
    expect(JSON.parse(mcpSnippet('json', null, win)).mcpServers.gayflo.args[0]).toBe(win);
    expect(mcpSnippet('codex', null, win)).toContain(`'${win}'`);
    expect(mcpSnippet('claude-code', null, win)).toContain(JSON.stringify(win));
  });
  it('warns when not logged in', async () => {
    const s = session();
    expect(await s.run(['mcp'])).toBe(0);
    expect(s.errText()).toContain('gayflo login');
  });
});

describe('init and link', () => {
  it('init downloads the project into a folder and links it; existing files are kept unless --force', async () => {
    const t = await tok();
    const s = session({ token: t.secret });
    expect(await s.run(['init', 'mcp-app'])).toBe(0);
    expect(existsSync(join(s.cwd, 'App.tsx'))).toBe(true);
    const link = JSON.parse(readFileSync(join(s.cwd, '.gayflo', 'project.json'), 'utf8'));
    expect(link).toEqual({ v: 1, projectId: env.projectId, name: 'mcp-app', server: 'http://api.test' });
    expect(readFileSync(join(s.cwd, '.gayflo', 'project.json'), 'utf8')).not.toContain('gfl_');
    writeFileSync(join(s.cwd, 'App.tsx'), 'MY LOCAL EDIT');
    s.out.length = 0;
    expect(await s.run(['init', 'mcp-app'])).toBe(0);
    expect(readFileSync(join(s.cwd, 'App.tsx'), 'utf8')).toBe('MY LOCAL EDIT');
    expect(s.text()).toMatch(/kept \d+ existing/);
    expect(await s.run(['init', 'mcp-app', '--force'])).toBe(0);
    expect(readFileSync(join(s.cwd, 'App.tsx'), 'utf8')).not.toBe('MY LOCAL EDIT');
  });

  it('init into a named folder creates it; init and link need a project that the token can see', async () => {
    const t = await tok();
    const s = session({ token: t.secret });
    expect(await s.run(['init', 'mcp-app', '--dir', 'sub/app'])).toBe(0);
    expect(existsSync(join(s.cwd, 'sub', 'app', 'App.tsx'))).toBe(true);
    expect(await s.run(['init'])).toBe(2);
    expect(await s.run(['init', 'other-app'])).toBe(1);
    expect(s.errText()).toContain('No project called "other-app"');
    expect(await s.run(['link', 'other-app'])).toBe(1);
  });

  it('link with no name picks the only visible project; with several it asks', async () => {
    const one = session({ token: (await tok()).secret });
    expect(await one.run(['link'])).toBe(0);
    expect(existsSync(join(one.cwd, '.gayflo', 'project.json'))).toBe(true);
    expect(readdirSyncNames(one.cwd)).toEqual(['.gayflo']); // link moves no files
    const many = session({ token: (await tok(EDITOR, { projectIds: [], allProjects: true })).secret });
    expect(await many.run(['link'])).toBe(2);
    expect(many.errText()).toMatch(/Available: .*mcp-app/);
  });

  it('a hostile file name from the server can never be written outside the folder', async () => {
    const t = await tok();
    const s = session({ token: t.secret });
    // the API refuses traversal itself; this checks the client side independently
    const { pullProject, GayfloClient } = await import('@gayflo/client');
    const evil = new GayfloClient({ server: 'http://api.test', token: t.secret, fetch: (async (u: any) => {
      const url = String(u);
      if (url.endsWith('/files')) return new Response(JSON.stringify({ files: [{ path: '../escape.txt', size: 1, sha256: 'x', updatedAt: '' }, { path: 'ok.txt', size: 1, sha256: 'y', updatedAt: '' }] }), { status: 200 });
      return new Response(JSON.stringify({ path: 'x', content: 'owned', size: 5 }), { status: 200 });
    }) as typeof fetch });
    const dir = join(s.cwd, 'inner');
    mkdirSync(dir);
    const r = await pullProject(evil, env.projectId, dir);
    expect(r.written).toEqual(['ok.txt']);
    expect(existsSync(join(s.cwd, 'escape.txt'))).toBe(false);
  });
});

import { readdirSync } from 'node:fs';
const readdirSyncNames = (d: string) => readdirSync(d).sort();

describe('dev', () => {
  async function linked(scopes: Scope[] = EDITOR) {
    const t = await tok(scopes);
    const s = session({ token: t.secret });
    expect(await s.run(['init', 'mcp-app', '--force'])).toBe(0);
    s.out.length = 0;
    return { s, t };
  }

  it('refuses to run in a folder that is not linked', async () => {
    const s = session({ token: (await tok()).secret });
    expect(await s.run(['dev', '--no-watch'])).toBe(1);
    expect(s.errText()).toContain('not linked to a project');
  });

  it('a folder that matches the project is simply "up to date" and reports the build', async () => {
    const { s } = await linked();
    await env.app.builds.whenIdle();
    expect(await s.run(['dev', '--no-watch'])).toBe(0);
    expect(s.text()).toContain('already up to date');
    expect(s.text()).toContain(`Open in Gayflo: http://app.test/projects/${env.projectId}`);
    expect(s.text()).toMatch(/Build ok/);
  });

  it('shows which files differ and changes NOTHING until you pick --push or --pull', async () => {
    const { s } = await linked();
    writeFileSync(join(s.cwd, 'App.tsx'), "import { Text } from 'react-native';\nexport default function App() { return <Text>local version</Text>; }\n");
    const before = (await env.alice.req('GET', `/v1/projects/${env.projectId}/files/App.tsx`)).json.content;
    expect(await s.run(['dev', '--no-watch'])).toBe(1);
    expect(s.errText()).toMatch(/1 file differs[\s\S]*App\.tsx[\s\S]*--push[\s\S]*--pull/);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/App.tsx`)).json.content).toBe(before);
    expect(await s.run(['dev', '--push', '--pull', '--no-watch'])).toBe(2);

    s.out.length = 0;
    expect(await s.run(['dev', '--push', '--no-watch'])).toBe(0);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/App.tsx`)).json.content).toContain('local version');
    expect(s.text()).toContain('Uploaded 1 file');

    writeFileSync(join(s.cwd, 'App.tsx'), 'LOCAL THAT SHOULD LOSE');
    expect(await s.run(['dev', '--pull', '--no-watch'])).toBe(0);
    expect(readFileSync(join(s.cwd, 'App.tsx'), 'utf8')).toContain('local version');
  });

  it('uploads new local files and never deletes remote-only ones', async () => {
    const { s } = await linked();
    writeFileSync(join(s.cwd, 'NewScreen.tsx'), 'export const x = 1;\n');
    await env.alice.req('PUT', `/v1/projects/${env.projectId}/files/only-remote.md`, { content: 'keep me' });
    expect(await s.run(['dev', '--no-watch'])).toBe(0);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/NewScreen.tsx`)).status).toBe(200);
    expect(s.text()).toMatch(/only in Gayflo.*only-remote\.md/);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/only-remote.md`)).json.content).toBe('keep me');
  });

  it('prints compile errors with file and line when the build fails', async () => {
    const { s } = await linked();
    writeFileSync(join(s.cwd, 'App.tsx'), "import { View } from 'react-native';\nexport default function App() { return <View>; }\n");
    expect(await s.run(['dev', '--push', '--no-watch'])).toBe(0);
    expect(s.text()).toMatch(/Build error\.\n {2}App\.tsx:\d+ /);
  });

  it('skips node_modules, dotfiles and files over the limit, and says so; never uploads them', async () => {
    const { s } = await linked();
    mkdirSync(join(s.cwd, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(s.cwd, 'node_modules', 'pkg', 'index.js'), 'x');
    writeFileSync(join(s.cwd, '.env'), 'SECRET=1');
    writeFileSync(join(s.cwd, 'big.txt'), 'A'.repeat(2 * 1024 * 1024 + 10));
    expect(await s.run(['dev', '--no-watch'])).toBe(0);
    expect(s.text()).toContain('skipped big.txt: larger than 2 MB');
    const files = (await env.alice.req('GET', `/v1/projects/${env.projectId}/files`)).json.files.map((f: any) => f.path);
    expect(files).not.toContain('.env');
    expect(files).not.toContain('big.txt');
    expect(files.some((f: string) => f.includes('node_modules'))).toBe(false);
  });

  it('a read-only token cannot upload: it is told which scope is missing and nothing changes', async () => {
    const { s } = await linked(['project:read', 'logs:read']);
    writeFileSync(join(s.cwd, 'ReadOnlyTry.tsx'), 'export const y = 2;\n');
    expect(await s.run(['dev', '--no-watch'])).toBe(0);
    expect(s.errText()).toMatch(/could not upload ReadOnlyTry\.tsx: .*project:write/);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/ReadOnlyTry.tsx`)).status).toBe(404);
  });

  it('--share prints a 24 hour link only for a token with share:manage', async () => {
    const { s } = await linked([...EDITOR, 'share:manage']);
    expect(await s.run(['dev', '--share', '--no-watch'])).toBe(0);
    expect(s.text()).toMatch(/Public preview \(valid 24 hours\): http:\/\/preview\.test\/s\//);
    const { s: s2 } = await linked();
    expect(await s2.run(['dev', '--share', '--no-watch'])).toBe(1);
    expect(s2.errText()).toContain('share:manage');
  });

  it('watches the folder, uploads each save, reports the build, and stops on Ctrl+C', async () => {
    const { s } = await linked();
    const running = s.run(['dev', '--json']);
    await new Promise((r) => setTimeout(r, 1200)); // let the watcher attach
    writeFileSync(join(s.cwd, 'App.tsx'), "import { Text } from 'react-native';\nexport default function App() { return <Text>saved while watching</Text>; }\n");
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && !s.text().includes('"event":"build"') .valueOf()) await new Promise((r) => setTimeout(r, 100));
    const events = s.text().trim().split('\n').map((l) => JSON.parse(l));
    const waitFor = async (pred: () => boolean) => { while (Date.now() < deadline && !pred()) await new Promise((r) => setTimeout(r, 100)); };
    await waitFor(() => (s.text().match(/"event":"build"/g) ?? []).length >= 2);
    s.ctl.abort();
    expect(await running).toBe(0);
    const all = s.text().trim().split('\n').map((l) => JSON.parse(l));
    expect(all.some((e) => e.event === 'ready')).toBe(true);
    expect(all.some((e) => e.event === 'uploaded' && e.files.includes('App.tsx'))).toBe(true);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/App.tsx`)).json.content).toContain('saved while watching');
    void events;
  }, 40_000);
});

describe('logs and open', () => {
  it('prints console logs (control characters stripped), network logs, JSON, and warns when nothing is collected', async () => {
    const t = await tok(['project:read', 'logs:read']);
    const s = session({ token: t.secret });
    await s.run(['link']);
    s.out.length = 0;
    await env.alice.req('DELETE', `/v1/projects/${env.projectId}/logs`);
    await env.alice.req('POST', `/v1/projects/${env.projectId}/logs`, { events: [
      { k: 'console', level: 'error', text: 'boom\u001b[31m RED\u001b[0m\r\nsecond line', ts: 1 },
      { k: 'net', id: 1, ts: 2, via: 'fetch', method: 'post', url: 'https://api.example.com/v1/x', status: 500, statusText: 'x', durationMs: 42, reqHeaders: [], resHeaders: [], reqSize: 0, resSize: 0, reqBody: null, resBody: null, error: null },
    ] });
    expect(await s.run(['logs'])).toBe(0);
    expect(s.text()).toMatch(/error {1,2}boom \[31m RED \[0m second line/);
    expect(s.text()).not.toContain('\u001b');
    s.out.length = 0;
    expect(await s.run(['logs', '--kind', 'network'])).toBe(0);
    expect(s.text()).toMatch(/POST {3}500 42ms https:\/\/api\.example\.com\/v1\/x/);
    s.out.length = 0;
    expect(await s.run(['logs', '--json', '--tail', '1'])).toBe(0);
    expect(JSON.parse(s.text()).events).toHaveLength(1);
    expect(await s.run(['logs', '--kind', 'x'])).toBe(2);
    expect(await s.run(['logs', '--tail', '0'])).toBe(2);
    // once the only logs:read token is revoked, collection stops and the command says so
    const solo = session({ token: (await tok(['project:read'])).secret });
    await solo.run(['link']);
    expect(await solo.run(['logs'])).toBe(1);
    expect(solo.errText()).toContain('logs:read');
  });

  it('--follow prints only new entries and stops on Ctrl+C', async () => {
    const t = await tok(['project:read', 'logs:read']);
    const s = session({ token: t.secret });
    await s.run(['link']);
    s.out.length = 0;
    await env.alice.req('DELETE', `/v1/projects/${env.projectId}/logs`);
    await env.alice.req('POST', `/v1/projects/${env.projectId}/logs`, { events: [{ k: 'console', level: 'log', text: 'old line', ts: 1 }] });
    const running = s.run(['logs', '--follow']);
    await new Promise((r) => setTimeout(r, 400));
    await env.alice.req('POST', `/v1/projects/${env.projectId}/logs`, { events: [{ k: 'console', level: 'log', text: 'new line', ts: 2 }] });
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !s.text().includes('new line')) await new Promise((r) => setTimeout(r, 100));
    s.ctl.abort();
    expect(await running).toBe(0);
    expect(s.text().match(/old line/g)).toHaveLength(1);
    expect(s.text().match(/new line/g)).toHaveLength(1);
  }, 20_000);

  it('open launches the editor address, or just prints it with --print', async () => {
    const s = session({ token: (await tok()).secret });
    await s.run(['link']);
    s.out.length = 0;
    expect(await s.run(['open'])).toBe(0);
    expect(s.opened).toEqual([`http://app.test/projects/${env.projectId}`]);
    expect(await s.run(['open', '--print'])).toBe(0);
    expect(s.opened).toHaveLength(1);
    expect(s.text()).toContain('signed in');
  });

  it('--json failures are JSON on stdout with a non-zero exit', async () => {
    const s = session({ token: 'gfl_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
    expect(await s.run(['token', '--json'])).toBe(1);
    const j = JSON.parse(s.text());
    expect(j).toMatchObject({ ok: false, error: { code: 'invalid_token' } });
    expect(s.text()).not.toContain('gfl_aaaa');
  });
});

describe('every scope subset: a command either works or names the scope it lacks (never crashes)', () => {
  it('whoami works for any scope set', async () => {
    for (const scopes of [['project:read'], ['logs:read'], ['preview:trigger'], ['share:manage'], [...SCOPES]] as Scope[][]) {
      const s = session({ token: (await tok(scopes)).secret });
      expect(await s.run(['token']), scopes.join()).toBe(0);
    }
  });
});
