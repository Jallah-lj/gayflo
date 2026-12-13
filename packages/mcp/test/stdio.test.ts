import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { makeEnv, type Env } from './env.ts';

const BIN = fileURLToPath(new URL('../bin/gayflo-mcp.mjs', import.meta.url));
let env: Env;
let api: string;
beforeAll(async () => {
  env = await makeEnv();
  await env.app.server.listen({ port: 0, host: '127.0.0.1' });
  const a = env.app.server.server.address();
  api = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
}, 90_000);
afterAll(async () => { await env.close(); });

// Async on purpose: spawnSync would freeze this process, and the API under test lives in it.
async function run(args: string[], env: Record<string, string>): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const { spawn } = await import('node:child_process');
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [BIN, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    c.stdout.on('data', (d) => (stdout += d));
    c.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => { c.kill(); reject(new Error('timed out')); }, 20_000);
    c.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

const childEnv = (extra: Record<string, string>) => ({ PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', GAYFLO_CONFIG: '/nonexistent/gayflo.json', ...extra });

describe('stdio, as an assistant launches it', () => {
  it('starts as a real process, speaks MCP, and does real work against a real server socket', async () => {
    const t = await env.mint(['project:read', 'project:write']);
    const transport = new StdioClientTransport({ command: process.execPath, args: [BIN], env: childEnv({ GAYFLO_API: api, GAYFLO_TOKEN: t.secret }), stderr: 'pipe' });
    const mc = new Client({ name: 'stdio-test', version: '1' });
    await mc.connect(transport);
    expect((await mc.listTools()).tools.map((x) => x.name).sort()).toEqual(['get_build_status', 'get_preview_url', 'list_files', 'list_projects', 'read_file', 'write_file']);
    const w = (await mc.callTool({ name: 'write_file', arguments: { path: 'from-stdio.md', content: 'hello over stdio' } })) as any;
    expect(JSON.parse(w.content[0].text).ok).toBe(true);
    expect((await env.alice.req('GET', `/v1/projects/${env.projectId}/files/from-stdio.md`)).json.content).toBe('hello over stdio');
    await mc.close();
  }, 30_000);

  it('exits with a clear message on stderr (not stdout) when there is no token or the token is bad', async () => {
    const none = await run([], childEnv({ GAYFLO_API: api }));
    expect(none.status).toBe(1);
    expect(none.stdout).toBe('');
    expect(none.stderr).toMatch(/no token/);
    const bad = await run([], childEnv({ GAYFLO_API: api, GAYFLO_TOKEN: 'gfl_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }));
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe('');
    expect(bad.stderr).toMatch(/not valid/);
    expect(bad.stderr).not.toContain('gfl_aaaa');
  }, 60_000);

  it('--help prints usage', async () => {
    const h = await run(['--help'], childEnv({}));
    expect(h.status).toBe(0);
    expect(h.stdout).toMatch(/gayflo-mcp/);
    expect(h.stdout).toMatch(/--http/);
  });
});
