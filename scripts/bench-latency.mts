/**
 * NFR-01: time from "file saved" to "change visible in a phone-sized viewer", over N edits (default 100).
 * Real stack, real WebSocket, real bundler worker process, headless Chromium (desktop; not a phone, so render time on a
 * real phone is NOT covered and must be checked on a device).
 *
 * What is measured: PUT /files/App.tsx returns → the new text is visible in the viewer's app frame.
 * What is added on top for typing in the editor: the autosave debounce (EDITOR.saveDebounceMs).
 * Target (docs/00-plan/01-requirements.md NFR-01): p50 <= 600 ms, p95 <= 1500 ms edit→visible.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { EDITOR } from '@gayflo/core';

const N = Number(process.env.BENCH_EDITS ?? 100);
const DEBOUNCE_MS = EDITOR.saveDebounceMs;
const ports = { web: 3500, api: 4500, preview: 4600 };
const API = `http://127.0.0.1:${ports.api}`;
const WEB = `http://localhost:${ports.web}`;
const dataDir = mkdtempSync(join(tmpdir(), 'gayflo-bench-'));

const stack: ChildProcess = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), 'scripts/dev.mts'], {
  env: { ...process.env, DATA_DIR: dataDir, WEB_PORT: String(ports.web), API_PORT: String(ports.api), PREVIEW_PORT: String(ports.preview), WEB_ORIGIN: WEB, PREVIEW_ORIGIN: `http://127.0.0.1:${ports.preview}`, API_WS_ORIGIN: `ws://127.0.0.1:${ports.api}` },
  stdio: 'ignore',
  detached: true,
});
const stop = () => { try { process.kill(-stack.pid!, 'SIGTERM'); } catch {} rmSync(dataDir, { recursive: true, force: true }); };

let cookie = '';
async function call(method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', origin: WEB, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0]!;
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)]!;

try {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${API}/healthz`)).ok && (await fetch(`http://127.0.0.1:${ports.preview}/healthz`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const s = await call('POST', '/v1/auth/start', { email: 'bench@example.com' });
  await call('POST', '/v1/auth/verify', { email: 'bench@example.com', code: s.devCode });
  const { project } = await call('POST', '/v1/projects', { name: 'bench', template: 'blank' });
  const share = await call('POST', `/v1/projects/${project.id}/shares`, { expiresInSeconds: 3600 });
  const original = readFileSync('packages/templates/files/blank/App.tsx', 'utf8');

  const browser = await chromium.launch({
    executablePath: process.env.GAYFLO_CHROMIUM ?? '/tmp/chromium',
    headless: true,
    args: ['--no-sandbox', '--no-zygote', '--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    env: { ...process.env, LD_LIBRARY_PATH: process.env.GAYFLO_CHROMIUM_LIBS ?? '/tmp/al2023x/lib' },
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${ports.preview}/s/${share.token}`);
  const inner = page.frameLocator('iframe');
  await inner.getByText('Morning run').waitFor({ timeout: 30000 });

  // warm-up: 5 edits that are not counted (JIT, worker spawn caches)
  const times: number[] = [];
  for (let i = -5; i < N; i++) {
    const label = `Edit ${i + 6}`;
    const src = original.replace('Morning run', label);
    const t0 = performance.now();
    await call('PUT', `/v1/projects/${project.id}/files/App.tsx`, { content: src });
    // Tight poll over every child frame (the app frame is replaced on each publish). ~1-2 ms resolution.
    for (;;) {
      const texts = await Promise.all(page.frames().filter((f) => f !== page.mainFrame()).map((f) => f.evaluate(() => document.body?.innerText ?? '').catch(() => '')));
      if (texts.some((t) => t.includes(label))) break;
      if (performance.now() - t0 > 10000) throw new Error(`edit ${i} never became visible`);
    }
    const dt = performance.now() - t0;
    if (i >= 0) times.push(dt);
  }
  await browser.close();

  const sorted = [...times].sort((a, b) => a - b);
  const typed = sorted.map((t) => t + DEBOUNCE_MS);
  const row = (name: string, a: number[]) => `${name.padEnd(34)} p50 ${pct(a, 50).toFixed(0).padStart(5)} ms   p95 ${pct(a, 95).toFixed(0).padStart(5)} ms   max ${a[a.length - 1]!.toFixed(0).padStart(5)} ms`;
  console.log(`NFR-01 over ${times.length} edits (headless desktop Chromium, loopback)`);
  console.log(row('save → visible', sorted));
  console.log(row(`typed (+${DEBOUNCE_MS} ms autosave debounce)`, typed));
  const ok = pct(typed, 50) <= 600 && pct(typed, 95) <= 1500;
  console.log(`target p50 <= 600 ms, p95 <= 1500 ms (typed): ${ok ? 'MET' : 'NOT MET'}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  stop();
}
