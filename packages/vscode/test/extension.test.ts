import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeEnv, type Env } from '../../mcp/test/env.ts';
import * as fake from './fake-vscode.ts';

vi.mock('vscode', async () => await import('./fake-vscode.ts'));

let env: Env;
let tmp: string;
let ext: typeof import('../src/extension.ts');
const subs: { dispose(): void }[] = [];
const secrets = {
  get: async (k: string) => fake.state.secrets.get(k),
  store: async (k: string, v: string) => { fake.state.secrets.set(k, v); },
  delete: async (k: string) => { fake.state.secrets.delete(k); },
  onDidChange: () => ({ dispose() {} }),
};
const ctx = { subscriptions: subs, secrets, asAbsolutePath: (p: string) => join('/ext', p), extension: { packageJSON: { version: '0.1.0' } } } as any;

beforeAll(async () => {
  env = await makeEnv();
  tmp = mkdtempSync(join(tmpdir(), 'gayflo-vsc-'));
  process.env.GAYFLO_CONFIG = join(tmp, 'none.json'); // no saved CLI login
  delete process.env.GAYFLO_TOKEN;
  process.env.GAYFLO_API = 'http://api.test';
  ext = await import('../src/extension.ts');
  ext.testHooks.fetch = env.fetch;
  ext.activate(ctx);
}, 90_000);
afterAll(async () => { await env.close(); rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { fake.state.messages.length = 0; fake.state.inputs.length = 0; fake.state.picks.length = 0; fake.state.output.length = 0; });

const run = async (id: string) => { await fake.state.commands.get(id)!(); };
const last = () => fake.state.messages.at(-1);

describe('the extension, driven through a stand-in for the VS Code API', () => {
  it('registers every command in the manifest, and the Gayflo MCP provider', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    for (const c of manifest.contributes.commands) expect(fake.state.commands.has(c.command), c.command).toBe(true);
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe('gayflo.mcp');
    expect(fake.state.provider).toBeTruthy();
    expect(manifest.main).toBe('./dist/extension.cjs');
  });

  it('refuses a malformed or revoked key and keeps nothing; stores a good one in the keychain only', async () => {
    const folder = mkdtempSync(join(tmp, 'ws-'));
    fake.state.folders = [{ uri: { fsPath: folder } }];
    fake.state.inputs.push('hunter2');
    await run('gayflo.setToken');
    // the input box validates; this stand-in does not, so the whoami check is what must stop it
    expect(fake.state.secrets.has('gayflo.token')).toBe(false);
    expect(fake.state.messages.some((m) => m.kind === 'error')).toBe(true);

    const t = await env.mint(['project:read', 'project:write', 'preview:trigger', 'logs:read']);
    fake.state.inputs.push(t.secret);
    await run('gayflo.setToken');
    expect(fake.state.secrets.get('gayflo.token')).toBe(t.secret);
    expect(last()!.text).toContain('signed in as alice@mcp.test');
    expect(JSON.stringify([...fake.state.messages, ...fake.state.output])).not.toContain(t.secret);
  });

  it('links a folder, uploads on save, shows the build in the status bar and Problems', async () => {
    const folder = fake.state.folders[0]!.uri.fsPath;
    fake.state.picks.push('mcp-app');
    await run('gayflo.linkProject');
    expect(JSON.parse(readFileSync(join(folder, '.gayflo', 'project.json'), 'utf8'))).toMatchObject({ projectId: env.projectId, name: 'mcp-app' });
    await run('gayflo.pullProject');
    expect(existsSync(join(folder, 'App.tsx'))).toBe(true);

    const save = async (rel: string, content: string) => {
      const p = join(folder, rel);
      mkdirSync(join(p, '..'), { recursive: true });
      writeFileSync(p, content);
      for (const h of fake.state.saveHandlers) await h({ uri: { scheme: 'file', fsPath: p }, getText: () => content });
    };
    await save('Extra.tsx', 'export const extra = 1;\n');
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/Extra.tsx`)).json.content).toBe('export const extra = 1;\n');

    // never uploaded
    await save('.env', 'SECRET=1');
    await save('node_modules/x/i.js', 'x');
    const files = (await env.alice.req('GET', `/v1/projects/${env.projectId}/files`)).json.files.map((f: any) => f.path);
    expect(files).not.toContain('.env');
    expect(files.some((f: string) => f.startsWith('node_modules'))).toBe(false);

    // pushOnSave off
    fake.state.config.pushOnSave = false;
    await save('Quiet.tsx', 'export const q = 1;\n');
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/Quiet.tsx`)).status).toBe(404);
    fake.state.config.pushOnSave = true;

    // a broken file: the failing build becomes a Problem at the right line
    await save('App.tsx', "import { View } from 'react-native';\nexport default function App() { return <View>; }\n");
    await env.app.builds.whenIdle();
    await run('gayflo.showBuild');
    expect(fake.state.status.text).toMatch(/Gayflo: \d+ errors?/);
    const probs = fake.state.diagnostics.get(join(folder, 'App.tsx'));
    expect(probs?.length).toBeGreaterThan(0);
    expect(probs![0].severity).toBe(fake.DiagnosticSeverity.Error);
    expect(probs![0].source).toBe('gayflo');
    expect(fake.state.output.join('\n')).toMatch(/App\.tsx:\d+/);
  });

  it('a key without write access is told so, and nothing is changed', async () => {
    const ro = await env.mint(['project:read']);
    fake.state.secrets.set('gayflo.token', ro.secret);
    const folder = fake.state.folders[0]!.uri.fsPath;
    const p = join(folder, 'ReadOnly.tsx');
    writeFileSync(p, 'export const r = 1;');
    for (const h of fake.state.saveHandlers) await h({ uri: { scheme: 'file', fsPath: p }, getText: () => 'export const r = 1;' });
    expect(last()!.kind).toBe('error');
    expect(last()!.text).toContain('project:write');
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/ReadOnly.tsx`)).status).toBe(404);
  });

  it('the Copilot tools: a stdio server definition for the bundled file, carrying the key only in its environment', async () => {
    const t = await env.mint(['project:read']);
    fake.state.secrets.set('gayflo.token', t.secret);
    const defs = await fake.state.provider.provideMcpServerDefinitions();
    expect(defs).toHaveLength(1);
    expect(defs[0]).toMatchObject({ label: 'Gayflo', command: 'node', args: [join('/ext', 'dist/mcp.mjs')], env: { GAYFLO_TOKEN: t.secret } });
    expect(defs[0].args.join(' ')).not.toContain('gfl_');
    fake.state.config.server = 'https://gayflo.example.org';
    expect((await fake.state.provider.provideMcpServerDefinitions())[0].env.GAYFLO_API).toBe('https://gayflo.example.org');
    fake.state.config.server = '';
  });

  it('sign out removes the key and hides the status', async () => {
    await run('gayflo.signOut');
    expect(fake.state.secrets.has('gayflo.token')).toBe(false);
    expect(fake.state.status.shown).toBe(false);
  });

  it('without any key, saving does nothing and commands offer to save one', async () => {
    const folder = fake.state.folders[0]!.uri.fsPath;
    const p = join(folder, 'NoKey.tsx');
    writeFileSync(p, 'x');
    for (const h of fake.state.saveHandlers) await h({ uri: { scheme: 'file', fsPath: p }, getText: () => 'x' });
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/NoKey.tsx`)).status).toBe(404);
    fake.state.messages.length = 0;
    await run('gayflo.pushAll');
    expect(fake.state.messages.some((m) => m.text.includes('needs an API key'))).toBe(true);
  });
});
