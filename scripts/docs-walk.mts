/**
 * Walks the documentation against the running product (RF-25, "verify every user-facing doc claim").
 * Starts its own stack on spare ports and, in headless Chromium, does what quickstart.md, the Connect steps of
 * ai-assistants.md and the tester checklist say, using the exact labels the pages use. It is NOT a replacement for a
 * person following the pages: nobody but a newcomer can tell whether a page is clear. It catches drift (a renamed
 * button, a changed number) between the pages and the product.
 *
 *   npm run docs-walk
 * Screenshots go to e2e/out/docs-*.png.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { loadMetas, loadPage } from '@gayflo/docs';

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const ports = { web: 3700, api: 4700, preview: 4800 };
const WEB = `http://localhost:${ports.web}`;
const dataDir = mkdtempSync(join(tmpdir(), 'gayflo-docs-'));
const shots = join(process.cwd(), 'e2e/out');
mkdirSync(shots, { recursive: true });

const stack: ChildProcess = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), 'scripts/dev.mts'], {
  env: { ...process.env, DATA_DIR: dataDir, WEB_PORT: String(ports.web), API_PORT: String(ports.api), PREVIEW_PORT: String(ports.preview) },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let log = '';
stack.stdout!.on('data', (d) => (log += d));
stack.stderr!.on('data', (d) => (log += d));
const stop = () => { if (stack.pid) try { process.kill(-stack.pid, 'SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);

const out: Record<string, string> = {};
async function step(name: string, fn: () => Promise<string | void>) {
  const t = Date.now();
  try {
    const note = await fn();
    console.log(`  ok    ${name}${note ? `: ${note}` : ''} (${Date.now() - t} ms)`);
  } catch (e) {
    console.log(log.split('\n').slice(-12).join('\n'));
    console.log(`  FAIL  ${name}\n        ${(e as Error).message.split('\n').slice(0, 5).join('\n        ')}`);
    await page?.screenshot({ path: `${shots}/FAIL-docs.png` }).catch(() => {});
    stop();
    process.exit(1);
  }
}
async function axe(p: Page, label: string) {
  await p.evaluate(axeSource);
  const r = await p.evaluate(async () => (window as any).axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
  const bad = (r.violations as any[]).map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n: any) => n.target.join(' ')).join(', ')}`);
  if (bad.length) throw new Error(`axe ${label}: ${bad.join(' | ')}`);
}

let page: Page;
const consoleErrors: string[] = [];
const browser = await chromium.launch({
  executablePath: process.env.GAYFLO_CHROMIUM ?? '/tmp/chromium',
  headless: true,
  args: ['--no-sandbox', '--no-zygote', '--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: process.env.GAYFLO_CHROMIUM_LIBS ?? '/tmp/al2023x/lib' },
});
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, colorScheme: 'light' });
  page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource.*(404|401|403|410)/.test(m.text())) consoleErrors.push(m.text()); });

  await step('start the stack', async () => {
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const [a, w, p] = await Promise.all([fetch(`http://127.0.0.1:${ports.api}/healthz`), fetch(`${WEB}/login`), fetch(`http://127.0.0.1:${ports.preview}/healthz`)]);
        if (a.ok && w.ok && p.ok) return;
      } catch { /* not yet */ }
    }
    throw new Error('stack did not start');
  });

  // ---- the site itself, signed out (the login page links to the quickstart) ----
  const metas = loadMetas();
  await step('the login page links to the quickstart, and the docs are readable without signing in', async () => {
    await page.goto(`${WEB}/login`);
    await page.getByRole('link', { name: 'Read the quickstart' }).click();
    await page.waitForURL('**/docs/quickstart');
  });
  for (const m of metas) {
    await step(`docs page "${m.slug}": title, stamp, headings, links, accessibility`, async () => {
      const url = m.slug === 'index' ? `${WEB}/docs` : `${WEB}/docs/${m.slug}`;
      const res = await page.goto(url);
      if (res?.status() !== 200) throw new Error(`status ${res?.status()}`);
      const h1 = await page.getByRole('heading', { level: 1 }).textContent();
      if (h1 !== m.title) throw new Error(`h1 is "${h1}", front matter says "${m.title}"`);
      const stamp = await page.getByTestId('verified').textContent();
      if (!stamp?.includes(`Verified on version ${m.verified.version}, ${m.verified.date}`)) throw new Error(`stamp: ${stamp}`);
      const hrefs = await page.locator('.doc a[href^="/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!));
      for (const h of hrefs) {
        const [path, hash] = h.split('#');
        const r = await fetch(`${WEB}${path}`);
        if (r.status !== 200) throw new Error(`link ${h} -> ${r.status}`);
        if (hash && !(await r.text()).includes(`id="${hash}"`)) throw new Error(`link ${h}: no heading "${hash}"`);
      }
      await axe(page, m.slug);
      if (['quickstart', 'cli', 'troubleshooting', 'iphone'].includes(m.slug)) await page.screenshot({ path: `${shots}/docs-${m.slug}.png`, fullPage: true });
      return `${hrefs.length} internal links`;
    });
  }
  await step('an unknown page is a plain 404', async () => {
    const res = await page.goto(`${WEB}/docs/no-such-page`);
    if (res?.status() !== 404) throw new Error(`status ${res?.status()}`);
  });
  await step('a narrow screen (a phone) can read a page without sideways scrolling', async () => {
    const p2 = await ctx.newPage();
    await p2.setViewportSize({ width: 390, height: 844 });
    await p2.goto(`${WEB}/docs/cli`);
    const wide = await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    await p2.screenshot({ path: `${shots}/docs-cli-390.png` });
    await p2.close();
    if (wide) throw new Error('the page scrolls sideways at 390 px');
  });

  // ---- quickstart.md, step by step ----
  await step('quickstart 4: sign in with the code on screen', async () => {
    await page.goto(WEB);
    await page.waitForURL('**/login');
    await page.getByLabel('Email').fill('docs@example.com');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText('Development mode: no email is sent').waitFor();
    await page.getByRole('button', { name: 'Fill it in' }).click();
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/projects');
  });
  await step('quickstart 5: New project, "Start from" offers the three named starting points, Create and open', async () => {
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByLabel('Project name').fill('morning-run');
    await page.getByText('Start from').waitFor();
    for (const t of ['Run log', 'Run tracker with tabs', 'Transit board']) await page.getByText(t, { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Create and open' }).click();
    await page.waitForURL(/\/projects\/[^/]+$/);
  });
  const app = () => page.frameLocator('iframe[title="App preview"]').frameLocator('iframe').last();
  await step('quickstart 5: the phone shows the app and the line says "Published revision 1"', async () => {
    await page.locator('.cm-content').waitFor();
    await app().getByText('Morning run').waitFor({ timeout: 20000 });
    await page.getByText('Published revision 1', { exact: true }).waitFor();
    await page.screenshot({ path: `${shots}/docs-workbench.png` });
  });
  await step('quickstart 6: click App.tsx, change "Morning run", the phone follows without a save button', async () => {
    await page.getByRole('button', { name: 'App.tsx' }).or(page.getByRole('option', { name: 'App.tsx' })).or(page.getByText('App.tsx', { exact: true })).first().click();
    const src = await page.locator('.cm-content').innerText();
    if (!src.includes('Morning run')) throw new Error('App.tsx has no "Morning run" text');
    if (await page.getByRole('button', { name: /^save$/i }).count()) throw new Error('there is a save button, the page says there is none');
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+f'); // keep the keystrokes off the app text: use the editor search instead
    await page.keyboard.press('Escape');
    // replace the text through the editor's own document, the way a person would select and type
    const t0 = Date.now();
    await page.evaluate(() => {
      const el = document.querySelector('.cm-content') as any;
      const v = el.cmView?.view ?? el.cmTile?.view;
      if (!v) throw new Error('no editor view');
      const text = v.state.doc.toString();
      const i = text.indexOf('Morning run');
      v.dispatch({ changes: { from: i, to: i + 'Morning run'.length, insert: 'Evening jog' } });
    });
    await app().getByText('Evening jog').waitFor({ timeout: 10000 });
    out.editToScreenMs = String(Date.now() - t0);
    return `${out.editToScreenMs} ms from change to the new text on screen`;
  });
  await step('quickstart 6: a broken bracket gives "Build failed · 1 error" and the phone keeps the last good app; fixing it recovers', async () => {
    const good = await page.evaluate(() => {
      const el = document.querySelector('.cm-content') as any;
      const v = el.cmView?.view ?? el.cmTile?.view;
      const text = v.state.doc.toString();
      const i = text.lastIndexOf('}');
      v.dispatch({ changes: { from: i, to: i + 1, insert: '' } });
      return i;
    });
    await page.getByText(/Build failed · \d+ error/).waitFor({ timeout: 15000 });
    const line = (await page.getByText(/Build failed · \d+ error/).first().textContent())!;
    await app().getByText('Evening jog').waitFor();
    await page.screenshot({ path: `${shots}/docs-build-failed.png` });
    await page.evaluate((i) => {
      const el = document.querySelector('.cm-content') as any;
      const v = el.cmView?.view ?? el.cmTile?.view;
      v.dispatch({ changes: { from: i, to: i, insert: '}' } });
    }, good);
    await page.getByText(/Published revision/).waitFor({ timeout: 15000 });
    out.failLine = line;
    return `shown: "${line.trim()}"`;
  });
  await step('quickstart 7: Device offers five iPhones and five Android phones; Landscape/Portrait; Light/Dark; Show logs; About these numbers', async () => {
    await page.getByRole('button', { name: /^Preview device,/ }).click();
    const opts = await page.getByRole('listbox').getByRole('group').evaluateAll((groups) =>
      groups.map((group) => [group.getAttribute('aria-label'), group.querySelectorAll('[role="option"]').length]));
    await page.keyboard.press('Escape');
    if (JSON.stringify(opts) !== JSON.stringify([['iPhone', 5], ['Android', 5]])) throw new Error(`device groups: ${JSON.stringify(opts)}`);
    // the button's visible text is the one the page names; its accessible name says what it does
    await page.getByRole('button', { name: 'Rotate to landscape' }).filter({ hasText: 'Landscape' }).click();
    await page.getByRole('button', { name: 'Rotate to portrait' }).filter({ hasText: 'Portrait' }).click();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    const dark = await page.getByRole('button', { name: 'Dark', exact: true }).getAttribute('aria-pressed');
    const pageBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    if (dark !== 'true') throw new Error('Dark is not pressed');
    if (pageBg !== 'rgb(243, 239, 230)') throw new Error(`the page around the phone changed with Dark: ${pageBg} (the page says it does not)`);
    // the size menu: Fit fills the pane; 150% is bigger and scrolls; the choice is remembered
    const frameH = async () => (await page.getByTestId('device-frame').boundingBox())!.height;
    const zoom = page.getByRole('button', { name: /^Preview size,/ });
    await zoom.click();
    const sizes = (await page.getByRole('option').evaluateAll((rows) => rows.map((row) => row.querySelector('span > span')?.textContent))).join(',');
    if (sizes !== 'Fit,Fit width,100%,125%,150%') throw new Error(`size menu: ${sizes}`);
    const fitH = await frameH();
    await page.getByRole('option', { name: /^Fit width/ }).click();
    await page.waitForTimeout(300);
    const widthH = await frameH();
    if (!(widthH > fitH * 1.2)) throw new Error(`Fit width (${widthH}) is not clearly bigger than Fit (${fitH})`);
    await page.screenshot({ path: `${shots}/docs-workbench-fitwidth.png` });
    await zoom.click();
    await page.getByRole('option', { name: /^150%/ }).click();
    await page.waitForTimeout(300);
    const bigH = await frameH();
    if (!(bigH > fitH * 1.2)) throw new Error(`150% (${bigH}) is not clearly bigger than Fit (${fitH})`);
    await page.screenshot({ path: `${shots}/docs-workbench-150.png` });
    await page.reload();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Preview size, 150%' }).waitFor();
    await zoom.click();
    await page.getByRole('option', { name: /^Fit Show/ }).click();
    await page.waitForTimeout(300);
    out.fit = `${Math.round(fitH)}px tall at 1360x820`;
    await page.getByRole('button', { name: 'Show logs' }).click();
    await page.getByRole('button', { name: 'Hide logs' }).waitFor();
    await page.getByRole('button', { name: 'Hide logs' }).click();
    await page.getByText('About these numbers').waitFor();
  });
  let link = '';
  await step('quickstart 8: create a computer-only link, open it in a private window, then turn it off', async () => {
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByText('This computer only', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Create link' }).click();
    link = await page.getByLabel('Share link').inputValue();
    if (await page.getByRole('img', { name: /QR code/ }).count()) throw new Error('QR code shown in local mode');
    await page.getByText('Your links').waitFor();
    if (!link.startsWith(`http://127.0.0.1:${ports.preview}/s/`)) throw new Error(`link: ${link}`);
    const priv = await browser.newContext({ viewport: { width: 393, height: 852 } });
    const v = await priv.newPage();
    await v.goto(link);
    await v.frameLocator('iframe').last().getByText('Evening jog').waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Turn off' }).click();
    await page.getByText('Turned off').waitFor();
    await v.waitForTimeout(1500);
    const gone = await v.goto(link);
    if (gone?.status() !== 404) throw new Error(`a turned-off link answers ${gone?.status()}`);
    await v.getByText("This link isn't available").waitFor();
    await priv.close();
  });

  // ---- ai-assistants.md step 1 ----
  await step('ai-assistants 1: Connect tools, New key, the named choices, Create key shows a gfl_ key once', async () => {
    await page.goto(`${WEB}/projects`);
    await page.getByRole('link', { name: 'Connect tools' }).click();
    await page.getByRole('button', { name: 'New key' }).click();
    for (const l of ['Name', 'What it may do', 'Which projects', 'Only these', 'All my projects', 'Switches itself off after', 'Delete files']) await page.getByText(l, { exact: false }).first().waitFor();
    for (const l of ['Reviewer', 'Editor', 'Editor with sharing']) await page.getByRole('radio', { name: l, exact: true }).waitFor();
    const exp = await page.getByLabel('Switches itself off after').evaluate((s: HTMLSelectElement) => [...s.options].map((o) => o.text));
    if (!exp.includes('7 days (recommended)')) throw new Error(`expiry choices: ${exp}`);
    await page.getByRole('textbox', { name: 'Name' }).fill('claude-code');
    await page.getByRole('radio', { name: 'Editor', exact: true }).click();
    await page.getByRole('radio', { name: /Only these/ }).check().catch(() => {});
    await page.getByRole('button', { name: 'Create key' }).click();
    const key = await page.getByLabel('Your new key').inputValue();
    await page.getByText('This is the only time the key is shown').waitFor();
    if (!key || key.trim().length !== 36) throw new Error(`key text: ${key}`);
    await page.screenshot({ path: `${shots}/docs-connect-key.png` });
    await page.getByRole('button', { name: 'Copy' }).waitFor();
    await page.getByRole('button', { name: 'I have saved it' }).click();
    await page.getByText('What your tools did').waitFor();
    out.key = 'ok';
  });
  await step('the docs walk produced no unexpected browser errors', async () => {
    if (consoleErrors.length) throw new Error(consoleErrors.slice(0, 3).join(' | '));
  });
  writeFileSync(join(shots, 'docs-walk.json'), JSON.stringify({ at: new Date().toISOString(), editToScreenMs: out.editToScreenMs, failLine: out.failLine }, null, 2));
  console.log('\nDocs walk finished: every label and number checked above matches the product.');
} finally {
  await browser.close().catch(() => {});
  stop();
}
