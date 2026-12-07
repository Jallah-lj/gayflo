import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClientError, GayfloClient, clearStored, configPath, findLink, planSync, pullProject, pushFiles, readStored, redactTokens, resolveCredentials, scanFolder, watchFolder, writeLink, writeStored } from '../src/index.ts';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'gayflo-client-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('config and credentials', () => {
  it('chooses the right place per OS', () => {
    expect(configPath({ APPDATA: 'C:\\Users\\J\\AppData\\Roaming' }, 'win32').replace(/\\/g, '/')).toContain('AppData/Roaming/gayflo/config.json');
    expect(configPath({ XDG_CONFIG_HOME: '/x' }, 'linux')).toBe(join('/x', 'gayflo', 'config.json'));
    expect(configPath({ GAYFLO_CONFIG: '/custom.json' }, 'win32')).toBe('/custom.json');
  });
  it('saves the key owner-only, reads it back, and clears it', () => {
    const p = join(dir, 'nested', 'config.json');
    expect(readStored(p)).toBeNull();
    writeStored({ server: 'http://s', token: 'gfl_x' }, p);
    expect(readStored(p)).toEqual({ server: 'http://s', token: 'gfl_x' });
    if (process.platform !== 'win32') expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(clearStored(p)).toBe(true);
    expect(clearStored(p)).toBe(false);
  });
  it('treats a damaged file as "not logged in"', () => {
    const p = join(dir, 'c.json');
    for (const bad of ['', '{', '[]', '{"token":1,"server":"s"}', '{"token":"gfl_a"}']) { writeFileSync(p, bad); expect(readStored(p), bad).toBeNull(); }
  });
  it('environment beats the saved login; the server has a default and loses trailing slashes', () => {
    const p = join(dir, 'c.json');
    expect(resolveCredentials({}, p)).toEqual({ server: 'http://127.0.0.1:4000', token: null, source: 'none' });
    writeStored({ server: 'http://saved/', token: 'gfl_saved' }, p);
    expect(resolveCredentials({}, p)).toMatchObject({ server: 'http://saved', token: 'gfl_saved', source: 'login' });
    expect(resolveCredentials({ GAYFLO_TOKEN: ' gfl_env ', GAYFLO_API: 'http://env///' }, p)).toEqual({ server: 'http://env', token: 'gfl_env', source: 'environment' });
    expect(resolveCredentials({ GAYFLO_TOKEN: '   ' }, p).source).toBe('login');
  });
});

describe('project link', () => {
  it('is found from a sub-folder, like git; holds no secret; a broken file means "not linked"', () => {
    writeLink(dir, { projectId: 'p1', name: 'app', server: 'http://s' });
    const sub = join(dir, 'a', 'b'); mkdirSync(sub, { recursive: true });
    expect(findLink(sub)).toEqual({ dir, link: { v: 1, projectId: 'p1', name: 'app', server: 'http://s' } });
    expect(readFileSync(join(dir, '.gayflo', 'project.json'), 'utf8')).not.toMatch(/gfl_/);
    writeFileSync(join(dir, '.gayflo', 'project.json'), '{nope');
    expect(findLink(sub)).toBeNull();
  });
  it('is null when there is none', () => expect(findLink(dir)).toBeNull());
});

describe('redactTokens', () => {
  it('removes anything token-shaped, wherever it appears', () => {
    const t = 'gfl_' + 'A'.repeat(32);
    expect(redactTokens(`Bearer ${t} and ${t}x`)).toBe('Bearer gfl_[redacted] and gfl_[redacted]');
    expect(redactTokens('no secrets here gfl_')).toBe('no secrets here gfl_');
  });
});

describe('scan and plan', () => {
  it('lists what Gayflo accepts, skips what it should and says why', () => {
    writeFileSync(join(dir, 'App.tsx'), 'a');
    mkdirSync(join(dir, 'src')); writeFileSync(join(dir, 'src', 'x.ts'), 'b');
    mkdirSync(join(dir, 'node_modules', 'm'), { recursive: true }); writeFileSync(join(dir, 'node_modules', 'm', 'i.js'), 'c');
    mkdirSync(join(dir, '.git')); writeFileSync(join(dir, '.git', 'HEAD'), 'd');
    writeFileSync(join(dir, '.env'), 'SECRET=1');
    writeFileSync(join(dir, 'huge.ts'), Buffer.alloc(2 * 1024 * 1024 + 1));
    writeFileSync(join(dir, 'bad name?.ts'), 'e');
    const r = scanFolder(dir);
    expect(r.files.map((f) => f.path)).toEqual(['App.tsx', 'src/x.ts']);
    expect(r.skipped.map((s) => s.path).sort()).toEqual(['bad name?.ts', 'huge.ts']);
    expect(r.skipped.find((s) => s.path === 'huge.ts')!.reason).toBe('larger than 2 MB');
  });
  it('uploads only what differs and never plans a delete', () => {
    const local = [{ path: 'a', sha256: '1', size: 1 }, { path: 'b', sha256: '2', size: 1 }, { path: 'c', sha256: '3', size: 1 }];
    const plan = planSync(local, [{ path: 'a', sha256: '1' }, { path: 'b', sha256: 'old' }, { path: 'gone', sha256: '9' }]);
    expect(plan).toEqual({ upload: ['b', 'c'], unchanged: 1, remoteOnly: ['gone'] });
  });
});

describe('pull and push, against a stand-in client', () => {
  const fake = (files: Record<string, string>, writes: string[] = [], failOn = '') => ({
    files: async () => Object.keys(files).map((path) => ({ path })),
    readFile: async (_p: string, path: string) => ({ content: files[path] }),
    writeFile: async (_p: string, path: string) => { if (path === failOn) throw new Error('boom'); writes.push(path); },
  }) as unknown as GayfloClient;

  it('writes files into the folder, keeps files that already exist, overwrites only when asked', async () => {
    writeFileSync(join(dir, 'App.tsx'), 'mine');
    const c = fake({ 'App.tsx': 'theirs', 'src/y.ts': 'y' });
    expect(await pullProject(c, 'p', dir)).toEqual({ written: ['src/y.ts'], kept: ['App.tsx'] });
    expect(readFileSync(join(dir, 'App.tsx'), 'utf8')).toBe('mine');
    expect((await pullProject(c, 'p', dir, { overwrite: true })).written).toContain('App.tsx');
    expect(readFileSync(join(dir, 'App.tsx'), 'utf8')).toBe('theirs');
  });
  it('never writes outside the folder, whatever the server sends', async () => {
    const inner = join(dir, 'inner'); mkdirSync(inner);
    const c = fake({ '../escape.txt': 'x', '/abs.txt': 'x', 'a/../../escape2.txt': 'x', '..\\win.txt': 'x', 'ok.txt': 'fine' });
    const r = await pullProject(c, 'p', inner);
    expect(r.written).toEqual(['ok.txt']);
    for (const f of ['escape.txt', 'escape2.txt', 'win.txt', 'abs.txt']) expect(existsSync(join(dir, f)), f).toBe(false);
  });
  it('one failing upload does not stop the rest', async () => {
    writeFileSync(join(dir, 'a.ts'), 'a'); writeFileSync(join(dir, 'b.ts'), 'b'); writeFileSync(join(dir, 'c.ts'), 'c');
    const writes: string[] = [];
    const r = await pushFiles(fake({}, writes, 'b.ts'), 'p', dir, ['a.ts', 'b.ts', 'c.ts']);
    expect(r.ok).toEqual(['a.ts', 'c.ts']);
    expect(r.failed).toEqual([{ path: 'b.ts', message: 'boom' }]);
  });
});

describe('watchFolder', () => {
  it('batches changes, ignores hidden and vendored paths, and stops when closed', async () => {
    mkdirSync(join(dir, 'node_modules'));
    const got: string[][] = [];
    const w = watchFolder(dir, (p) => got.push(p), 60);
    await new Promise((r) => setTimeout(r, 100));
    writeFileSync(join(dir, 'a.ts'), '1'); writeFileSync(join(dir, 'b.ts'), '2');
    writeFileSync(join(dir, '.env'), 'x'); writeFileSync(join(dir, 'node_modules', 'z.js'), 'z');
    await new Promise((r) => setTimeout(r, 500));
    const all = got.flat();
    expect(new Set(all)).toEqual(new Set(['a.ts', 'b.ts']));
    w.close();
    got.length = 0;
    writeFileSync(join(dir, 'c.ts'), '3');
    await new Promise((r) => setTimeout(r, 300));
    expect(got).toEqual([]);
  });
});

describe('GayfloClient errors', () => {
  const mk = (res: { status: number; body?: unknown } | Error) => new GayfloClient({ server: 'http://x', token: 'gfl_' + 'a'.repeat(32), fetch: (async () => { if (res instanceof Error) throw res; return new Response(JSON.stringify(res.body ?? {}), { status: res.status, headers: { 'content-type': 'application/json' } }); }) as typeof fetch });
  it('turns server and network failures into messages without the key in them', async () => {
    await expect(mk({ status: 403, body: { error: { code: 'insufficient_scope', message: 'This key needs project:write' } } }).writeFile('p', 'a.ts', 'x')).rejects.toThrow(/project:write/);
    await expect(mk({ status: 401, body: { error: { code: 'invalid_token', message: 'bad' } } }).whoami()).rejects.toBeInstanceOf(ClientError);
    const e = (await mk(new TypeError('fetch failed')).whoami().then(() => null, (x: unknown) => x)) as Error;
    expect(e).toBeInstanceOf(ClientError);
    expect(e.message).not.toMatch(/gfl_a{8}/);
    expect(e.message.toLowerCase()).toContain('reach');
  });
});
