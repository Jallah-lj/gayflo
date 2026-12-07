/**
 * End-to-end run against the real stack (API + preview + web via scripts/dev.mts) in headless Chromium.
 * Requires: node scripts/setup-browser.mjs  (Chromium only: NOT Safari, NOT a real phone; see docs/phase-1/README.md)
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

const ports = { web: 3300, api: 4300, preview: 4400 };
const WEB = `http://localhost:${ports.web}`;
const dataDir = mkdtempSync(join(tmpdir(), 'gayflo-e2e-'));
const shots = join(process.cwd(), 'e2e/out');
mkdirSync(shots, { recursive: true });

const results: { name: string; ok: boolean; note?: string }[] = [];
async function step(name: string, fn: () => Promise<string | void>) {
  const t = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true, note: `${note ?? ''} (${Date.now() - t} ms)`.trim() });
    console.log(`  ok    ${name}${note ? ` — ${note}` : ''}`);
  } catch (e) {
    results.push({ name, ok: false, note: (e as Error).message.split('\n')[0] });
    await current?.screenshot({ path: `${shots}/FAIL.png` }).catch(() => {});
    console.log(`  FAIL  ${name}\n        ${(e as Error).message.split('\n').slice(0, 4).join('\n        ')}`);
    throw e;
  }
}

let stack: ChildProcess | null = null;
let current: Page | null = null;
async function startStack() {
  stack = spawn('npx', ['tsx', 'scripts/dev.mts'], {
    env: { ...process.env, DATA_DIR: dataDir, WEB_PORT: String(ports.web), API_PORT: String(ports.api), PREVIEW_PORT: String(ports.preview), WEB_ORIGIN: WEB, PREVIEW_ORIGIN: `http://127.0.0.1:${ports.preview}`, API_WS_ORIGIN: `ws://127.0.0.1:${ports.api}` },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let log = '';
  stack.stdout!.on('data', (d) => (log += d));
  stack.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const [a, w, p] = await Promise.all([fetch(`http://127.0.0.1:${ports.api}/healthz`), fetch(`${WEB}/login`), fetch(`http://127.0.0.1:${ports.preview}/healthz`)]);
      if (a.ok && w.ok && p.ok) return;
    } catch {}
  }
  throw new Error(`stack did not start:\n${log.slice(-1500)}`);
}
function stopStack() {
  if (stack?.pid) try { process.kill(-stack.pid, 'SIGTERM'); } catch {}
  rmSync(dataDir, { recursive: true, force: true });
}

const errors: string[] = [];
function watch(page: Page, label: string) {
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource.*(404|401|403|410)/.test(m.text())) errors.push(`${label} console: ${m.text()}`);
  });
}

async function main() {
  const exe = process.env.GAYFLO_CHROMIUM ?? '/tmp/chromium';
  const browser: Browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--no-sandbox', '--no-zygote', '--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    env: { ...process.env, LD_LIBRARY_PATH: process.env.GAYFLO_CHROMIUM_LIBS ?? '/tmp/al2023x/lib' },
  });
  console.log(`Chromium ${browser.version()} (desktop headless; not Safari, not a real phone)\n`);
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 } });
  const page = await ctx.newPage();
  watch(page, 'editor');
  current = page;

  const app = () => page.frameLocator('iframe[title="App preview"]').frameLocator('iframe').last();
  // During a publish the shell briefly holds the old and the new app frame (no blank flash); the newest is the last.
  const original = readFileSync('packages/templates/files/blank/App.tsx', 'utf8');
  let shareUrl = '';

  await step('start the stack', async () => { await startStack(); });

  await step('unauthenticated visit goes to /login', async () => {
    await page.goto(WEB);
    await page.waitForURL('**/login');
  });

  await step('sign in: email, then the echoed dev code', async () => {
    await page.getByLabel('Email').fill('runner@example.com');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText('Development mode').waitFor();
    await page.screenshot({ path: `${shots}/01-login-code.png` });
    await page.getByRole('button', { name: 'Fill it in' }).click();
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/projects');
  });

  await step('projects: empty state, create from template', async () => {
    await page.getByText('Nothing here yet.').waitFor();
    await page.screenshot({ path: `${shots}/02-projects-empty.png` });
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByLabel('Project name').fill('Bad Name!');
    await page.getByRole('button', { name: 'Create and open' }).click();
    await page.getByRole('alert').filter({ hasText: 'lowercase' }).waitFor();
    await page.getByLabel('Project name').fill('morning-run');
    await page.screenshot({ path: `${shots}/03-new-project.png` });
    await page.getByRole('button', { name: 'Create and open' }).click();
    await page.waitForURL(/\/projects\/[^/]+$/);
  });

  await step('workbench: editor, live connection, first build renders in the stage', async () => {
    await page.locator('.cm-content').waitFor();
    await page.getByText('Connected', { exact: true }).waitFor();
    await app().getByText('Morning run').waitFor({ timeout: 20000 });
    await page.getByText(/Published revision/).waitFor();
    await page.screenshot({ path: `${shots}/04-workbench.png` });
  });

  await step('the app in the stage is interactive (state works)', async () => {
    await app().getByText('12-day streak').waitFor();
    await app().getByRole('button', { name: "Log today's run" }).click();
    await app().getByText('13-day streak').waitFor();
  });

  await step('edit in the editor: change appears in the stage', async () => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    const t = Date.now();
    await page.keyboard.insertText(original.replace('Morning run', 'Evening ride'));
    await app().getByText('Evening ride').waitFor({ timeout: 10000 });
    return `edit to visible ${Date.now() - t} ms`;
  });

  await step('syntax error: build fails, diagnostics shown, stage keeps last good app', async () => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(original.replace('Morning run', 'Evening ride').replace('return (', 'return <'));
    await page.getByText(/Build failed/).waitFor({ timeout: 10000 });
    await page.locator('.cm-lintRange-error').first().waitFor({ timeout: 5000 });
    await page.screenshot({ path: `${shots}/05-build-error.png` });
    if (!(await app().getByText('Evening ride').isVisible())) throw new Error('stage lost the last good build');
  });

  await step('fix the error: build recovers', async () => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(original.replace('Morning run', 'Evening ride'));
    await page.getByText(/Published revision/).waitFor({ timeout: 10000 });
    await page.getByText(/Build failed/).waitFor({ state: 'detached' });
  });

  await step('unsupported import gets a readable message', async () => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(`import { Camera } from 'expo-camera';\nconsole.log(Camera);\n` + original);
    await page.getByText(/isn.t supported in web preview/).first().waitFor({ timeout: 10000 });
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(original);
    await page.getByText(/Published revision/).waitFor({ timeout: 10000 });
  });

  await step('share: create a link with a QR code', async () => {
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByRole('button', { name: 'Create link' }).click();
    const input = page.getByLabel('Share link');
    await input.waitFor();
    shareUrl = await input.inputValue();
    if (!/\/s\/[A-Za-z0-9_-]{20,}$/.test(shareUrl)) throw new Error(`unexpected link ${shareUrl}`);
    await page.getByRole('img', { name: /QR code/ }).locator('svg').waitFor();
    await page.screenshot({ path: `${shots}/06-share.png` });
  });

  await step('viewer with no cookies opens the link and sees the app (phone-sized)', async () => {
    const vctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const v = await vctx.newPage();
    watch(v, 'viewer');
    await v.goto(shareUrl);
    const inner = v.frameLocator('iframe').last();
    await inner.getByText('Morning run').waitFor({ timeout: 20000 });
    await v.screenshot({ path: `${shots}/07-viewer-phone.png` });
    const cookies = await vctx.cookies();
    if (cookies.some((c) => c.name === 'gf_session')) throw new Error('viewer received a session cookie');
    // live: close the (modal) share panel, edit in the editor, viewer updates
    await page.getByRole('button', { name: 'Close' }).click();
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    const t = Date.now();
    await page.keyboard.insertText(original.replace('Morning run', 'Night swim'));
    await inner.getByText('Night swim').waitFor({ timeout: 10000 });
    const ms = Date.now() - t;
    // revoke: reopen the panel, turn the link off, viewer is cut off
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByRole('button', { name: 'Turn off' }).first().click();
    const t2 = Date.now();
    await v.getByText(/no longer available|turned off|link is not|not available/i).first().waitFor({ timeout: 5000 });
    await vctx.close();
    return `viewer saw the edit in ${ms} ms; revoke reached the viewer in ${Date.now() - t2} ms`;
  });

  await step('revoked link now returns the generic not-found page', async () => {
    const r = await fetch(shareUrl);
    if (r.status !== 404) throw new Error(`expected 404, got ${r.status}`);
  });

  await step('delete the project from the list', async () => {
    await page.goto(`${WEB}/projects`);
    await page.getByRole('button', { name: 'Delete morning-run' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByText('Nothing here yet.').waitFor();
  });

  await step('no unexpected console or page errors', async () => {
    if (errors.length) throw new Error(errors.slice(0, 5).join('\n'));
  });
  await browser.close();
}

let failed = false;
try {
  await main();
} catch {
  failed = true;
} finally {
  stopStack();
}
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} steps passed${failed ? ' (stopped at first failure)' : ''}. Screenshots: e2e/out/`);
process.exit(failed ? 1 : 0);
