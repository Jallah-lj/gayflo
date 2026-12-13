import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { WebSocket, WebSocketServer } from 'ws';
import { safeEqual, sha256, sha256Hex, type ProjectState, type PublishInfo, type ServerFrame } from '@gayflo/core';
import { bundleKey, vendorKey, type ObjectStore } from '@gayflo/storage';
import { iconPng, manifestFor } from './icon.ts';
import { goneHtml, passwordPage, shellPage } from './pages.ts';

export interface PreviewOptions {
  apiUrl: string;
  internalSecret: string;
  store: ObjectStore;
  /** Origins allowed to FRAME the preview (the platform app). */
  frameAncestors: string[];
  trustProxy?: boolean;
  quiet?: boolean;
}

interface Resolution {
  ok: true;
  kind: 'share' | 'stage';
  projectId: string;
  tokenHash: string;
  needsPassword: boolean;
  passwordOk: boolean;
  publish: PublishInfo | null;
  state: ProjectState | null;
}
type ResolveResult = Resolution | { ok: false };

interface Viewer {
  ws: WebSocket;
  token: string;
  tokenHash: string;
  projectId: string;
  lastHash: string | null;
  msgs: number[];
}

// The managed Windows workspace denies esbuild's upward directory walk. Resolve
// the two preview scripts and their workspace imports through Node instead.
const require = createRequire(import.meta.url);
const PREVIEW_FILE_NAMESPACE = 'gayflo-preview-file';
const previewFilePlugin: esbuild.Plugin = {
  name: 'gayflo-preview-files',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      try {
        const candidate = isAbsolute(args.path)
          ? args.path
          : args.path.startsWith('.')
            ? resolve(dirname(args.importer), args.path)
            : args.path;
        const file = require.resolve(candidate, { paths: [process.cwd()] });
        return { path: file, namespace: PREVIEW_FILE_NAMESPACE };
      } catch (error) {
        return { errors: [{ text: `Could not resolve preview module ${args.path}: ${String(error)}` }] };
      }
    });
    build.onLoad({ filter: /.*/, namespace: PREVIEW_FILE_NAMESPACE }, (args) => {
      const ext = extname(args.path).toLowerCase();
      const loader: esbuild.Loader = ext === '.ts' ? 'ts' : ext === '.tsx' ? 'tsx' : ext === '.jsx' ? 'jsx' : 'js';
      return { contents: readFileSync(args.path, 'utf8'), loader, resolveDir: dirname(args.path) };
    });
  },
};

const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

export async function createPreview(opts: PreviewOptions) {
  const log = (msg: string, extra?: Record<string, unknown>) => {
    if (!opts.quiet) console.log(JSON.stringify({ t: new Date().toISOString(), svc: 'preview', msg, ...extra }));
  };

  // Browser script for the shell page, compiled once at startup.
  // The app-frame script (environment, console and network capture) is compiled first and embedded as text:
  // the shell writes it into the app frame's srcdoc, so no extra request is needed.
  const appFrame = await esbuild.build({
    entryPoints: [fileURLToPath(new URL('./appframe.client.ts', import.meta.url))],
    plugins: [previewFilePlugin],
    bundle: true, minify: true, write: false, format: 'iife', platform: 'browser', target: 'es2020', logLevel: 'silent',
  });
  const shell = await esbuild.build({
    entryPoints: [fileURLToPath(new URL('./shell.client.ts', import.meta.url))],
    plugins: [previewFilePlugin],
    bundle: true, minify: true, write: false, format: 'iife', platform: 'browser', target: 'es2020', logLevel: 'silent',
    define: { __APPFRAME_JS__: JSON.stringify(appFrame.outputFiles[0]!.text) },
  });
  const shellJs = shell.outputFiles[0]!.text;
  const shellHash = sha256Hex(shellJs).slice(0, 16);

  /* ---------------------------------------------------------- API client */
  const cache = new Map<string, { exp: number; value: ResolveResult }>();
  async function resolve(token: string, o: { ip: string; unlocked?: boolean; password?: string; countView?: boolean; fresh?: boolean }): Promise<ResolveResult> {
    const key = `${token}|${o.unlocked ? 1 : 0}`;
    const hit = cache.get(key);
    if (!o.fresh && !o.password && !o.countView && hit && hit.exp > Date.now()) return hit.value;
    const r = await fetch(`${opts.apiUrl}/internal/share/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': opts.internalSecret },
      body: JSON.stringify({ token, password: o.password, unlocked: o.unlocked, countView: o.countView, ip: o.ip }),
    });
    if (r.status === 429) throw Object.assign(new Error('rate limited'), { status: 429 });
    if (!r.ok) throw new Error(`api ${r.status}`);
    const value = (await r.json()) as ResolveResult;
    if (!o.password && !o.countView) {
      cache.set(key, { exp: Date.now() + (value.ok ? 2_000 : 5_000), value });
      if (cache.size > 10_000) cache.delete(cache.keys().next().value as string);
    }
    return value;
  }

  /** Drop cached resolutions the moment the API tells us something changed, so no stale bundle or revoked link is served. */
  function purge(match: (r: ResolveResult) => boolean) {
    for (const [k, v] of cache) if (match(v.value)) cache.delete(k);
  }

  const unlockCookieName = (tokenHash: string) => `gf_u_${tokenHash.slice(0, 12)}`;
  const unlockValue = (tokenHash: string) => createHmac('sha256', opts.internalSecret).update(`unlock:${tokenHash}`).digest('base64url');
  function isUnlocked(req: IncomingMessage, token: string): boolean {
    const tokenHash = sha256Hex(token);
    const raw = req.headers.cookie ?? '';
    for (const part of raw.split(';')) {
      const [k, v] = [part.slice(0, part.indexOf('=')).trim(), part.slice(part.indexOf('=') + 1).trim()];
      if (k === unlockCookieName(tokenHash)) return safeEqual(sha256(v), sha256(unlockValue(tokenHash)));
    }
    return false;
  }
  const clientIp = (req: IncomingMessage) =>
    (opts.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() : '') || req.socket.remoteAddress || '0.0.0.0';
  const isHttps = (req: IncomingMessage) => opts.trustProxy && req.headers['x-forwarded-proto'] === 'https';

  /* ------------------------------------------------------------ viewers */
  const viewers = new Set<Viewer>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const stats = { rendered: 0 };

  const sendFrame = (v: Viewer, f: ServerFrame) => v.ws.readyState === WebSocket.OPEN && v.ws.send(JSON.stringify(f));
  function cut(v: Viewer) {
    sendFrame(v, { t: 'revoked', seq: 0 });
    v.ws.close(4410, 'revoked');
    viewers.delete(v);
  }

  /* --------------------------------------------- upstream internal channel */
  let upstream: WebSocket | null = null;
  let stopped = false;
  let backoff = 250;
  function connectUpstream() {
    if (stopped) return;
    const url = opts.apiUrl.replace(/^http/, 'ws') + '/internal/events';
    const ws = new WebSocket(url, { headers: { 'x-internal-secret': opts.internalSecret } });
    upstream = ws;
    ws.on('open', () => {
      backoff = 250;
      log('upstream connected');
      void resyncAll();
    });
    ws.on('message', (data) => {
      let ev: { type: string; projectId: string; tokenHash?: string; frame?: ServerFrame };
      try { ev = JSON.parse(data.toString()); } catch { return; }
      if (ev.type === 'revoked') {
        purge((r) => r.ok && r.tokenHash === ev.tokenHash);
        for (const v of [...viewers]) if (v.tokenHash === ev.tokenHash) cut(v);
      } else if (ev.type === 'frame' && ev.frame?.t === 'publish') {
        purge((r) => r.ok && r.projectId === ev.projectId);
        // Viewers only ever receive publish pointers. Build diagnostics (file names, source lines) stay with the owner.
        for (const v of viewers) {
          if (v.projectId === ev.projectId) {
            v.lastHash = ev.frame.publish.hash;
            sendFrame(v, ev.frame);
          }
        }
      }
    });
    const retry = () => { if (!stopped) { setTimeout(connectUpstream, backoff); backoff = Math.min(backoff * 2, 5000); } };
    ws.on('close', retry);
    ws.on('error', () => ws.terminate());
  }

  /** After the upstream channel (re)connects, or periodically, re-check every viewer: cut revoked/expired, catch up missed publishes. */
  async function resyncAll() {
    const seen = new Map<string, ResolveResult>();
    for (const v of [...viewers]) {
      let r = seen.get(v.token);
      if (!r) {
        try { r = await resolve(v.token, { ip: '127.0.0.1', unlocked: true, fresh: true }); } catch { continue; }
        seen.set(v.token, r);
      }
      if (!r.ok) { cut(v); continue; }
      if (r.publish && r.publish.hash !== v.lastHash) {
        v.lastHash = r.publish.hash;
        sendFrame(v, { t: 'publish', seq: 0, publish: r.publish });
      }
    }
  }
  const sweeper = setInterval(() => void resyncAll(), 30_000);
  sweeper.unref();

  /* --------------------------------------------------------------- HTTP */
  function baseHeaders(res: ServerResponse, extra: Record<string, string> = {}) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer'); // the share token is in the URL path
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  }
  const pageHeaders = (res: ServerResponse) =>
    baseHeaders(res, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      // The nested app frame inherits this policy, so it cannot restrict connect-src etc.; the origin sandbox is what confines user code.
      'Content-Security-Policy': `frame-ancestors ${opts.frameAncestors.join(' ') || "'none'"}; base-uri 'none'; object-src 'none'; form-action 'self'`,
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
  function gone(res: ServerResponse) {
    pageHeaders(res);
    res.statusCode = 404; // identical for unknown, revoked and expired
    res.end(goneHtml());
  }
  function readBody(req: IncomingMessage, max = 2048): Promise<string> {
    return new Promise((resolveBody, reject) => {
      let n = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => { n += c.length; if (n > max) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    const ip = clientIp(req);

    if (path === '/healthz') {
      baseHeaders(res, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return void res.end(JSON.stringify({ ok: true, viewers: viewers.size, upstream: upstream?.readyState === WebSocket.OPEN }));
    }
    if (path === `/_shell/${shellHash}.js` && req.method === 'GET') {
      baseHeaders(res, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable' });
      return void res.end(shellJs);
    }

    const m = /^\/s\/([^/]+)(?:\/(unlock|manifest\.webmanifest|icon\/(180|192|512)\.png|v\/([0-9a-f]{64})\.js|b\/([0-9a-f]{64})\.js))?$/.exec(path);
    if (!m || !TOKEN_RE.test(m[1]!)) return gone(res);
    const token = m[1]!;
    const sub = m[2];

    let r: ResolveResult;
    try {
      if (sub === 'unlock' && req.method === 'POST') {
        let password = '';
        try { password = new URLSearchParams(await readBody(req)).get('password') ?? ''; } catch { res.statusCode = 413; return void res.end(); }
        r = await resolve(token, { ip, password });
        if (!r.ok) return gone(res);
        if (!r.passwordOk) { pageHeaders(res); res.statusCode = 401; return void res.end(passwordPage(token, true)); }
        const maxAge = 12 * 3600;
        res.setHeader('Set-Cookie', `${unlockCookieName(r.tokenHash)}=${unlockValue(r.tokenHash)}; Path=/s/${token}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`);
        res.setHeader('Location', `/s/${token}`);
        pageHeaders(res);
        res.statusCode = 303;
        return void res.end();
      }
      if (req.method !== 'GET') { res.statusCode = 405; return void res.end(); }
      r = await resolve(token, { ip, unlocked: isUnlocked(req, token), countView: !sub });
    } catch (e) {
      const status = (e as { status?: number }).status === 429 ? 429 : 503;
      pageHeaders(res);
      res.statusCode = status;
      return void res.end(status === 429 ? 'Too many requests' : 'Preview is temporarily unavailable');
    }
    if (!r.ok) return gone(res);
    if (r.needsPassword && !r.passwordOk) {
      if (sub) { baseHeaders(res); res.statusCode = 401; return void res.end(); }
      pageHeaders(res);
      res.statusCode = 401;
      return void res.end(passwordPage(token, false));
    }

    if (!sub) {
      pageHeaders(res);
      return void res.end(shellPage(r.kind, shellHash, opts.frameAncestors));
    }
    // Home-screen metadata: only for a valid, unlocked link and only for share links (never the author's own stage).
    if (sub === 'manifest.webmanifest' || m[3]) {
      if (r.kind !== 'share') { baseHeaders(res); res.statusCode = 404; return void res.end(); }
      if (m[3]) {
        baseHeaders(res, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600', 'Cross-Origin-Resource-Policy': 'same-origin' });
        return void res.end(iconPng(Number(m[3])));
      }
      baseHeaders(res, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store' });
      return void res.end(manifestFor(token));
    }
    // Only the CURRENT published bundle and vendor bundle are served: an old hash can't be used to read stale code.
    const bundleHash = m[5];
    const vendorHash = m[4];
    const cur = r.publish;
    if (!cur || (bundleHash && bundleHash !== cur.hash) || (vendorHash && vendorHash !== cur.vendorHash)) {
      baseHeaders(res); res.statusCode = 404; return void res.end();
    }
    const key = bundleHash ? bundleKey(bundleHash) : vendorKey(vendorHash!);
    const data = await opts.store.get(key);
    if (!data) { baseHeaders(res); res.statusCode = 404; return void res.end(); }
    baseHeaders(res, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.end(data);
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      log('request failed', { error: String((e as Error).message) });
      if (!res.headersSent) { baseHeaders(res); res.statusCode = 500; }
      res.end();
    });
  });

  /* ----------------------------------------------------------------- WS */
  const reject = (socket: Duplex, code: number, text: string) => {
    socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };
  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const m = /^\/s\/([^/]+)\/ws$/.exec(url.pathname);
      if (!m || !TOKEN_RE.test(m[1]!)) return reject(socket, 404, 'Not Found');
      // The shell is same-origin with this socket. Anything else is a cross-site attempt to ride a capability URL.
      const origin = req.headers.origin;
      if (!origin || new URL(origin).host !== req.headers.host) return reject(socket, 403, 'Forbidden');
      const token = m[1]!;
      const r = await resolve(token, { ip: clientIp(req), unlocked: isUnlocked(req, token) });
      if (!r.ok) return reject(socket, 404, 'Not Found');
      if (r.needsPassword && !r.passwordOk) return reject(socket, 401, 'Unauthorized');
      wss.handleUpgrade(req, socket, head, (ws) => {
        const v: Viewer = { ws, token, tokenHash: r.tokenHash, projectId: r.projectId, lastHash: r.publish?.hash ?? null, msgs: [] };
        viewers.add(v);
        ws.on('close', () => viewers.delete(v));
        ws.on('error', () => ws.terminate());
        ws.on('message', (data) => {
          const now = Date.now();
          v.msgs = v.msgs.filter((t) => t > now - 10_000);
          if (v.msgs.push(now) > 20) return ws.close(1008, 'rate');
          let f: { t?: string; rev?: unknown; ms?: unknown };
          try { f = JSON.parse(data.toString()); } catch { return; }
          if (f.t === 'rendered' && Number.isInteger(f.rev) && typeof f.ms === 'number' && f.ms >= 0 && f.ms < 120_000) {
            stats.rendered++;
            void fetch(`${opts.apiUrl}/internal/rendered`, {
              method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-secret': opts.internalSecret },
              body: JSON.stringify({ rev: f.rev, ms: f.ms }),
            }).catch(() => {});
          }
        });
        // A fresh snapshot on every connect means a reconnecting viewer never misses a publish.
        sendFrame(v, { t: 'ready', seq: 0, state: { rev: r.state?.rev ?? 0, status: r.state?.status ?? 'none', diagnostics: [], publish: r.publish } });
      });
    } catch {
      reject(socket, 503, 'Service Unavailable');
    }
  });

  connectUpstream();

  return {
    server, shellHash, stats, viewerCount: () => viewers.size,
    listen(port: number, host: string): Promise<number> {
      return new Promise((ok) => server.listen(port, host, () => ok((server.address() as { port: number }).port)));
    },
    async close() {
      stopped = true;
      clearInterval(sweeper);
      upstream?.terminate();
      for (const v of viewers) v.ws.terminate();
      wss.close();
      await new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); });
    },
  };
}
