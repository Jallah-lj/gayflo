import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeEnv, type Env } from '../../mcp/test/env.ts';

const bin = fileURLToPath(new URL('../bin/gayflo.mjs', import.meta.url));
let env: Env; let api = ''; let tmp = '';
beforeAll(async () => {
  env = await makeEnv();
  await env.app.server.listen({ port: 0, host: '127.0.0.1' });
  const a = env.app.server.server.address();
  api = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  tmp = mkdtempSync(join(tmpdir(), 'gayflo-bin-'));
}, 90_000);
afterAll(async () => { await env.close(); rmSync(tmp, { recursive: true, force: true }); });

/** The real executable in a real child process (async: a sync spawn would freeze the API this process hosts). */
function gayflo(args: string[], opts: { env?: Record<string, string>; stdin?: string; cwd?: string } = {}) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd: opts.cwd ?? tmp, env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', GAYFLO_CONFIG: join(tmp, 'cfg.json'), GAYFLO_API: api, ...opts.env } });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(opts.stdin ?? '');
    setTimeout(() => child.kill(), 25_000).unref();
  });
}

describe('bin/gayflo.mjs as a real process', () => {
  it('prints its version and help, exit 0', async () => {
    const v = await gayflo(['--version']);
    expect(v).toMatchObject({ code: 0 });
    expect(v.out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    const h = await gayflo(['--help']);
    expect(h.code).toBe(0);
    for (const c of ['login', 'logout', 'token', 'init', 'link', 'open', 'logs', 'dev', 'mcp']) expect(h.out).toContain(c);
  });
  it('a usage mistake exits 2 and says what to do', async () => {
    const r = await gayflo(['nonsense']);
    expect(r.code).toBe(2);
    expect((r.out + r.err).toLowerCase()).toContain('gayflo --help');
  });
  it('not logged in: exits 1, points at login, no stack trace', async () => {
    const r = await gayflo(['token']);
    expect(r.code).toBe(1);
    expect(r.err).toContain('gayflo login');
    expect(r.err).not.toMatch(/\n\s+at /);
  });
  it('login from stdin, whoami-style token check, init, and a rejected key', async () => {
    const t = await env.mint(['project:read', 'project:write', 'preview:trigger']);
    const login = await gayflo(['login', '--token-stdin'], { stdin: t.secret + '\n' });
    expect(login.code, login.err).toBe(0);
    expect(login.out + login.err).not.toContain(t.secret);
    expect(readFileSync(join(tmp, 'cfg.json'), 'utf8')).toContain(t.secret);
    const tokenInfo = await gayflo(['token', '--json']);
    expect(tokenInfo.code, tokenInfo.err).toBe(0);
    expect(JSON.stringify(JSON.parse(tokenInfo.out))).toContain('project:write');
    expect(tokenInfo.out).not.toContain(t.secret);

    const work = mkdtempSync(join(tmp, 'w-'));
    const init = await gayflo(['init', 'mcp-app'], { cwd: work });
    expect(init.code, init.err).toBe(0);
    expect(existsSync(join(work, 'App.tsx'))).toBe(true);
    expect(existsSync(join(work, '.gayflo', 'project.json'))).toBe(true);

    const bad = await gayflo(['token'], { env: { GAYFLO_TOKEN: 'gfl_' + 'x'.repeat(32) } });
    expect(bad.code).toBe(1);
    expect(bad.err).not.toContain('gfl_' + 'x'.repeat(32));
    const out = await gayflo(['logout']);
    expect(out.code).toBe(0);
    expect(existsSync(join(tmp, 'cfg.json'))).toBe(false);
  }, 60_000);
  it('gayflo mcp prints valid JSON that holds no key', async () => {
    writeFileSync(join(tmp, 'cfg.json'), JSON.stringify({ server: api, token: 'gfl_' + 'z'.repeat(32) }));
    const r = await gayflo(['mcp']);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out);
    expect(j.mcpServers.gayflo.command).toBe('node');
    expect(r.out).not.toContain('gfl_');
  });
});
