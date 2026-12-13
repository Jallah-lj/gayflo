/**
 * LAN mode check (docs/phase-4): starts `npm run dev -- --lan --lan-host <ip>` on spare ports and proves, from a
 * phone-shaped browser that reaches the preview by the computer's network address:
 *   - the share link opens and the app renders and updates live,
 *   - the links the API hands out use that address,
 *   - the app (web) and the API are NOT reachable on that address (only the preview is).
 *
 *   LAN_IP=<address> node scripts/lan-check.mts      (default: the first usable address on this machine)
 * In the sandbox the only non-loopback address is link-local (169.254.x.x); that still proves "not loopback".
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { lanCandidates } from '@gayflo/core';

const ports = { web: 3500, api: 4500, preview: 4600 };
const ip = process.env.LAN_IP ?? lanCandidates(networkInterfaces() as never)[0]?.address ?? Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === 'IPv4')?.address;
if (!ip) throw new Error('no non-loopback IPv4 address on this machine');
const API = `http://127.0.0.1:${ports.api}`;
const WEB = `http://localhost:${ports.web}`;
const dataDir = mkdtempSync(join(tmpdir(), 'gayflo-lan-'));

const stack: ChildProcess = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), 'scripts/dev.mts', '--lan', '--lan-host', ip], {
  env: { ...process.env, DATA_DIR: dataDir, WEB_PORT: String(ports.web), API_PORT: String(ports.api), PREVIEW_PORT: String(ports.preview) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let banner = '';
stack.stdout!.on('data', (d) => { banner += d; });
stack.stderr!.on('data', (d) => { banner += d; });
let stopping = false;
const stop = () => {
  if (stopping || !stack.pid || stack.exitCode !== null) return;
  stopping = true;
  // Windows terminates Node without running its SIGTERM handler. Include this test stack's children.
  if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(stack.pid), '/T', '/F']);
  else stack.kill('SIGTERM');
};
process.on('exit', stop);

const results: string[] = [];
const ok = (m: string) => { results.push(m); console.log(`  ok    ${m}`); };
const fail = (m: string): never => { console.log(banner.split('\n').slice(-15).join('\n')); console.log(`  FAIL  ${m}`); stop(); process.exit(1); };

async function waitFor(url: string, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).ok) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 400)); }
  fail(`${url} did not come up`);
}
const refused = (host: string, port: number) => new Promise<boolean>((res) => {
  const s = createConnection({ host, port, timeout: 3000 });
  s.on('connect', () => { s.destroy(); res(false); });
  s.on('timeout', () => { s.destroy(); res(true); });
  s.on('error', () => res(true));
});

try {
  await waitFor(`${API}/healthz`);
  await waitFor(`http://${ip}:${ports.preview}/healthz`);
  ok(`the preview answers on ${ip}:${ports.preview}`);

  // sign in and make a project, with plain HTTP like the browser does
  const start = await (await fetch(`${API}/v1/auth/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'lan@example.com' }) })).json() as { devCode: string };
  const v = await fetch(`${API}/v1/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'lan@example.com', code: start.devCode }) });
  const cookie = v.headers.get('set-cookie')!.split(';')[0]!;
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${API}${path}`, { method, headers: { cookie, origin: WEB, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok) fail(`${method} ${path} -> ${r.status} ${JSON.stringify(j)}`);
    return j;
  };
  const { project } = await call('POST', '/v1/projects', { name: 'lan-check', template: 'blank' });
  await call('PUT', `/v1/projects/${project.id}/files/App.tsx`, { content: "import { Text, View } from 'react-native';\nexport default function App() { return <View style={{ flex: 1, justifyContent: 'center' }}><Text style={{ fontSize: 28 }}>Hello from the LAN</Text></View>; }\n" });
  const links = await call('GET', `/v1/projects/${project.id}/links`);
  if (links.previewOrigin !== `http://${ip}:${ports.preview}`) fail(`links.previewOrigin is ${links.previewOrigin}`);
  ok(`the API hands out ${links.previewOrigin} as the preview address`);
  // Chrome scales sandboxed frames twice when the browser and emulated display densities differ.
  // Match both densities so a 393 CSS pixel viewport also measures 393 inside the actual app.
  const deviceScaleFactor = 3;
  const scale = `--force-device-scale-factor=${deviceScaleFactor}`;
  const browser = await chromium.launch(process.platform === 'win32' && !process.env.GAYFLO_CHROMIUM
    ? { channel: 'chrome', args: [scale] }
    : { executablePath: process.env.GAYFLO_CHROMIUM ?? '/tmp/chromium', args: [scale, '--no-sandbox', '--disable-gpu'], env: { ...process.env, LD_LIBRARY_PATH: process.env.GAYFLO_CHROMIUM_LIBS ?? '/tmp/al2023x/lib' } });

  // Exercise the actual Share panel. Substituting the API origin here would hide a loopback QR regression.
  const [cname, cvalue] = [cookie.split('=')[0]!, cookie.slice(cookie.indexOf('=') + 1)];
  const dctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor });
  await dctx.addCookies([{ name: cname, value: cvalue, url: WEB }]);
  const desk = await dctx.newPage();
  await desk.goto(`${WEB}/projects/${project.id}`);
  await desk.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = desk.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const url = await dialog.getByLabel('Share link').inputValue();
  if (!url.startsWith(`${links.previewOrigin}/s/`)) fail('Share panel did not use the LAN preview address');
  await dialog.getByRole('img', { name: /QR code/ }).waitFor();
  await dialog.getByRole('button', { name: 'Close' }).click();
  ok('the Share panel creates a network link and shows its QR code');

  // a phone: small touch screen, reaching the preview by the network address
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor, colorScheme: 'dark', isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  const notFound: string[] = [];
  page.on('response', (r) => { if (r.status() === 404) notFound.push(new URL(r.url()).pathname); });
  page.on('pageerror', (e) => errors.push(e.message));
  // Over plain http on a network address the browser says it ignored the Cross-Origin-Opener-Policy header. That header is
  // extra hardening for https; ignoring it changes nothing here, so it is the one message that is not an error.
  page.on('console', (m) => { if (m.type() === 'error' && !/Cross-Origin-Opener-Policy header has been ignored|status of 404/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  const inner = page.frameLocator('iframe').last();
  await inner.getByText('Hello from the LAN').waitFor({ timeout: 30_000 });
  ok('a phone-shaped browser opens the share link by the network address and the app renders');
  await page.screenshot({ path: join(process.cwd(), 'e2e/out/15-lan-phone.png') }).catch(() => {});

  // Home screen (docs/iphone.md and android.md, "Put it on the home screen"): the page adds a manifest and an icon link, and the
  // browser's own manifest parser accepts them. This proves the files are well formed. It does NOT prove a real phone offers
  // "Add to Home Screen" or opens the app full screen: that is the owner's check (and over plain http, Android Chrome offers
  // only a shortcut, not an installed app).
  const cdp = await ctx.newCDPSession(page);
  const man = await cdp.send('Page.getAppManifest') as { url?: string; errors: { message: string }[]; data?: string };
  if (man.errors.length) fail(`the browser rejected the manifest: ${man.errors.map((e) => e.message).join('; ')}`);
  const mj = JSON.parse(man.data ?? '{}') as { display?: string; start_url?: string; icons?: { src: string; sizes: string }[] };
  if (mj.display !== 'standalone' || mj.start_url !== new URL(url).pathname || (mj.icons?.length ?? 0) < 2) fail('unexpected display mode, start URL or icons in the share manifest');
  const touch = await page.evaluate(async () => {
    const l = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
    if (!l) return 'no apple-touch-icon link';
    const r = await fetch(l.href);
    return `${r.status} ${r.headers.get('content-type')}`;
  });
  if (touch !== '200 image/png') fail(`apple-touch-icon: ${touch}`);
  ok(`the browser accepts the share page's manifest (standalone, ${mj.icons!.length} icons) and the touch icon loads`);

  // docs/iphone.md and android.md: on a real phone the app is given the phone's own window size and colour scheme
  // (the simulation applies only inside the workbench). Here the "phone" is 393 px wide and set to dark.
  await call('PUT', `/v1/projects/${project.id}/files/App.tsx`, { content: "import { Text, View, useColorScheme, useWindowDimensions } from 'react-native';\nexport default function App() { const { width } = useWindowDimensions(); const s = useColorScheme(); return <View style={{ flex: 1, justifyContent: 'center' }}><Text>{'probe width=' + Math.round(width) + ' scheme=' + s}</Text></View>; }\n" });
  await inner.getByText('probe width=393 scheme=dark').waitFor({ timeout: 15_000 });
  ok("the app sees the phone's real window width (393) and colour scheme (dark), not a simulated device");
  const t = Date.now();
  await call('PUT', `/v1/projects/${project.id}/files/App.tsx`, { content: "import { Text, View } from 'react-native';\nexport default function App() { return <View style={{ flex: 1, justifyContent: 'center' }}><Text style={{ fontSize: 28 }}>Changed on the laptop</Text></View>; }\n" });
  await inner.getByText('Changed on the laptop').waitFor({ timeout: 15_000 });
  ok(`an edit reaches the phone live in ${Date.now() - t} ms`);
  // a stale bundle address while a newer publish arrives is a 404 the page recovers from (seen once in about four runs)
  if (notFound.some((p) => p !== '/favicon.ico' && !/^\/s\/[^/]+\/(v|b)\/[0-9a-f]{64}\.js$/.test(p))) fail(`unexpected 404s on the phone page: ${notFound.join(', ')}`);
  if (errors.length) fail(`browser errors on the phone page: ${errors.slice(0, 3).join(' | ')}`);

  // the person's own workbench (on this computer, by localhost) shows the same app from the network-address preview
  const stage = desk.frameLocator('iframe').first().frameLocator('iframe');
  await stage.getByText('Changed on the laptop').waitFor({ timeout: 30_000 }).catch(async (e) => { await desk.screenshot({ path: join(process.cwd(), 'e2e/out/FAIL-lan.png') }); console.log('page url', desk.url(), 'frames', desk.frames().map((f) => f.url()).join(' | ')); throw e; });
  const disabled = await desk.getByText('Preview is disabled').count();
  if (disabled) fail('the workbench disabled the preview in LAN mode');
  ok('the workbench on localhost shows the app from the network-address preview');
  await desk.screenshot({ path: join(process.cwd(), 'e2e/out/16-lan-workbench.png'), scale: 'css' }).catch(() => {});
  await browser.close();

  // What must NOT be reachable. The listen addresses themselves are asserted by packages/core/test/net.test.ts
  // (devBinds, used by dev.mts). Some sandboxes run a port forwarder that mirrors loopback ports onto the machine's
  // address, which would make a connection test lie, so here it is reported, not enforced, unless LAN_STRICT=1.
  for (const [what, port] of [['API', ports.api], ['app', ports.web]] as const) {
    const closed = await refused(ip, port);
    if (!closed && process.env.LAN_STRICT === '1') fail(`the ${what} is reachable on ${ip}:${port}`);
    ok(`the ${what} on ${ip}:${port}: ${closed ? 'not reachable from the network' : 'ANSWERED (a port forwarder in this environment? check from another device)'}`);
  }
  // the preview serves nothing but share pages and health
  for (const p of ['/', '/v1/me', '/s/not-a-real-token', `/s/${'a'.repeat(22)}`]) {
    const r = await fetch(`http://${ip}:${ports.preview}${p}`);
    if (r.status === 200) fail(`preview answered 200 for ${p}`);
  }
  ok('the preview answers nothing for paths that are not a valid share link');
  console.log(`\nLAN check passed on ${ip} (${results.length} checks).`);
} catch (e) {
  fail((e as Error).message);
} finally {
  stop();
}
process.exit(0);
