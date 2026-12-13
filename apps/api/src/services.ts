import {
  FILE_LIMITS, LOGIN, SESSION, badRequest, forbidden, notFound, randomSecret, safeEqual, sha256, sha256Hex, sixDigitCode, tooMany,
  unauthorized, uuidv7, normalizePath, assetContentError, decide, AppError, CHANGES, type Actor, type Diagnostic, type ProjectState, type PublishInfo, type TemplateId, type BuildStatus,
} from '@gayflo/core';
import { and, asc, desc, eq, inArray, isNull, schema, sql, type Db } from '@gayflo/db';
import { bundleKey, type ObjectStore } from '@gayflo/storage';
import { SUPPORTED_IMPORTS, TOOLCHAIN_VERSION } from '@gayflo/bundler';
import { loadTemplate } from '@gayflo/templates';
import type { WorkerRuntime } from '@gayflo/worker';
import type { Hub } from './hub.ts';
import { RateLimiter, hashPassword, ipPrefix, verifyPassword } from './util.ts';
import type { Config } from './config.ts';

const { users, sessions, loginChallenges, projects, projectFiles, revisions, builds, shareLinks, auditEvents, changeLog } = schema;

/** Extra audit detail for token actors, so the activity list can say WHICH token did it. */
export const who = (a: Actor): Record<string, unknown> => (a.kind === 'token' ? { tokenId: a.tokenId } : {});

export interface DependencyReport {
  dependencies: { name: string; supported: boolean; files: string[] }[];
  assets: { path: string; kind: 'text' | 'image' }[];
  supportedImports: readonly string[];
}

export interface Deps {
  db: Db;
  store: ObjectStore;
  runtime: WorkerRuntime;
  hub: Hub;
  cfg: Config;
  vendorHash: string;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

/* ------------------------------------------------------------------ audit */
export async function audit(
  db: Db,
  e: { userId?: string | null; actorKind: 'session' | 'token' | 'share' | 'system'; action: string; projectId?: string | null; meta?: Record<string, unknown>; ip?: string },
) {
  await db.insert(auditEvents).values({
    id: uuidv7(),
    userId: e.userId ?? null,
    actorKind: e.actorKind,
    action: e.action,
    projectId: e.projectId ?? null,
    meta: e.meta ?? {},
    ipPrefix: ipPrefix(e.ip),
  });
}

/* ------------------------------------------------------------------- auth */
export class AuthService {
  private startByEmail = new RateLimiter(5, 10 * 60_000);
  private startByIp = new RateLimiter(30, 10 * 60_000);
  private verifyByIp = new RateLimiter(20, 10 * 60_000);

  constructor(private readonly d: Deps) {}

  private allowed(email: string): boolean {
    const list = this.d.cfg.allowedEmails;
    return !list || list.includes(email);
  }

  /** Always answers the same way for known, unknown and disallowed emails (T-12: no enumeration). */
  async start(email: string, ip: string): Promise<{ devCode?: string }> {
    if (!this.startByIp.take(ip) || !this.startByEmail.take(email)) throw tooMany();
    if (!this.allowed(email)) return {};
    const id = uuidv7();
    const code = sixDigitCode();
    await this.d.db.insert(loginChallenges).values({
      id,
      email,
      codeHash: sha256Hex(`${id}:${code}`),
      expiresAt: new Date(Date.now() + LOGIN.codeTtlMs),
    });
    // No email transport exists in Phase 1. Sign-in therefore only works with DEV_ECHO_CODE (refused in production).
    return this.d.cfg.devEchoCode ? { devCode: code } : {};
  }

  async verify(email: string, code: string, ip: string, userAgent: string | undefined) {
    if (!this.verifyByIp.take(ip)) throw tooMany();
    const bad = () => badRequest('That code is wrong or has expired. Request a new one.', 'invalid_code');
    if (!this.allowed(email)) throw bad();
    const [ch] = await this.d.db
      .select()
      .from(loginChallenges)
      .where(and(eq(loginChallenges.email, email), isNull(loginChallenges.consumedAt), sql`${loginChallenges.expiresAt} > now()`))
      .orderBy(desc(loginChallenges.createdAt))
      .limit(1);
    if (!ch) throw bad();
    // Count the attempt BEFORE comparing, so parallel guesses can't beat the limit.
    const [after] = await this.d.db
      .update(loginChallenges)
      .set({ attempts: sql`${loginChallenges.attempts} + 1` })
      .where(and(eq(loginChallenges.id, ch.id), sql`${loginChallenges.attempts} < ${LOGIN.maxAttempts}`))
      .returning({ attempts: loginChallenges.attempts });
    if (!after) throw bad();
    if (!safeEqual(Buffer.from(ch.codeHash), Buffer.from(sha256Hex(`${ch.id}:${code}`)))) throw bad();
    const [consumed] = await this.d.db
      .update(loginChallenges)
      .set({ consumedAt: new Date() })
      .where(and(eq(loginChallenges.id, ch.id), isNull(loginChallenges.consumedAt)))
      .returning({ id: loginChallenges.id });
    if (!consumed) throw bad();

    let [user] = await this.d.db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      [user] = await this.d.db.insert(users).values({ id: uuidv7(), email }).onConflictDoNothing().returning();
      if (!user) [user] = await this.d.db.select().from(users).where(eq(users.email, email)).limit(1);
    }
    if (!user || user.status !== 'active') throw bad();

    const secret = randomSecret(32);
    await this.d.db.insert(sessions).values({
      id: uuidv7(),
      userId: user.id,
      secretHash: sha256Hex(secret),
      expiresAt: new Date(Date.now() + SESSION.ttlMs),
      userAgent: userAgent?.slice(0, 200) ?? null,
      ipPrefix: ipPrefix(ip),
    });
    await audit(this.d.db, { userId: user.id, actorKind: 'session', action: 'auth.login', ip });
    return { user: { id: user.id, email: user.email }, cookie: secret };
  }

  async resolveSession(cookie: string | undefined): Promise<{ userId: string; email: string } | null> {
    if (!cookie) return null;
    const [row] = await this.d.db
      .select({ id: sessions.id, userId: sessions.userId, email: users.email, status: users.status, lastSeenAt: sessions.lastSeenAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.secretHash, sha256Hex(cookie)), sql`${sessions.expiresAt} > now()`))
      .limit(1);
    if (!row || row.status !== 'active') return null;
    if (Date.now() - row.lastSeenAt.getTime() > 5 * 60_000) {
      await this.d.db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, row.id));
    }
    return { userId: row.userId, email: row.email };
  }

  async logout(cookie: string | undefined) {
    if (cookie) await this.d.db.delete(sessions).where(eq(sessions.secretHash, sha256Hex(cookie)));
  }
}

/* --------------------------------------------------------------- projects */
export class ProjectService {
  constructor(
    private readonly d: Deps,
    private readonly builds: BuildService,
  ) {}

  /** 404 for both "missing" and "not yours": a stranger must not learn which project ids exist. */
  async load(actor: Actor | null, projectId: string, action: Parameters<typeof decide>[1]) {
    if (!actor) throw unauthorized();
    if (!/^[0-9a-f-]{36}$/.test(projectId)) throw notFound('Project not found');
    const [p] = await this.d.db.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).limit(1);
    if (!p) throw notFound('Project not found');
    const d = decide(actor, action, { ownerId: p.ownerId, projectId: p.id });
    if (!d.ok) {
      // A token that is allowed the project but lacks the scope is told exactly which scope, so an agent can explain it.
      if (d.reason === 'insufficient_scope') throw new AppError(403, 'insufficient_scope', `This token cannot do that. It needs the "${d.required.join('" or "')}" scope.`);
      if (d.reason === 'not_allowed' && actor.kind === 'token') throw new AppError(403, 'token_not_allowed', 'API tokens cannot do this. It needs a signed-in session.');
      throw notFound('Project not found');
    }
    return p;
  }

  /** The project list for whoever is asking. A token sees only the projects it was given. */
  async listFor(actor: Actor) {
    const d = decide(actor, 'project.list');
    if (!d.ok) {
      if (d.reason === 'insufficient_scope') throw new AppError(403, 'insufficient_scope', `This token cannot do that. It needs the "${d.required.join('" or "')}" scope.`);
      throw unauthorized();
    }
    if (actor.kind === 'session') return this.list(actor.userId);
    if (actor.kind === 'token') return this.list(actor.userId, actor.projectIds);
    throw unauthorized();
  }

  async list(userId: string, only: readonly string[] | 'all' = 'all') {
    if (only !== 'all' && only.length === 0) return [];
    const rows = await this.d.db
      .select()
      .from(projects)
      .where(and(eq(projects.ownerId, userId), isNull(projects.deletedAt), only === 'all' ? undefined : inArray(projects.id, [...only])))
      .orderBy(desc(projects.updatedAt));
    const out = [];
    for (const p of rows) {
      const state = await this.builds.getState(p.id);
      const [{ n } = { n: 0 }] = await this.d.db
        .select({ n: sql<number>`count(*)::int` })
        .from(shareLinks)
        .where(and(eq(shareLinks.projectId, p.id), eq(shareLinks.kind, 'share'), isNull(shareLinks.revokedAt), sql`(${shareLinks.expiresAt} is null or ${shareLinks.expiresAt} > now())`));
      out.push({ ...this.view(p), build: { status: state.status, rev: state.rev }, activeShares: n });
    }
    return out;
  }

  view(p: typeof projects.$inferSelect) {
    return { id: p.id, name: p.name, template: p.template, headRev: p.headRev, createdAt: p.createdAt, updatedAt: p.updatedAt, bytesTotal: p.bytesTotal };
  }

  async create(userId: string, name: string, template: TemplateId, ip: string) {
    const files = loadTemplate(template);
    const id = uuidv7();
    try {
      await this.d.db.transaction(async (tx) => {
        const bytes = Object.values(files).reduce((n, c) => n + Buffer.byteLength(c), 0);
        await tx.insert(projects).values({ id, ownerId: userId, name, template, headRev: 1, bytesTotal: bytes });
        for (const [path, content] of Object.entries(files)) {
          await tx.insert(projectFiles).values({ projectId: id, path, content, size: Buffer.byteLength(content), sha256: sha256Hex(content) });
        }
        await tx.insert(revisions).values({ id: uuidv7(), projectId: id, n: 1, authorKind: 'user', authorId: userId, summary: `Created from template ${template}` });
      });
    } catch (e) {
      if (/projects_owner_name_uq|duplicate key/.test(String((e as Error).message) + String((e as { cause?: Error }).cause?.message ?? ''))) {
        throw new AppError(409, 'name_taken', `You already have a project called "${name}".`);
      }
      throw e;
    }
    await audit(this.d.db, { userId, actorKind: 'session', action: 'project.create', projectId: id, meta: { template }, ip });
    this.builds.schedule(id);
    const [p] = await this.d.db.select().from(projects).where(eq(projects.id, id));
    return this.view(p!);
  }

  /** Create a project from a JSON archive. Paths and size limits are rechecked server-side. */
  async importProject(userId: string, name: string, template: TemplateId, input: { path: string; content: string }[], ip: string) {
    const files: { path: string; content: string }[] = [];
    const seen = new Set<string>();
    let bytes = 0;
    for (const file of input) {
      const n = normalizePath(file.path);
      if (!n.ok) throw badRequest(`${file.path}: ${n.reason}`, 'bad_path');
      const assetError = assetContentError(n.path, file.content);
      if (assetError) throw badRequest(`${file.path}: ${assetError}`, 'bad_asset');
      const key = n.path.toLowerCase();
      if (seen.has(key)) throw new AppError(409, 'path_conflict', `The archive contains ${file.path} more than once.`);
      seen.add(key);
      const size = Buffer.byteLength(file.content);
      if (size > FILE_LIMITS.maxFileBytes) throw new AppError(413, 'file_too_large', `File ${n.path} is larger than 2 MB`);
      bytes += size;
      if (bytes > FILE_LIMITS.maxProjectBytes) throw new AppError(413, 'project_too_large', 'Projects are limited to 20 MB');
      files.push({ path: n.path, content: file.content });
    }
    const id = uuidv7();
    try {
      await this.d.db.transaction(async (tx) => {
        await tx.insert(projects).values({ id, ownerId: userId, name, template, headRev: 1, bytesTotal: bytes });
        for (const file of files) {
          await tx.insert(projectFiles).values({ projectId: id, path: file.path, content: file.content, size: Buffer.byteLength(file.content), sha256: sha256Hex(file.content) });
        }
        await tx.insert(revisions).values({ id: uuidv7(), projectId: id, n: 1, authorKind: 'user', authorId: userId, summary: 'Imported project archive' });
      });
    } catch (e) {
      if (/projects_owner_name_uq|duplicate key/.test(String((e as Error).message) + String((e as { cause?: Error }).cause?.message ?? ''))) {
        throw new AppError(409, 'name_taken', `You already have a project called "${name}".`);
      }
      throw e;
    }
    await audit(this.d.db, { userId, actorKind: 'session', action: 'project.import', projectId: id, meta: { template, files: files.length, bytes }, ip });
    this.builds.schedule(id);
    const [p] = await this.d.db.select().from(projects).where(eq(projects.id, id));
    return this.view(p!);
  }

  /** Replace a project from a previously exported archive. This is a local backup restore, not a merge. */
  async restoreProject(actor: Actor, projectId: string, input: { path: string; content: string }[], ip: string) {
    const p = await this.load(actor, projectId, 'file.write');
    const files: { path: string; content: string }[] = [];
    const seen = new Set<string>();
    let bytes = 0;
    for (const file of input) {
      const n = normalizePath(file.path);
      if (!n.ok) throw badRequest(`${file.path}: ${n.reason}`, 'bad_path');
      const assetError = assetContentError(n.path, file.content);
      if (assetError) throw badRequest(`${file.path}: ${assetError}`, 'bad_asset');
      const key = n.path.toLowerCase();
      if (seen.has(key)) throw new AppError(409, 'path_conflict', `The archive contains ${file.path} more than once.`);
      seen.add(key);
      const size = Buffer.byteLength(file.content);
      if (size > FILE_LIMITS.maxFileBytes) throw new AppError(413, 'file_too_large', `File ${n.path} is larger than 2 MB`);
      bytes += size;
      if (bytes > FILE_LIMITS.maxProjectBytes) throw new AppError(413, 'project_too_large', 'Projects are limited to 20 MB');
      files.push({ path: n.path, content: file.content });
    }
    const rev = await this.d.db.transaction(async (tx) => {
      await tx.delete(projectFiles).where(eq(projectFiles.projectId, p.id));
      for (const file of files) {
        await tx.insert(projectFiles).values({ projectId: p.id, path: file.path, content: file.content, size: Buffer.byteLength(file.content), sha256: sha256Hex(file.content) });
      }
      return this.bump(tx, p.id, bytes, actor, 'Restored from local backup');
    });
    await audit(this.d.db, { userId: p.ownerId, actorKind: actor.kind, action: 'project.restore', projectId: p.id, meta: { files: files.length, bytes, ...who(actor) }, ip });
    this.builds.schedule(p.id);
    return { rev };
  }

  async exportProject(actor: Actor, projectId: string) {
    const p = await this.load(actor, projectId, 'file.read');
    const files = await this.d.db.select({ path: projectFiles.path, content: projectFiles.content }).from(projectFiles)
      .where(eq(projectFiles.projectId, p.id)).orderBy(asc(projectFiles.path));
    return { format: 'gayflo-project', version: 1, name: p.name, template: p.template, exportedAt: new Date().toISOString(), files };
  }

  async listRevisions(actor: Actor, projectId: string, limit = 50) {
    const p = await this.load(actor, projectId, 'project.read');
    return this.d.db.select({ id: revisions.id, n: revisions.n, authorKind: revisions.authorKind, summary: revisions.summary, createdAt: revisions.createdAt })
      .from(revisions).where(eq(revisions.projectId, p.id)).orderBy(desc(revisions.n)).limit(limit);
  }

  async dependencies(actor: Actor, projectId: string): Promise<DependencyReport> {
    const p = await this.load(actor, projectId, 'file.read');
    const rows = await this.d.db.select({ path: projectFiles.path, content: projectFiles.content })
      .from(projectFiles).where(eq(projectFiles.projectId, p.id)).orderBy(asc(projectFiles.path));
    const found = new Map<string, Set<string>>();
    const assets: { path: string; kind: 'text' | 'image' }[] = [];
    const sourceExt = new Set(['.ts', '.tsx', '.js', '.jsx']);
    const importPattern = /(?:from\s*|import\s*|require\s*\()(['"])([^'"]+)\1/g;
    for (const row of rows) {
      const ext = row.path.slice(row.path.lastIndexOf('.')).toLowerCase();
      if (!sourceExt.has(ext)) {
        assets.push({ path: row.path, kind: ['.svg', '.png', '.jpg', '.jpeg'].includes(ext) ? 'image' : 'text' });
        continue;
      }
      for (const match of row.content.matchAll(importPattern)) {
        const raw = match[2]!;
        if (raw.startsWith('.') || raw.startsWith('/') || raw.startsWith('#')) continue;
        const name = raw.startsWith('@') ? raw.split('/').slice(0, 2).join('/') : raw.split('/')[0]!;
        const files = found.get(name) ?? new Set<string>();
        files.add(row.path);
        found.set(name, files);
      }
    }
    return {
      dependencies: [...found.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, files]) => ({ name, supported: (SUPPORTED_IMPORTS as readonly string[]).includes(name), files: [...files].sort() })),
      assets,
      supportedImports: SUPPORTED_IMPORTS,
    };
  }

  async remove(actor: Actor, projectId: string, ip: string) {
    const p = await this.load(actor, projectId, 'project.delete');
    await this.d.db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, p.id));
    await this.d.db.update(shareLinks).set({ revokedAt: new Date() }).where(and(eq(shareLinks.projectId, p.id), isNull(shareLinks.revokedAt)));
    await audit(this.d.db, { userId: p.ownerId, actorKind: 'session', action: 'project.delete', projectId: p.id, ip });
  }

  async renameProject(actor: Actor, projectId: string, name: string, ip: string) {
    const p = await this.load(actor, projectId, 'project.read');
    if (p.name === name) return this.view(p);
    try {
      const [updated] = await this.d.db.update(projects).set({ name, updatedAt: new Date() }).where(eq(projects.id, p.id)).returning();
      await audit(this.d.db, { userId: p.ownerId, actorKind: 'session', action: 'project.rename', projectId: p.id, meta: { from: p.name, to: name }, ip });
      return this.view(updated!);
    } catch (e) {
      if (/projects_owner_name_uq|duplicate key/.test(String((e as Error).message) + String((e as { cause?: Error }).cause?.message ?? ''))) {
        throw new AppError(409, 'name_taken', `You already have a project called "${name}".`);
      }
      throw e;
    }
  }

  async listFiles(actor: Actor, projectId: string) {
    const p = await this.load(actor, projectId, 'file.read');
    return this.d.db
      .select({ path: projectFiles.path, size: projectFiles.size, sha256: projectFiles.sha256, updatedAt: projectFiles.updatedAt })
      .from(projectFiles)
      .where(eq(projectFiles.projectId, p.id))
      .orderBy(asc(projectFiles.path));
  }

  async readFile(actor: Actor, projectId: string, rawPath: string) {
    const p = await this.load(actor, projectId, 'file.read');
    const n = normalizePath(rawPath);
    if (!n.ok) throw badRequest(n.reason, 'bad_path');
    const [f] = await this.d.db.select().from(projectFiles).where(and(eq(projectFiles.projectId, p.id), eq(projectFiles.path, n.path))).limit(1);
    if (!f) throw notFound('File not found');
    return { path: f.path, content: f.content, size: f.size };
  }

  async writeFile(actor: Actor, projectId: string, rawPath: string, content: string, ip: string) {
    const p = await this.load(actor, projectId, 'file.write');
    const n = normalizePath(rawPath);
    if (!n.ok) throw badRequest(n.reason, 'bad_path');
    const assetError = assetContentError(n.path, content);
    if (assetError) throw badRequest(assetError, 'bad_asset');
    const size = Buffer.byteLength(content);
    if (size > FILE_LIMITS.maxFileBytes) throw new AppError(413, 'file_too_large', 'File is larger than 2 MB');
    const rev = await this.d.db.transaction(async (tx) => {
      const existing = await tx.select().from(projectFiles).where(eq(projectFiles.projectId, p.id));
      const same = existing.find((f) => f.path === n.path);
      const clash = existing.find((f) => f.path !== n.path && f.path.toLowerCase() === n.path.toLowerCase());
      if (clash) throw new AppError(409, 'path_conflict', `"${clash.path}" already exists with different capitalisation.`);
      if (!same && existing.length >= FILE_LIMITS.maxFiles) throw new AppError(413, 'too_many_files', 'Projects are limited to 500 files');
      const total = existing.reduce((s, f) => s + f.size, 0) - (same?.size ?? 0) + size;
      if (total > FILE_LIMITS.maxProjectBytes) throw new AppError(413, 'project_too_large', 'Projects are limited to 20 MB');
      const hash = sha256Hex(content);
      if (same && same.sha256 === hash) return null; // identical content: no new revision, no rebuild
      await tx
        .insert(projectFiles)
        .values({ projectId: p.id, path: n.path, content, size, sha256: hash })
        .onConflictDoUpdate({ target: [projectFiles.projectId, projectFiles.path], set: { content, size, sha256: hash, updatedAt: new Date() } });
      const rev = await this.bump(tx, p.id, total, actor, same ? `Edited ${n.path}` : `Created ${n.path}`);
      return { rev, before: same ? { exists: true as const, content: same.content } : { exists: false as const, content: null }, hash };
    });
    if (rev === null) return { rev: p.headRev, unchanged: true };
    if (actor.kind === 'token') await this.recordChange(p.id, actor.tokenId, rev.rev, 'write', n.path, null, rev.before, rev.hash);
    await audit(this.d.db, { userId: p.ownerId, actorKind: actor.kind, action: 'file.write', projectId: p.id, meta: { path: n.path, bytes: size, ...who(actor) }, ip });
    this.builds.schedule(p.id);
    return { rev: rev.rev, unchanged: false };
  }

  async deleteFile(actor: Actor, projectId: string, rawPath: string, ip: string) {
    const p = await this.load(actor, projectId, 'file.delete');
    const n = normalizePath(rawPath);
    if (!n.ok) throw badRequest(n.reason, 'bad_path');
    const rev = await this.d.db.transaction(async (tx) => {
      const gone = await tx.delete(projectFiles).where(and(eq(projectFiles.projectId, p.id), eq(projectFiles.path, n.path))).returning({ size: projectFiles.size, content: projectFiles.content });
      if (!gone.length) throw notFound('File not found');
      const rev = await this.bump(tx, p.id, p.bytesTotal - gone[0]!.size, actor, `Deleted ${n.path}`);
      return { rev, content: gone[0]!.content };
    });
    if (actor.kind === 'token') await this.recordChange(p.id, actor.tokenId, rev.rev, 'delete', n.path, null, { exists: true, content: rev.content }, null);
    await audit(this.d.db, { userId: p.ownerId, actorKind: actor.kind, action: 'file.delete', projectId: p.id, meta: { path: n.path, ...who(actor) }, ip });
    this.builds.schedule(p.id);
    return { rev: rev.rev };
  }

  async renameFile(actor: Actor, projectId: string, from: string, to: string, ip: string) {
    const p = await this.load(actor, projectId, 'file.write');
    const a = normalizePath(from);
    const b = normalizePath(to);
    if (!a.ok) throw badRequest(a.reason, 'bad_path');
    if (!b.ok) throw badRequest(b.reason, 'bad_path');
    const rev = await this.d.db.transaction(async (tx) => {
      const files = await tx.select().from(projectFiles).where(eq(projectFiles.projectId, p.id));
      const src = files.find((f) => f.path === a.path);
      if (!src) throw notFound('File not found');
      if (files.some((f) => f.path !== a.path && f.path.toLowerCase() === b.path.toLowerCase())) throw new AppError(409, 'path_conflict', `"${b.path}" already exists.`);
      await tx.update(projectFiles).set({ path: b.path, updatedAt: new Date() }).where(and(eq(projectFiles.projectId, p.id), eq(projectFiles.path, a.path)));
      return this.bump(tx, p.id, p.bytesTotal, actor, `Renamed ${a.path} to ${b.path}`);
    });
    if (actor.kind === 'token') await this.recordChange(p.id, actor.tokenId, rev, 'rename', a.path, b.path, { exists: true, content: null }, null);
    await audit(this.d.db, { userId: p.ownerId, actorKind: actor.kind, action: 'file.rename', projectId: p.id, meta: { from: a.path, to: b.path, ...who(actor) }, ip });
    this.builds.schedule(p.id);
    return { rev };
  }

  /** What a token just did, plus what is needed to put it back (T-30 mitigation 5). Bounded by count and age. */
  private async recordChange(
    projectId: string, tokenId: string, rev: number, op: 'write' | 'delete' | 'rename', path: string, toPath: string | null,
    before: { exists: boolean; content: string | null }, afterSha: string | null,
  ) {
    const keepBefore = before.exists && before.content !== null && Buffer.byteLength(before.content) <= CHANGES.beforeMaxBytes;
    const revertable = op === 'rename' || !before.exists || keepBefore;
    await this.d.db.insert(changeLog).values({
      id: uuidv7(), projectId, tokenId, rev, op, path, toPath, beforeExists: before.exists, beforeContent: keepBefore ? before.content : null, afterSha, revertable,
    });
    await this.d.db.execute(sql`delete from change_log where project_id = ${projectId} and (created_at < now() - make_interval(days => ${CHANGES.keepDays})
      or id not in (select id from change_log where project_id = ${projectId} order by created_at desc, id desc limit ${CHANGES.keep}))`);
  }

  private async getFile(projectId: string, path: string) {
    const [f] = await this.d.db.select().from(projectFiles).where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.path, path))).limit(1);
    return f ?? null;
  }

  /**
   * Put a token's change back. Session only (the person decides). It refuses rather than lose a newer edit:
   * if the file was changed after the token's change, the owner must look first.
   */
  async revertChange(actor: Actor, projectId: string, changeId: string, ip: string) {
    const p = await this.load(actor, projectId, 'change.revert');
    if (!/^[0-9a-f-]{36}$/.test(changeId)) throw notFound('Change not found');
    const [c] = await this.d.db.select().from(changeLog).where(and(eq(changeLog.id, changeId), eq(changeLog.projectId, p.id))).limit(1);
    if (!c) throw notFound('Change not found');
    if (c.revertedAt) throw new AppError(409, 'already_reverted', 'This change was already reverted.');
    if (!c.revertable) throw new AppError(409, 'not_revertable', 'The earlier content of this file was too large to keep, so this change cannot be reverted automatically.');
    const person: Actor = { kind: 'session', userId: p.ownerId };
    const newer = new AppError(409, 'changed_since', 'The file was edited or replaced after this change, so reverting it would lose that newer work. Open the file and decide.');
    const cur = await this.getFile(p.id, c.path);
    if (c.op === 'write') {
      if (!cur || cur.sha256 !== c.afterSha) throw newer;
      if (c.beforeExists) await this.writeFile(person, p.id, c.path, c.beforeContent ?? '', ip);
      else await this.deleteFile(person, p.id, c.path, ip);
    } else if (c.op === 'delete') {
      if (cur) throw newer;
      await this.writeFile(person, p.id, c.path, c.beforeContent ?? '', ip);
    } else {
      const moved = c.toPath ? await this.getFile(p.id, c.toPath) : null;
      if (!moved || cur) throw newer;
      await this.renameFile(person, p.id, c.toPath!, c.path, ip);
    }
    await this.d.db.update(changeLog).set({ revertedAt: new Date() }).where(eq(changeLog.id, c.id));
    await audit(this.d.db, { userId: p.ownerId, actorKind: 'session', action: 'change.revert', projectId: p.id, meta: { changeId: c.id, tokenId: c.tokenId, path: c.path, op: c.op }, ip });
    const [fresh] = await this.d.db.select({ headRev: projects.headRev }).from(projects).where(eq(projects.id, p.id));
    return { ok: true, rev: fresh!.headRev };
  }

  private async bump(tx: Pick<Db, 'update' | 'insert'>, projectId: string, bytesTotal: number, actor: Actor, summary: string): Promise<number> {
    const [row] = await tx
      .update(projects)
      .set({ headRev: sql`${projects.headRev} + 1`, bytesTotal, updatedAt: new Date() })
      .where(eq(projects.id, projectId))
      .returning({ headRev: projects.headRev });
    await tx.insert(revisions).values({
      id: uuidv7(), projectId, n: row!.headRev, authorKind: actor.kind === 'session' ? 'user' : actor.kind === 'token' ? 'token' : 'system',
      authorId: actor.kind === 'session' ? actor.userId : actor.kind === 'token' ? actor.tokenId : null, summary,
    });
    return row!.headRev;
  }
}

/* ----------------------------------------------------------------- builds */
export class BuildService {
  private queue: string[] = [];
  private running = new Set<string>();
  private dirty = new Set<string>();
  private inflight = new Map<string, BuildStatus>();
  private idleWaiters: Array<() => void> = [];
  readonly concurrency = 2;

  constructor(private readonly d: Deps) {}

  /** Idempotent. Rapid saves collapse into at most one running + one waiting build per project (coalescing). */
  schedule(projectId: string): void {
    if (this.running.has(projectId)) {
      this.dirty.add(projectId);
    } else if (!this.queue.includes(projectId)) {
      this.queue.push(projectId);
      this.inflight.set(projectId, 'queued');
    }
    void this.emitQueued(projectId);
    this.pump();
  }

  private async emitQueued(projectId: string) {
    const [p] = await this.d.db.select({ headRev: projects.headRev }).from(projects).where(eq(projects.id, projectId));
    if (p) this.d.hub.emit(projectId, { t: 'build', rev: p.headRev, status: 'queued', diagnostics: [] });
  }

  private pump() {
    while (this.running.size < this.concurrency && this.queue.length) {
      const id = this.queue.shift()!;
      this.running.add(id);
      this.inflight.set(id, 'building');
      void this.runJob(id)
        .catch((e) => this.d.log('build job crashed', { projectId: id, error: String(e) }))
        .finally(() => {
          this.running.delete(id);
          this.inflight.delete(id);
          if (this.dirty.delete(id)) {
            this.queue.push(id);
            this.inflight.set(id, 'queued');
          }
          this.pump();
          if (!this.running.size && !this.queue.length) this.idleWaiters.splice(0).forEach((f) => f());
        });
    }
  }

  /** Resolves when nothing is queued or running. Used by tests and graceful shutdown. */
  whenIdle(): Promise<void> {
    return this.running.size || this.queue.length ? new Promise((r) => this.idleWaiters.push(r)) : Promise.resolve();
  }

  private async runJob(projectId: string) {
    const [p] = await this.d.db.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
    if (!p) return;
    const rows = await this.d.db.select({ path: projectFiles.path, content: projectFiles.content }).from(projectFiles).where(eq(projectFiles.projectId, projectId));
    const rev = p.headRev;
    const buildId = uuidv7();
    const started = Date.now();
    await this.d.db.insert(builds).values({ id: buildId, projectId, rev, status: 'building', toolchainVersion: TOOLCHAIN_VERSION, startedAt: new Date() });
    this.d.hub.emit(projectId, { t: 'build', rev, status: 'building', diagnostics: [] });

    const result = await this.d.runtime.run({ files: Object.fromEntries(rows.map((r) => [r.path, r.content])) });
    const durationMs = Date.now() - started;
    const diagnostics: Diagnostic[] = result.diagnostics.slice(0, 100);

    if (result.ok) {
      await this.d.store.put(bundleKey(result.hash), result.code);
      await this.d.db.update(builds).set({ status: 'ok', artifactHash: result.hash, vendorHash: this.d.vendorHash, diagnostics, finishedAt: new Date(), durationMs }).where(eq(builds.id, buildId));
      // Only a SUCCESSFUL build moves the published pointer, so viewers always keep the last good build (RF-09).
      await this.d.db.update(projects).set({ publishedBuildId: buildId }).where(eq(projects.id, projectId));
      this.d.hub.emit(projectId, { t: 'build', rev, status: 'ok', diagnostics });
      this.d.hub.emit(projectId, { t: 'publish', publish: { rev, hash: result.hash, vendorHash: this.d.vendorHash } });
    } else {
      const status: BuildStatus = 'timedOut' in result ? 'timeout' : 'error';
      await this.d.db.update(builds).set({ status, diagnostics, finishedAt: new Date(), durationMs }).where(eq(builds.id, buildId));
      this.d.hub.emit(projectId, { t: 'build', rev, status, diagnostics });
    }
  }

  async getState(projectId: string): Promise<ProjectState> {
    const [p] = await this.d.db.select().from(projects).where(eq(projects.id, projectId));
    if (!p) return { rev: 0, status: 'none', diagnostics: [], publish: null };
    const [latest] = await this.d.db.select().from(builds).where(eq(builds.projectId, projectId)).orderBy(desc(builds.queuedAt), desc(builds.id)).limit(1);
    let publish: PublishInfo | null = null;
    if (p.publishedBuildId) {
      const [pb] = await this.d.db.select().from(builds).where(eq(builds.id, p.publishedBuildId));
      if (pb?.artifactHash && pb.vendorHash) publish = { rev: pb.rev, hash: pb.artifactHash, vendorHash: pb.vendorHash };
    }
    const overlay = this.inflight.get(projectId);
    return {
      rev: p.headRev,
      status: overlay ?? latest?.status ?? 'none',
      diagnostics: overlay ? [] : ((latest?.diagnostics as Diagnostic[] | undefined) ?? []),
      publish,
    };
  }
}

/* ----------------------------------------------------------------- shares */
export interface Resolved {
  kind: 'share' | 'stage';
  projectId: string;
  tokenHash: string;
  needsPassword: boolean;
  passwordOk: boolean;
}

export class ShareService {
  private guessByIp = new RateLimiter(60, 60_000);
  private passwordByToken = new RateLimiter(10, 60_000);

  constructor(
    private readonly d: Deps,
    private readonly projectsSvc: ProjectService,
  ) {}

  async create(actor: Actor, projectId: string, o: { expiresInSeconds?: number | null; password?: string | null }, ip: string) {
    const p = await this.projectsSvc.load(actor, projectId, 'share.manage');
    const token = randomSecret(16); // 128 bits
    const id = uuidv7();
    await this.d.db.insert(shareLinks).values({
      id,
      projectId: p.id,
      kind: 'share',
      tokenHash: sha256Hex(token),
      passwordHash: o.password ? await hashPassword(o.password) : null,
      expiresAt: o.expiresInSeconds ? new Date(Date.now() + o.expiresInSeconds * 1000) : null,
      createdBy: p.ownerId,
    });
    await audit(this.d.db, { userId: p.ownerId, actorKind: actor.kind, action: 'share.create', projectId: p.id, meta: { id, expires: !!o.expiresInSeconds, password: !!o.password, ...who(actor) }, ip });
    return { id, token };
  }

  /** A short-lived link for the owner's own embedded stage. Never listed, never shared. */
  async createStage(actor: Actor, projectId: string) {
    const p = await this.projectsSvc.load(actor, projectId, 'stage.view');
    const token = randomSecret(16);
    await this.d.db.insert(shareLinks).values({
      id: uuidv7(), projectId: p.id, kind: 'stage', tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + 12 * 3600_000), createdBy: p.ownerId,
    });
    return { token, expiresInSeconds: 12 * 3600 };
  }

  async list(actor: Actor, projectId: string) {
    const p = await this.projectsSvc.load(actor, projectId, 'share.manage');
    const rows = await this.d.db.select().from(shareLinks).where(and(eq(shareLinks.projectId, p.id), eq(shareLinks.kind, 'share'))).orderBy(desc(shareLinks.createdAt));
    return rows.map((r) => ({
      id: r.id, createdAt: r.createdAt, expiresAt: r.expiresAt, revokedAt: r.revokedAt, hasPassword: !!r.passwordHash, viewCount: r.viewCount,
      status: r.revokedAt ? 'revoked' : r.expiresAt && r.expiresAt.getTime() <= Date.now() ? 'expired' : 'active',
    }));
  }

  async revoke(actor: Actor, projectId: string, shareId: string, ip: string) {
    const p = await this.projectsSvc.load(actor, projectId, 'share.manage');
    if (!/^[0-9a-f-]{36}$/.test(shareId)) throw notFound('Share link not found');
    const [row] = await this.d.db
      .update(shareLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(shareLinks.id, shareId), eq(shareLinks.projectId, p.id), eq(shareLinks.kind, 'share'), isNull(shareLinks.revokedAt)))
      .returning({ tokenHash: shareLinks.tokenHash });
    if (!row) throw notFound('Share link not found');
    this.d.hub.emitRevoked(p.id, row.tokenHash);
    await audit(this.d.db, { userId: p.ownerId, actorKind: actor.kind, action: 'share.revoke', projectId: p.id, meta: { id: shareId, ...who(actor) }, ip });
  }

  /**
   * Called by the preview server. Unknown, revoked and expired tokens all return the same `null`,
   * so a guesser learns nothing (T-01).
   */
  async resolve(token: string, o: { password?: string; unlocked?: boolean; countView?: boolean; ip: string }): Promise<Resolved | null> {
    // Only FAILED lookups count toward the limit: a guesser burns it, a legitimate viewer on a shared address does not.
    if (this.guessByIp.blocked(o.ip)) throw tooMany();
    const miss = (): null => {
      this.guessByIp.record(o.ip);
      return null;
    };
    if (typeof token !== 'string' || token.length < 16 || token.length > 64) return miss();
    const tokenHash = sha256Hex(token);
    const [row] = await this.d.db
      .select({ l: shareLinks, deleted: projects.deletedAt })
      .from(shareLinks)
      .innerJoin(projects, eq(projects.id, shareLinks.projectId))
      .where(eq(shareLinks.tokenHash, tokenHash))
      .limit(1);
    if (!row || row.deleted || row.l.revokedAt || (row.l.expiresAt && row.l.expiresAt.getTime() <= Date.now())) return miss();
    let passwordOk = !row.l.passwordHash || o.unlocked === true; // `unlocked`: preview verified its signed unlock cookie
    if (row.l.passwordHash && o.password !== undefined) {
      if (!this.passwordByToken.take(tokenHash)) throw tooMany();
      passwordOk = await verifyPassword(o.password, row.l.passwordHash);
    }
    if (o.countView && passwordOk) {
      await this.d.db.update(shareLinks).set({ viewCount: sql`${shareLinks.viewCount} + 1` }).where(eq(shareLinks.id, row.l.id));
    }
    return { kind: row.l.kind, projectId: row.l.projectId, tokenHash, needsPassword: !!row.l.passwordHash, passwordOk };
  }
}

/** One-use, 30-second tickets that let a signed-in browser open the editor WebSocket without cookies or tokens in the URL. */
export class TicketService {
  private tickets = new Map<string, { userId: string; projectId: string; exp: number }>();
  issue(userId: string, projectId: string): string {
    const t = randomSecret(24);
    this.tickets.set(sha256Hex(t), { userId, projectId, exp: Date.now() + 30_000 });
    if (this.tickets.size > 10_000) for (const [k, v] of this.tickets) if (v.exp < Date.now()) this.tickets.delete(k);
    return t;
  }
  redeem(ticket: string, project: string): { userId: string; projectId: string } | null {
    if (typeof ticket !== 'string') return null;
    const k = sha256Hex(ticket);
    const v = this.tickets.get(k);
    this.tickets.delete(k); // one use, even on failure
    if (!v || v.exp < Date.now() || v.projectId !== project) return null;
    return { userId: v.userId, projectId: v.projectId };
  }
}

export { forbidden };
