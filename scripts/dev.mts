/**
 * Starts the API, the preview server and the web app with consistent origins.
 *
 *   npm run dev                 loopback only: http://localhost:3000 (safe default)
 *   npm run dev -- --lan        let phones on the same Wi-Fi open share links (only the preview server is reachable from the network)
 *   npm run dev -- --lan --lan-host 192.168.1.23   the same, naming this computer's address yourself
 *   npm run dev -- --expose     bind 0.0.0.0 so a browser outside this machine can reach it (see below)
 *
 * --expose is a DEVELOPMENT convenience. Phase 1 builds do not run project code on the server, but the worker is a plain
 * child process and there is no email transport, so anyone who can reach the ports can sign in with the echoed code.
 * Only use it on a machine you control, on a network you trust, and not for long. Origins in a sandbox are derived from
 * E2B_SANDBOX_ID; override with WEB_ORIGIN, PREVIEW_ORIGIN, API_WS_ORIGIN for anything else.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { IPV4, devBinds, lanCandidates } from '@gayflo/core';

// Children are started with this very Node binary, never through `npx`: on Windows `npx` is `npx.cmd`, which
// `spawn` cannot start without a shell (error "spawn npx ENOENT"). This works the same on Windows, macOS and Linux.
const requireFromWeb = createRequire(join(process.cwd(), 'apps/web/package.json'));
const TSX = ['--import', import.meta.resolve('tsx')];
const NEXT = requireFromWeb.resolve('next/dist/bin/next');

const expose = process.argv.includes('--expose');
const lan = process.argv.includes('--lan');
const argValue = (name: string): string | undefined => {
  const i = process.argv.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (i < 0) return undefined;
  const a = process.argv[i]!;
  return a.includes('=') ? a.slice(name.length + 1) : process.argv[i + 1];
};
if (lan && expose) { console.error('Use --lan or --expose, not both. --lan opens only the preview to your network; --expose opens everything.'); process.exit(2); }

// LAN mode: only the preview server listens on the network. The app and the API stay on this computer, so nobody else
// can sign in or edit; a phone can only open a share link, which carries an unguessable secret.
let lanHost: string | null = null;
let lanOthers: { address: string; name: string }[] = [];
if (lan) {
  const asked = argValue('--lan-host') ?? process.env.GAYFLO_LAN_HOST;
  const found = lanCandidates(networkInterfaces() as never);
  if (asked) {
    if (!IPV4.test(asked)) { console.error(`--lan-host must be an address like 192.168.1.23, not "${asked}".`); process.exit(2); }
    lanHost = asked;
  } else if (found.length > 0) {
    lanHost = found[0]!.address;
    lanOthers = found.slice(1);
  } else {
    console.error('LAN mode needs a network address and this computer has none (is Wi-Fi on?). If you know it, run: npm run dev -- --lan --lan-host 192.168.1.23');
    process.exit(1);
  }
}
const ROOT = process.cwd();
const dataDir = process.env.DATA_DIR ?? '.data';
const ports = { web: Number(process.env.WEB_PORT ?? 3000), api: Number(process.env.API_PORT ?? 4000), preview: Number(process.env.PREVIEW_PORT ?? 4100) };

// A per-checkout dev secret, so two checkouts never share one and nothing ships a fixed default.
mkdirSync(dataDir, { recursive: true });
const secretFile = join(dataDir, 'dev-secret');
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(24).toString('hex'), { mode: 0o600 });
const secret = process.env.INTERNAL_SECRET ?? readFileSync(secretFile, 'utf8').trim();

const sandbox = process.env.E2B_SANDBOX_ID;
const viaProxy = expose && !!sandbox;
const host = (p: number) => `https://${p}-${sandbox}.e2b.app`;
const origins = {
  web: process.env.WEB_ORIGIN ?? (viaProxy ? host(ports.web) : `http://localhost:${ports.web}`),
  preview: process.env.PREVIEW_ORIGIN ?? (viaProxy ? host(ports.preview) : lanHost ? `http://${lanHost}:${ports.preview}` : `http://127.0.0.1:${ports.preview}`),
  apiWs: process.env.API_WS_ORIGIN ?? (viaProxy ? host(ports.api).replace('https', 'wss') : `ws://127.0.0.1:${ports.api}`),
};

// Fail early and plainly when another copy is already running (otherwise the first sign is a stack trace from one child).
const wanted = [['app', ports.web, 'WEB_PORT'], ['API', ports.api, 'API_PORT'], ['preview', ports.preview, 'PREVIEW_PORT']] as const;
for (const [what, port, envName] of wanted) {
  const busy = await new Promise<boolean>((resolve) => {
    const t = createServer();
    t.once('error', (e: NodeJS.ErrnoException) => resolve(e.code === 'EADDRINUSE'));
    t.listen(port, '127.0.0.1', () => t.close(() => resolve(false)));
  });
  if (busy) {
    console.error(`\nPort ${port} (the ${what}) is already in use. Is Gayflo already running in another window? Close that one and try again.\nTo use other ports instead:  ${process.platform === 'win32' ? `$env:${envName}=${port + 1}; npm run dev` : `${envName}=${port + 1} npm run dev`}\n`);
    process.exit(1);
  }
}

const binds = devBinds(expose ? 'expose' : lan ? 'lan' : 'local');

const base = {
  ...process.env,
  INTERNAL_SECRET: secret,
  DATA_DIR: dataDir,
  DEV_ECHO_CODE: '1',
  ALLOWED_ORIGINS: [origins.web, `http://127.0.0.1:${ports.web}`, `http://localhost:${ports.web}`].join(','),
  TRUST_PROXY: viaProxy ? '1' : '0',
  // Links the API hands to the CLI, to AI tools and to the Share panel must point where a viewer can really reach.
  PUBLIC_WEB_ORIGIN: origins.web,
  PUBLIC_PREVIEW_ORIGIN: origins.preview,
};

const children: { name: string; p: ChildProcess }[] = [];
function run(name: string, cmd: string, args: string[], env: Record<string, string | undefined>, cwd = ROOT) {
  const p = spawn(cmd, args, { cwd, env: { ...base, ...env } as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  const tag = `[${name}]`.padEnd(10);
  for (const s of [p.stdout!, p.stderr!]) {
    let buf = '';
    s.on('data', (d: Buffer) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line.trim()) console.log(tag, line);
      }
    });
  }
  p.on('exit', (code, sig) => {
    console.log(tag, `exited (${sig ?? code})`);
    if (!stopping) shutdown(code ?? 1);
  });
  children.push({ name, p });
}

let stopping = false;
function shutdown(code = 0) {
  stopping = true;
  for (const c of children) c.p.kill('SIGTERM');
  setTimeout(() => process.exit(code), 1500).unref();
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

run('api', process.execPath, [...TSX, 'apps/api/src/main.ts'], {
  API_HOST: binds.api,
  API_PORT: String(ports.api),
  ALLOW_UNSAFE_WORKER: expose ? '1' : undefined,
});
run('preview', process.execPath, [...TSX, 'apps/preview/src/main.ts'], {
  PREVIEW_HOST: binds.preview,
  PREVIEW_PORT: String(ports.preview),
  API_URL: `http://127.0.0.1:${ports.api}`,
});
run(
  'web',
  process.execPath,
  [NEXT, 'dev', '-p', String(ports.web), '-H', binds.web],
  {
    API_URL: `http://127.0.0.1:${ports.api}`,
    // Opening the app at the preview's host name would disable the preview (shared cookies), so redirect to the web origin.
    WEB_CANONICAL_ORIGIN: new URL(origins.web).hostname !== new URL(origins.preview).hostname ? origins.web : undefined,
    NEXT_PUBLIC_PREVIEW_ORIGIN: origins.preview,
    NEXT_PUBLIC_API_WS_ORIGIN: origins.apiWs,
  },
  join(ROOT, 'apps/web'),
);

console.log(`
  Gayflo dev${expose ? '  (EXPOSED: bound to 0.0.0.0, development only)' : ''}${lan ? '  (LAN mode: phones on this network can open share links)' : ''}
    app      ${origins.web}
    preview  ${origins.preview}
    api ws   ${origins.apiWs}
  Sign in with any email. The six-digit code is shown on screen (no email is sent in Phase 1).
`);
if (lan) {
  console.log(`  Phones on the same Wi-Fi: open a project here, click Share, then scan the QR code or type the link.
    The link starts with ${origins.preview}/s/
    Only the preview is on your network. The app (${origins.web}) and the API stay on this computer.
    The link is plain http: anyone on this network who sees it can open that one app. Stop LAN mode when you are done.
    If a phone cannot connect: same Wi-Fi? "Guest" networks and some offices block devices from each other; Windows asks to allow Node.js through the firewall (choose Private networks).${lanOthers.length ? `\n    Chose ${lanHost}. Other addresses found: ${lanOthers.map((o) => `${o.address} (${o.name})`).join(', ')}. To use one: npm run dev -- --lan --lan-host <address>` : ''}
`);
}
