import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { makeEnv, type Env } from '../../mcp/test/env.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
let env: Env;
let api = '';
let scratch = '';
beforeAll(async () => {
  env = await makeEnv();
  await env.app.server.listen({ port: 0, host: '127.0.0.1' });
  const a = env.app.server.server.address();
  api = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  scratch = mkdtempSync(join(tmpdir(), 'gayflo-vsix-'));
  // Build the real package, exactly as a person would.
  await new Promise<void>((res, rej) => execFile(process.execPath, ['--import', import.meta.resolve('tsx'), join(root, 'scripts/build-vsix.mts')], { cwd: root, timeout: 120_000 }, (e, _o, err) => (e ? rej(new Error(String(err).slice(-800))) : res())));
}, 180_000);
afterAll(async () => { await env.close(); rmSync(scratch, { recursive: true, force: true }); });

describe('the packaged extension', () => {
  it('is a real .vsix with the manifest, the extension and the bundled MCP server, and no source, secrets or tests', async () => {
    const vsix = join(root, 'dist/gayflo-0.1.0.vsix');
    expect(existsSync(vsix)).toBe(true);
    const list = await new Promise<string>((res, rej) => execFile('unzip', ['-Z1', vsix], (e, o) => (e ? rej(e) : res(o))));
    const names = list.trim().split('\n').sort();
    expect(names).toEqual(['[Content_Types].xml', 'extension.vsixmanifest', 'extension/LICENSE.txt', 'extension/dist/extension.cjs', 'extension/dist/mcp.mjs', 'extension/package.json', 'extension/readme.md']);
    const manifest = JSON.parse(await new Promise<string>((res, rej) => execFile('unzip', ['-p', vsix, 'extension/package.json'], (e, o) => (e ? rej(e) : res(o)))));
    expect(manifest.engines.vscode).toBe('^1.101.0');
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe('gayflo.mcp');
    expect(manifest.capabilities.untrustedWorkspaces.supported).toBe(false);
    const ext = readFileSync(join(root, 'dist/vsix/dist/extension.cjs'), 'utf8');
    expect(ext).toContain('registerMcpServerDefinitionProvider');
    expect(ext).not.toMatch(/gfl_[A-Za-z0-9_-]{32}/);
  });

  it('the extension bundle loads in plain Node with only "vscode" missing (nothing else is left unresolved)', async () => {
    const { createRequire } = await import('node:module');
    const Module = (await import('node:module')).default as any;
    const orig = Module._load;
    const fakeVscode = await import('./fake-vscode.ts');
    Module._load = function (req: string, ...rest: unknown[]) { return req === 'vscode' ? fakeVscode : orig.call(this, req, ...rest); };
    try {
      const m = createRequire(import.meta.url)(join(root, 'dist/vsix/dist/extension.cjs'));
      expect(typeof m.activate).toBe('function');
      expect(typeof m.deactivate).toBe('function');
    } finally { Module._load = orig; }
  });

  it('the bundled MCP server starts from an empty folder (no repo, no node_modules) and serves tools', async () => {
    const t = await env.mint(['project:read', 'project:write']);
    const transport = new StdioClientTransport({
      command: process.execPath, args: [join(root, 'dist/vsix/dist/mcp.mjs')], cwd: scratch,
      env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', GAYFLO_API: api, GAYFLO_TOKEN: t.secret, GAYFLO_CONFIG: join(scratch, 'none.json') }, stderr: 'pipe',
    });
    const mc = new Client({ name: 'bundle-test', version: '1' });
    await mc.connect(transport);
    expect((await mc.listTools()).tools.map((x) => x.name).sort()).toEqual(['get_build_status', 'get_preview_url', 'list_files', 'list_projects', 'read_file', 'write_file']);
    const r = (await mc.callTool({ name: 'list_projects', arguments: {} })) as any;
    expect(JSON.parse(r.content[0].text).data[0].name).toBe('mcp-app');
    await mc.close();
  }, 30_000);
});
