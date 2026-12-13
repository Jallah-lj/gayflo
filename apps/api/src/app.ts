import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ZodError, type ZodType } from 'zod';
import {
  AppError, FILE_LIMITS, SESSION, TEMPLATES, TOKEN, createProjectBody, createShareBody, createTokenBody, importProjectBody, loginStartBody, loginVerifyBody, putFileBody, renameFileBody, renameProjectBody, restoreProjectBody,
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
import { AuthService, BuildService, ProjectService, ShareService, TicketService, audit, who, type Deps } from './services.ts';
import { ActivityService, LogService, TokenService, type TokenActor } from './tokens.ts';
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
  const tokens = new TokenService(deps);
  const logs = new LogService(deps, projects);
  const activity = new ActivityService(deps);
  const stats = { renderedMs: [] as number[] };

  const server = Fastify({ logger: false, trustProxy: cfg.trustProxy, bodyLimit: 3 * 1024 * 1024 });

  /* ------------------------------------------------------------- hooks */
  server.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
    reply.header('Cross-Origin-Resource-Policy', 'same-site');
    // The sign-in endpoints are for people. A request that arrives with an API token there is refused outright (T-34).
    if (req.headers.authorization !== undefined && req.url.startsWith('/v1/auth/')) throw new AppError(403, 'token_not_allowed', 'API tokens cannot use the sign-in endpoints.');
    // T-10: a cookie-authenticated mutation must come from an allow-listed origin.
    if (UNSAFE.has(req.method) && req.url.startsWith('/v1/') && parseCookies(req.headers.cookie)[SESSION.cookieName]) {
      const origin = req.headers.origin;
      if (!origin || !cfg.allowedOrigins.includes(origin)) {
        throw new AppError(403, 'bad_origin', 'Request origin is not allowed');
      }
    }
  });

  server.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof AppError) {
      if (err.status === 429) reply.header('Retry-After', '60');
      if (err.status === 401 && _req.headers.authorization !== undefined) reply.header('WWW-Authenticate', 'Bearer realm="gayflo"');
    }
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
  /**
   * A person at a browser. Refuses a request that carries a bearer token: token-holders must never reach the
   * person-only endpoints (token management, project create/delete, log upload, revert), whatever else the request has.
   */
  async function actor(req: FastifyRequest): Promise<Actor & { kind: 'session'; email: string }> {
    if (req.headers.authorization !== undefined) throw new AppError(403, 'token_not_allowed', 'API tokens cannot do this. It needs a signed-in session.');
    const s = await session(req);
    if (!s) throw unauthorized();
    return { kind: 'session', userId: s.userId, email: s.email };
  }
  /**
   * A person OR an API token. If an Authorization header is present it is the ONLY credential considered: a bad token
   * is a 401, never a quiet fallback to a cookie.
   */
  async function anyActor(req: FastifyRequest): Promise<Actor> {
    const h = req.headers.authorization;
    if (h === undefined) return actor(req);
    const m = /^Bearer (\S+)$/.exec(h);
    const t = m ? await tokens.resolve(m[1]!) : null;
    if (!t) throw new AppError(401, 'invalid_token', 'This token is not valid. It may have expired or been revoked.');
    await tokens.rate(t, req.method, req.ip);
    return t;
  }
  async function tokenOnly(req: FastifyRequest): Promise<TokenActor> {
    const a = await anyActor(req);
    if (a.kind !== 'token') throw new AppError(400, 'token_required', 'This endpoint answers for API tokens. Send the token in an Authorization: Bearer header.');
    return a;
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
  server.get('/v1/projects', async (req) => ({ projects: await projects.listFor(await anyActor(req)) }));
  server.post('/v1/projects', async (req, reply) => {
    const a = await actor(req);
    const b = parse(createProjectBody, req.body);
    reply.status(201);
    return { project: await projects.create(a.userId, b.name, b.template, req.ip) };
  });
  server.post('/v1/projects/import', { bodyLimit: FILE_LIMITS.maxProjectBytes + 1024 * 1024 }, async (req, reply) => {
    const a = await actor(req);
    const b = parse(importProjectBody, req.body);
    reply.status(201);
    return { project: await projects.importProject(a.userId, b.name, b.template, b.files, req.ip) };
  });
  server.put<{ Params: { id: string } }>('/v1/projects/:id/restore', { bodyLimit: FILE_LIMITS.maxProjectBytes + 1024 * 1024 }, async (req) => {
    const b = parse(restoreProjectBody, req.body);
    return projects.restoreProject(await actor(req), req.params.id, b.files, req.ip);
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id', async (req) => {
    const a = await anyActor(req);
    const p = await projects.load(a, req.params.id, 'project.read');
    return { project: projects.view(p), state: await builds.getState(p.id) };
  });
  server.delete<{ Params: { id: string } }>('/v1/projects/:id', async (req, reply) => {
    await projects.remove(await actor(req), req.params.id, req.ip);
    return reply.status(204).send();
  });
  server.patch<{ Params: { id: string } }>('/v1/projects/:id', async (req) => {
    const b = parse(renameProjectBody, req.body);
    return { project: await projects.renameProject(await actor(req), req.params.id, b.name, req.ip) };
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id/export', async (req) => projects.exportProject(await anyActor(req), req.params.id));
  server.get<{ Params: { id: string } }>('/v1/projects/:id/revisions', async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).optional() }), req.query);
    return { revisions: await projects.listRevisions(await anyActor(req), req.params.id, q.limit ?? 50) };
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id/dependencies', async (req) => ({ dependencies: await projects.dependencies(await anyActor(req), req.params.id) }));

  // --- files
  server.get<{ Params: { id: string } }>('/v1/projects/:id/files', async (req) => ({ files: await projects.listFiles(await anyActor(req), req.params.id) }));
  server.get<{ Params: { id: string; '*': string } }>('/v1/projects/:id/files/*', async (req) =>
    projects.readFile(await anyActor(req), req.params.id, req.params['*']),
  );
  server.put<{ Params: { id: string; '*': string } }>('/v1/projects/:id/files/*', async (req) => {
    const b = parse(putFileBody, req.body);
    return projects.writeFile(await anyActor(req), req.params.id, req.params['*'], b.content, req.ip);
  });
  server.delete<{ Params: { id: string; '*': string } }>('/v1/projects/:id/files/*', async (req) =>
    projects.deleteFile(await anyActor(req), req.params.id, req.params['*'], req.ip),
  );
  server.post<{ Params: { id: string } }>('/v1/projects/:id/rename', async (req) => {
    const b = parse(z.object({ from: z.string() }).and(renameFileBody), req.body);
    return projects.renameFile(await anyActor(req), req.params.id, b.from, b.to, req.ip);
  });

  // --- builds, stage, WS ticket
  server.post<{ Params: { id: string } }>('/v1/projects/:id/builds', async (req, reply) => {
    const a = await anyActor(req);
    const p = await projects.load(a, req.params.id, 'build.trigger');
    builds.schedule(p.id);
    if (a.kind === 'token') await audit(deps.db, { userId: p.ownerId, actorKind: 'token', action: 'build.trigger', projectId: p.id, meta: who(a), ip: req.ip });
    return reply.status(202).send({ ok: true });
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id/state', async (req) => {
    const p = await projects.load(await anyActor(req), req.params.id, 'build.read');
    return builds.getState(p.id);
  });
  server.post<{ Params: { id: string } }>('/v1/projects/:id/stage', async (req) => shares.createStage(await actor(req), req.params.id));
  server.post<{ Params: { id: string } }>('/v1/projects/:id/ws-ticket', async (req) => {
    const a = await actor(req);
    const p = await projects.load(a, req.params.id, 'build.read');
    return { ticket: tickets.issue(a.userId, p.id), projectId: p.id };
  });

  // --- share links
  server.get<{ Params: { id: string } }>('/v1/projects/:id/shares', async (req) => ({ shares: await shares.list(await anyActor(req), req.params.id) }));
  server.post<{ Params: { id: string } }>('/v1/projects/:id/shares', async (req, reply) => {
    const b = parse(createShareBody, req.body);
    const a = await anyActor(req);
    if (a.kind === 'token') {
      // A token may share only briefly and never with a password: passwords are a person's decision (G3).
      if (b.password) throw new AppError(403, 'token_not_allowed', 'API tokens cannot set a share password.');
      b.expiresInSeconds = Math.min(b.expiresInSeconds ?? TOKEN.shareDefaultSeconds, TOKEN.shareMaxSeconds);
    }
    reply.status(201);
    const r = await shares.create(a, req.params.id, b, req.ip);
    return { ...r, url: `${cfg.publicPreviewOrigin}/s/${r.token}` };
  });
  server.delete<{ Params: { id: string; shareId: string } }>('/v1/projects/:id/shares/:shareId', async (req, reply) => {
    await shares.revoke(await anyActor(req), req.params.id, req.params.shareId, req.ip);
    return reply.status(204).send();
  });

  // --- links an agent or the CLI can hand to a person
  server.get<{ Params: { id: string } }>('/v1/projects/:id/links', async (req) => {
    const p = await projects.load(await anyActor(req), req.params.id, 'project.read');
    return { editorUrl: `${cfg.publicWebOrigin}/projects/${p.id}`, previewOrigin: cfg.publicPreviewOrigin };
  });

  // --- API tokens (a person manages them; a token can only look at itself or switch itself off)
  server.get('/v1/tokens', async (req) => ({ tokens: await tokens.list((await actor(req)).userId) }));
  server.post('/v1/tokens', async (req, reply) => {
    const a = await actor(req);
    const b = parse(createTokenBody, req.body);
    reply.status(201);
    const r = await tokens.create(a.userId, b, req.ip);
    return { secret: r.secret, token: r.token };
  });
  server.delete<{ Params: { id: string } }>('/v1/tokens/:id', async (req, reply) => {
    await tokens.revoke((await actor(req)).userId, req.params.id, req.ip);
    return reply.status(204).send();
  });
  server.get('/v1/token', async (req) => tokens.introspect(await tokenOnly(req)));
  server.delete('/v1/token', async (req, reply) => {
    await tokens.selfRevoke(await tokenOnly(req), req.ip);
    return reply.status(204).send();
  });
  server.get('/v1/activity', async (req) => {
    const a = await actor(req);
    const q = parse(z.object({ projectId: z.string().regex(/^[0-9a-f-]{36}$/).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }), req.query);
    return { activity: await activity.list(a.userId, q) };
  });
  server.post<{ Params: { id: string; changeId: string } }>('/v1/projects/:id/changes/:changeId/revert', async (req) =>
    projects.revertChange(await actor(req), req.params.id, req.params.changeId, req.ip),
  );

  // --- logs: the workbench uploads (person), tokens with logs:read and people read
  server.get<{ Params: { id: string } }>('/v1/projects/:id/logs/status', async (req) => logs.status(await actor(req), req.params.id));
  server.post<{ Params: { id: string } }>('/v1/projects/:id/logs', async (req) => {
    const b = parse(z.object({ events: z.array(z.unknown()).max(200) }), req.body);
    return logs.ingest(await actor(req), req.params.id, b.events);
  });
  server.get<{ Params: { id: string } }>('/v1/projects/:id/logs', async (req) => {
    const a = await anyActor(req);
    const q = parse(
      z.object({
        kind: z.enum(['console', 'network']).optional(),
        after: z.coerce.number().int().min(0).optional(),
        tail: z.coerce.number().int().min(1).max(500).optional(),
        limit: z.coerce.number().int().min(1).max(500).optional(),
      }),
      req.query,
    );
    return logs.read(a, req.params.id, q);
  });
  server.delete<{ Params: { id: string } }>('/v1/projects/:id/logs', async (req) => logs.clear(await actor(req), req.params.id));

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
