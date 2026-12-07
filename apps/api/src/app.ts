import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ZodError, type ZodType } from 'zod';
import {
  AppError, SESSION, TEMPLATES, createProjectBody, createShareBody, loginStartBody, loginVerifyBody, putFileBody, renameFileBody,
  safeEqual, sha256, unauthorized, badRequest, type Actor,
} from '@gayflo/core';
import { openDb, type OpenedDb } from '@gayflo/db';
import { FsObjectStore, vendorKey, type ObjectStore } from '@gayflo/storage';
import { buildVendor } from '@gayflo/bundler';
import { TEMPLATE_INFO } from '@gayflo/templates';
import { ProcessRuntime, type WorkerRuntime } from '@gayflo/worker';
import { z } from 'zod';
import { loadConfig, type Config } from './config.ts';
import { Hub } from './hub.ts';
import { AuthService, BuildService, ProjectService, ShareService, TicketService, type Deps } from './services.ts';
import { parseCookies, serializeCookie } from './util.ts';

export interface AppOptions {
  cfg?: Config;
  db?: OpenedDb;
  store?: ObjectStore;
  runtime?: WorkerRuntime;
  quiet?: boolean;
  helloTimeoutMs?: number;
}

export interface App {
  server: FastifyInstance;
  hub: Hub;
  builds: BuildService;
  cfg: Config;
  vendorHash: string;
  stats: { renderedMs: number[] };
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parse<T>(schema: ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw badRequest(r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), 'invalid_request');
  return r.data;
}

export async function createApp(opts: AppOptions = {}): Promise<App> {
  const cfg = opts.cfg ?? loadConfig();
  const opened = opts.db ?? (await openDb(cfg.dataDir ? join(cfg.dataDir, 'pg') : null));
  const store = opts.store ?? new FsObjectStore(cfg.dataDir ? join(cfg.dataDir, 'objects') : mkdtempSync(join(tmpdir(), 'gf-objects-')));
  const runtime = opts.runtime ?? new ProcessRuntime();

  // The vendor bundle (react, react-dom, react-native-web) is built once per toolchain and shared by every project.
  const vendor = await buildVendor();
  await store.put(vendorKey(vendor.hash), vendor.code);

  const log = (msg: string, extra?: Record<string, unknown>) => {
    if (!opts.quiet) console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));
  };

  const tickets = new TicketService();
  let builds!: BuildService;
  const hub = new Hub({
    allowedOrigins: cfg.allowedOrigins,
    internalSecret: cfg.internalSecret,
    redeemTicket: (t, p) => tickets.redeem(t, p),
    getState: (id) => builds.getState(id),
    helloTimeoutMs: opts.helloTimeoutMs,
  });
  const deps: Deps = { db: opened.db, store, runtime, hub, cfg, vendorHash: vendor.hash, log };
  builds = new BuildService(deps);
  const auth = new AuthService(deps);
  const projects = new ProjectService(deps, builds);
  const shares = new ShareService(deps, projects);
  const stats = { renderedMs: [] as number[] };

  const server = Fastify({ logger: false, trustProxy: cfg.trustProxy, bodyLimit: 3 * 1024 * 1024 });

  /* ------------------------------------------------------------- hooks */
  server.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
    reply.header('Cross-Origin-Resource-Policy', 'same-site');
    // T-10: a cookie-authenticated mutation must come from an allow-listed origin.
    if (UNSAFE.has(req.method) && req.url.startsWith('/v1/') && parseCookies(req.headers.cookie)[SESSION.cookieName]) {
      const origin = req.headers.origin;
      if (!origin || !cfg.allowedOrigins.includes(origin)) {
        throw new AppError(403, 'bad_origin', 'Request origin is not allowed');
      }
    }
  });

  server.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ error: { code: err.code, message: err.message } });
    if (err instanceof ZodError) return reply.status(400).send({ error: { code: 'invalid_request', message: err.message } });
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: { code: e.code ?? 'bad_request', message: e.statusCode === 413 ? 'Request body is too large' : 'Bad request' } });
    }
    log('unhandled error', { error: String(e.message ?? err) });
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong on our side.' } });
  });
  server.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } }));

  const cookieOf = (req: FastifyRequest) => parseCookies(req.headers.cookie)[SESSION.cookieName];
  async function session(req: FastifyRequest) {
    return auth.resolveSession(cookieOf(req));
  }
  async function actor(req: FastifyRequest): Promise<Actor & { kind: 'session'; email: string }> {
    const s = await session(req);
    if (!s) throw unauthorized();
    return { kind: 'session', userId: s.userId, email: s.email };
  }
  const requireInternal = async (req: FastifyRequest) => {
    const given = String(req.headers['x-internal-secret'] ?? '');
    if (!safeEqual(sha256(given), sha256(cfg.internalSecret))) throw new AppError(403, 'forbidden', 'Forbidden');
  };

  /* ------------------------------------------------------------ routes */
  server.get('/healthz', async () => ({ ok: true, runtime: runtime.kind, hub: hub.stats }));

  server.get('/v1/templates', async () => TEMPLATES.map((id) => ({ id, ...TEMPLATE_INFO[id] })));

  // --- auth
  server.post('/v1/auth/start', async (req) => {
    const { email } = parse(loginStartBody, req.body);
    const r = await auth.start(email, req.ip);
    return { ok: true, ...r };
  });
  server.post('/v1/auth/verify', async (req, reply) => {
    const { email, code } = parse(loginVerifyBody, req.body);
    const r = await auth.verify(email, code, req.ip, req.headers['user-agent']);
    reply.header('Set-Cookie', serializeCookie(SESSION.cookieName, r.cookie, { maxAgeSec: Math.floor(SESSION.ttlMs / 1000), secure: cfg.secureCookies }));
    return { user: r.user };
  });
  server.post('/v1/auth/logout', async (req, reply) => {
    await auth.logout(cookieOf(req));
    reply.header('Set-Cookie', serializeCookie(SESSION.cookieName, '', { maxAgeSec: 0, secure: cfg.secureCookies }));
    return { ok: true };
  });
  server.get('/v1/me', async (req) => {
    const a = await actor(req);
    return { user: { id: a.userId, email: a.email } };
  });

  // --- projects
  server.get('/v1/projects', async (req) => ({ projects: await projects.list((await actor(req)).userId) }));
  server.post('/v1/projects', async (req, reply) => {
    const a = await actor(req);
    const b = parse(createProjectBody, req.body);
    reply.status(201);
    return { project: await projects.create(a.userId, b.name, b.template, req.ip) };
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id', async (req) => {
    const a = await actor(req);
    const p = await projects.load(a, req.params.id, 'project.read');
    return { project: projects.view(p), state: await builds.getState(p.id) };
  });
  server.delete<{ Params: { id: string } }>('/v1/projects/:id', async (req, reply) => {
    await projects.remove(await actor(req), req.params.id, req.ip);
    return reply.status(204).send();
  });

  // --- files
  server.get<{ Params: { id: string } }>('/v1/projects/:id/files', async (req) => ({ files: await projects.listFiles(await actor(req), req.params.id) }));
  server.get<{ Params: { id: string; '*': string } }>('/v1/projects/:id/files/*', async (req) =>
    projects.readFile(await actor(req), req.params.id, req.params['*']),
  );
  server.put<{ Params: { id: string; '*': string } }>('/v1/projects/:id/files/*', async (req) => {
    const b = parse(putFileBody, req.body);
    return projects.writeFile(await actor(req), req.params.id, req.params['*'], b.content, req.ip);
  });
  server.delete<{ Params: { id: string; '*': string } }>('/v1/projects/:id/files/*', async (req) =>
    projects.deleteFile(await actor(req), req.params.id, req.params['*'], req.ip),
  );
  server.post<{ Params: { id: string } }>('/v1/projects/:id/rename', async (req) => {
    const b = parse(z.object({ from: z.string() }).and(renameFileBody), req.body);
    return projects.renameFile(await actor(req), req.params.id, b.from, b.to, req.ip);
  });

  // --- builds, stage, WS ticket
  server.post<{ Params: { id: string } }>('/v1/projects/:id/builds', async (req, reply) => {
    const p = await projects.load(await actor(req), req.params.id, 'build.trigger');
    builds.schedule(p.id);
    return reply.status(202).send({ ok: true });
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id/state', async (req) => {
    const p = await projects.load(await actor(req), req.params.id, 'build.read');
    return builds.getState(p.id);
  });
  server.post<{ Params: { id: string } }>('/v1/projects/:id/stage', async (req) => shares.createStage(await actor(req), req.params.id));
  server.post<{ Params: { id: string } }>('/v1/projects/:id/ws-ticket', async (req) => {
    const a = await actor(req);
    const p = await projects.load(a, req.params.id, 'build.read');
    return { ticket: tickets.issue(a.userId, p.id), projectId: p.id };
  });

  // --- share links
  server.get<{ Params: { id: string } }>('/v1/projects/:id/shares', async (req) => ({ shares: await shares.list(await actor(req), req.params.id) }));
  server.post<{ Params: { id: string } }>('/v1/projects/:id/shares', async (req, reply) => {
    const b = parse(createShareBody, req.body);
    reply.status(201);
    return shares.create(await actor(req), req.params.id, b, req.ip);
  });
  server.delete<{ Params: { id: string; shareId: string } }>('/v1/projects/:id/shares/:shareId', async (req, reply) => {
    await shares.revoke(await actor(req), req.params.id, req.params.shareId, req.ip);
    return reply.status(204).send();
  });

  // --- internal (preview server only)
  server.post('/internal/share/resolve', { preHandler: requireInternal }, async (req) => {
    const b = parse(z.object({ token: z.string().max(200), password: z.string().max(128).optional(), unlocked: z.boolean().optional(), countView: z.boolean().optional(), ip: z.string().max(64) }), req.body);
    const r = await shares.resolve(b.token, { password: b.password, unlocked: b.unlocked, countView: b.countView, ip: b.ip });
    if (!r) return { ok: false };
    const state = await builds.getState(r.projectId);
    return { ok: true, ...r, publish: r.needsPassword && !r.passwordOk ? null : state.publish, state: r.needsPassword && !r.passwordOk ? null : state };
  });
  server.post('/internal/rendered', { preHandler: requireInternal }, async (req) => {
    const b = parse(z.object({ rev: z.number().int(), ms: z.number().min(0).max(120_000) }), req.body);
    stats.renderedMs.push(b.ms);
    if (stats.renderedMs.length > 1000) stats.renderedMs.shift();
    return { ok: true };
  });

  hub.attach(server.server);

  return {
    server, hub, builds, cfg, vendorHash: vendor.hash, stats,
    async listen(port = cfg.port, host = cfg.host) {
      await server.listen({ port, host });
      const addr = server.server.address();
      return typeof addr === 'object' && addr ? addr.port : port;
    },
    async close() {
      await builds.whenIdle();
      hub.close();
      await server.close();
      if (!opts.db) await opened.close();
    },
  };
}

export type { FastifyReply };
