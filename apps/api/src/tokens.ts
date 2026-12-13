import {
  AppError, CHANGES, LOGS, SCOPES, TOKEN, badRequest, notFound, sha256Hex, tokenDisplayPrefix, uuidv7, newTokenSecret, looksLikeToken,
  type Actor, type CreateTokenBody, type Scope,
} from '@gayflo/core';
import { and, desc, eq, gt, inArray, isNull, schema, sql } from '@gayflo/db';
import { sanitizeEvents, type LogEvent } from '@gayflo/devices';
import { RateLimiter } from './util.ts';
import { audit, who, type Deps, type ProjectService } from './services.ts';

const { apiTokens, tokenProjects, projects, users, previewLogs, changeLog, auditEvents } = schema;

export type TokenActor = Extract<Actor, { kind: 'token' }>;

export interface TokenView {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  allProjects: boolean;
  projects: { id: string; name: string }[];
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date | null;
  status: 'active' | 'expired' | 'revoked';
}

const isScope = (s: string): s is Scope => (SCOPES as readonly string[]).includes(s);

/* ------------------------------------------------------------------ tokens */
export class TokenService {
  private reads = new RateLimiter(TOKEN.readsPerMinute, 60_000);
  private writes = new RateLimiter(TOKEN.writesPerMinute, 60_000);
  private notified = new Map<string, number>();
  private touched = new Map<string, number>();

  constructor(private readonly d: Deps) {}

  /** Create a token. The secret is returned here and nowhere else, ever; only its hash is stored. */
  async create(userId: string, body: CreateTokenBody, ip: string): Promise<{ secret: string; token: TokenView }> {
    const now = new Date();
    const [{ n } = { n: 0 }] = await this.d.db
      .select({ n: sql<number>`count(*)::int` })
      .from(apiTokens)
      .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, now)));
    if (n >= TOKEN.maxActivePerUser) throw new AppError(409, 'too_many_tokens', `You already have ${TOKEN.maxActivePerUser} active tokens. Revoke one you no longer use first.`);

    const projectIds = [...new Set(body.projectIds)];
    if (!body.allProjects) {
      const owned = await this.d.db.select({ id: projects.id }).from(projects).where(and(eq(projects.ownerId, userId), isNull(projects.deletedAt), inArray(projects.id, projectIds)));
      if (owned.length !== projectIds.length) throw badRequest('One of the chosen projects does not exist.', 'bad_project');
    }

    const secret = newTokenSecret();
    const id = uuidv7();
    const scopes = [...new Set(body.scopes)].sort();
    await this.d.db.transaction(async (tx) => {
      await tx.insert(apiTokens).values({
        id, userId, name: body.name, tokenHash: sha256Hex(secret), prefix: tokenDisplayPrefix(secret), scopes, allProjects: body.allProjects,
        expiresAt: new Date(now.getTime() + body.expiresInDays * 86_400_000),
      });
      if (!body.allProjects) for (const projectId of projectIds) await tx.insert(tokenProjects).values({ tokenId: id, projectId });
    });
    await audit(this.d.db, {
      userId, actorKind: 'session', action: 'token.create',
      meta: { tokenId: id, name: body.name, scopes, allProjects: body.allProjects, projects: projectIds.length, expiresInDays: body.expiresInDays }, ip,
    });
    const [view] = await this.views(userId, id);
    return { secret, token: view! };
  }

  /** Active tokens, and ones revoked or expired in the last 30 days, newest first. */
  async list(userId: string): Promise<TokenView[]> {
    return this.views(userId);
  }

  private async views(userId: string, onlyId?: string): Promise<TokenView[]> {
    const rows = await this.d.db
      .select()
      .from(apiTokens)
      .where(and(eq(apiTokens.userId, userId), onlyId ? eq(apiTokens.id, onlyId) : sql`coalesce(${apiTokens.revokedAt}, ${apiTokens.expiresAt}) > now() - interval '30 days'`))
      .orderBy(desc(apiTokens.createdAt));
    if (!rows.length) return [];
    const links = await this.d.db
      .select({ tokenId: tokenProjects.tokenId, id: projects.id, name: projects.name })
      .from(tokenProjects)
      .innerJoin(projects, eq(projects.id, tokenProjects.projectId))
      .where(and(inArray(tokenProjects.tokenId, rows.map((r) => r.id)), isNull(projects.deletedAt)));
    return rows.map((r) => ({
      id: r.id, name: r.name, prefix: r.prefix, scopes: r.scopes.filter(isScope), allProjects: r.allProjects,
      projects: links.filter((l) => l.tokenId === r.id).map((l) => ({ id: l.id, name: l.name })),
      expiresAt: r.expiresAt, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt,
      status: r.revokedAt ? 'revoked' : r.expiresAt.getTime() <= Date.now() ? 'expired' : 'active',
    }));
  }

  /**
   * Takes effect on the very next request: every request looks the token up again, nothing is cached,
   * and tokens hold no sockets, so there is no session left that could outlive this (ADR-034).
   */
  async revoke(userId: string, tokenId: string, ip: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/.test(tokenId)) throw notFound('Token not found');
    const [row] = await this.d.db
      .update(apiTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
      .returning({ id: apiTokens.id, name: apiTokens.name });
    if (!row) throw notFound('Token not found');
    await audit(this.d.db, { userId, actorKind: 'session', action: 'token.revoke', meta: { tokenId, name: row.name }, ip });
  }

  /** A token may switch itself off (CLI `logout --revoke`). It is the only token-management act a token can do, and it only removes power. */
  async selfRevoke(actor: TokenActor, ip: string): Promise<void> {
    await this.d.db.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(apiTokens.id, actor.tokenId), isNull(apiTokens.revokedAt)));
    await audit(this.d.db, { userId: actor.userId, actorKind: 'token', action: 'token.self_revoke', meta: { tokenId: actor.tokenId }, ip });
  }

  /** Bearer secret to actor, or null. Unknown, malformed, revoked, expired and owner-suspended tokens are all the same `null` (T-33). */
  async resolve(secret: string): Promise<TokenActor | null> {
    if (!looksLikeToken(secret)) return null;
    const [row] = await this.d.db
      .select({ t: apiTokens, status: users.status, deletedAt: users.deletedAt })
      .from(apiTokens)
      .innerJoin(users, eq(users.id, apiTokens.userId))
      .where(eq(apiTokens.tokenHash, sha256Hex(secret)))
      .limit(1);
    if (!row || row.t.revokedAt || row.t.expiresAt.getTime() <= Date.now() || row.status !== 'active' || row.deletedAt) return null;
    let projectIds: string[] | 'all' = 'all';
    if (!row.t.allProjects) {
      projectIds = (await this.d.db.select({ id: tokenProjects.projectId }).from(tokenProjects).where(eq(tokenProjects.tokenId, row.t.id))).map((r) => r.id);
    }
    const last = this.touched.get(row.t.id) ?? 0;
    if (Date.now() - last > 60_000) {
      this.touched.set(row.t.id, Date.now());
      void this.d.db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.t.id)).catch(() => undefined);
    }
    return { kind: 'token', tokenId: row.t.id, userId: row.t.userId, scopes: row.t.scopes.filter(isScope), projectIds };
  }

  /** T-32: reads and writes are limited separately; hitting the limit is written to the activity list once a minute. */
  async rate(actor: TokenActor, method: string, ip: string): Promise<void> {
    const write = !(method === 'GET' || method === 'HEAD');
    if ((write ? this.writes : this.reads).take(actor.tokenId)) return;
    const last = this.notified.get(actor.tokenId) ?? 0;
    if (Date.now() - last > 60_000) {
      this.notified.set(actor.tokenId, Date.now());
      await audit(this.d.db, { userId: actor.userId, actorKind: 'token', action: 'token.rate_limited', meta: { tokenId: actor.tokenId, bucket: write ? 'write' : 'read' }, ip }).catch(() => undefined);
    }
    throw new AppError(429, 'rate_limited', `This token reached its limit of ${write ? TOKEN.writesPerMinute + ' changes' : TOKEN.readsPerMinute + ' reads'} a minute. Wait a minute and try again.`);
  }

  async introspect(actor: TokenActor): Promise<{ token: TokenView; user: { email: string } }> {
    const [v] = await this.views(actor.userId, actor.tokenId);
    const [u] = await this.d.db.select({ email: users.email }).from(users).where(eq(users.id, actor.userId));
    return { token: v!, user: { email: u!.email } };
  }
}

/* -------------------------------------------------------------------- logs */
const LOG_HOURS = `${LOGS.retentionHours} hours`;

/** Shrink one event until it fits the stored size, dropping the least useful parts first. */
function fit(e: LogEvent): LogEvent | null {
  const size = (x: LogEvent) => Buffer.byteLength(JSON.stringify(x));
  if (size(e) <= LOGS.payloadMaxBytes) return e;
  if (e.k !== 'net') return null;
  let x: LogEvent = { ...e, reqBody: null, resBody: null };
  if (size(x) <= LOGS.payloadMaxBytes) return x;
  x = { ...e, reqBody: null, resBody: null, reqHeaders: e.reqHeaders.slice(0, 10), resHeaders: e.resHeaders.slice(0, 10) };
  return size(x) <= LOGS.payloadMaxBytes ? x : null;
}

export class LogService {
  private ingestRate = new RateLimiter(200, 10_000);
  private lastPrune = new Map<string, number>();

  constructor(
    private readonly d: Deps,
    private readonly projectsSvc: ProjectService,
  ) {}

  /** True while at least one active token can read this project's logs. Logs are not even uploaded otherwise (ADR-033). */
  async collecting(projectId: string, ownerId: string): Promise<boolean> {
    const toks = await this.d.db
      .select({ id: apiTokens.id, scopes: apiTokens.scopes, all: apiTokens.allProjects })
      .from(apiTokens)
      .where(and(eq(apiTokens.userId, ownerId), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, new Date())));
    const readers = toks.filter((t) => t.scopes.includes('logs:read'));
    if (!readers.length) return false;
    if (readers.some((t) => t.all)) return true;
    const links = await this.d.db
      .select({ tokenId: tokenProjects.tokenId })
      .from(tokenProjects)
      .where(and(eq(tokenProjects.projectId, projectId), inArray(tokenProjects.tokenId, readers.map((t) => t.id))));
    return links.length > 0;
  }

  async status(actor: Actor, projectId: string) {
    const p = await this.projectsSvc.load(actor, projectId, 'logs.ingest');
    return { collecting: await this.collecting(p.id, p.ownerId) };
  }

  async ingest(actor: Actor, projectId: string, events: unknown) {
    const p = await this.projectsSvc.load(actor, projectId, 'logs.ingest');
    if (!this.ingestRate.take(`${p.ownerId}:${p.id}`)) throw new AppError(429, 'rate_limited', 'Too many log uploads. Slow down.');
    if (!(await this.collecting(p.id, p.ownerId))) return { accepted: 0, collecting: false };
    // The same sanitiser the workbench uses: unknown kinds dropped, strings capped, credential headers redacted by name.
    const clean = sanitizeEvents(events).map(fit).filter((e): e is LogEvent => e !== null);
    if (clean.length) {
      await this.d.db.insert(previewLogs).values(clean.map((e) => ({ projectId: p.id, kind: (e.k === 'net' ? 'network' : 'console') as 'console' | 'network', payload: e })));
      await this.prune(p.id);
    }
    return { accepted: clean.length, collecting: true };
  }

  private async prune(projectId: string, force = false) {
    const now = Date.now();
    if (!force && now - (this.lastPrune.get(projectId) ?? 0) < 20_000) return;
    this.lastPrune.set(projectId, now);
    await this.d.db.execute(sql`delete from preview_logs where project_id = ${projectId} and created_at < now() - ${LOG_HOURS}::interval`);
    for (const [kind, cap] of [['console', LOGS.consoleCap], ['network', LOGS.networkCap]] as const) {
      await this.d.db.execute(sql`delete from preview_logs where project_id = ${projectId} and kind = ${kind}
        and id <= coalesce((select id from preview_logs where project_id = ${projectId} and kind = ${kind} order by id desc offset ${cap} limit 1), 0)`);
    }
  }

  async read(actor: Actor, projectId: string, o: { kind?: 'console' | 'network'; after?: number; tail?: number; limit?: number }) {
    const p = await this.projectsSvc.load(actor, projectId, 'logs.read');
    await this.prune(p.id, true);
    const limit = Math.min(Math.max(o.limit ?? 100, 1), 500);
    const where = and(
      eq(previewLogs.projectId, p.id),
      o.kind ? eq(previewLogs.kind, o.kind) : undefined,
      o.after !== undefined ? gt(previewLogs.id, o.after) : undefined,
    );
    let rows;
    if (o.tail !== undefined) {
      rows = (await this.d.db.select().from(previewLogs).where(where).orderBy(desc(previewLogs.id)).limit(Math.min(Math.max(o.tail, 1), 500))).reverse();
    } else {
      rows = await this.d.db.select().from(previewLogs).where(where).orderBy(previewLogs.id).limit(limit);
    }
    const [last] = await this.d.db.select({ at: sql<Date | null>`max(${previewLogs.createdAt})` }).from(previewLogs).where(eq(previewLogs.projectId, p.id));
    return {
      events: rows.map((r) => ({ id: r.id, kind: r.kind, at: r.createdAt, event: r.payload as LogEvent })),
      next: rows.length ? rows[rows.length - 1]!.id : (o.after ?? 0),
      collecting: await this.collecting(p.id, p.ownerId),
      lastEventAt: last?.at ?? null,
      retentionHours: LOGS.retentionHours,
      note: 'Logs arrive only while this project is open in the Gayflo workbench in a browser. If nothing new appears, open the project there.',
    };
  }

  async clear(actor: Actor, projectId: string) {
    const p = await this.projectsSvc.load(actor, projectId, 'logs.clear');
    await this.d.db.delete(previewLogs).where(eq(previewLogs.projectId, p.id));
    return { ok: true };
  }
}

/* ---------------------------------------------------------------- activity */
export interface ActivityRow {
  id: string;
  at: Date;
  kind: 'change' | 'event';
  action: string;
  tokenId: string | null;
  tokenName: string | null;
  projectId: string | null;
  projectName: string | null;
  summary: string;
  path: string | null;
  changeId: string | null;
  revertable: boolean;
  reverted: boolean;
}

const COVERED_BY_CHANGES = new Set(['file.write', 'file.delete', 'file.rename']);

export class ActivityService {
  constructor(private readonly d: Deps) {}

  /** What tokens did on this person's projects, newest first. Session only. */
  async list(userId: string, o: { projectId?: string; limit?: number } = {}): Promise<ActivityRow[]> {
    const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
    const mine = await this.d.db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.ownerId, userId));
    const pname = new Map(mine.map((p) => [p.id, p.name]));
    const toks = await this.d.db.select({ id: apiTokens.id, name: apiTokens.name }).from(apiTokens).where(eq(apiTokens.userId, userId));
    const tname = new Map(toks.map((t) => [t.id, t.name]));
    const mineIds = mine.map((p) => p.id);
    const out: ActivityRow[] = [];

    if (mineIds.length) {
      const changes = await this.d.db
        .select()
        .from(changeLog)
        .where(and(o.projectId ? eq(changeLog.projectId, o.projectId) : inArray(changeLog.projectId, mineIds)))
        .orderBy(desc(changeLog.createdAt))
        .limit(limit);
      for (const c of changes) {
        if (!pname.has(c.projectId)) continue;
        out.push({
          id: c.id, at: c.createdAt, kind: 'change', action: `file.${c.op}`, tokenId: c.tokenId, tokenName: c.tokenId ? (tname.get(c.tokenId) ?? 'a deleted token') : null,
          projectId: c.projectId, projectName: pname.get(c.projectId) ?? null,
          summary: c.op === 'rename' ? `Renamed ${c.path} to ${c.toPath}` : c.op === 'delete' ? `Deleted ${c.path}` : c.beforeExists ? `Edited ${c.path}` : `Created ${c.path}`,
          path: c.path, changeId: c.id, revertable: c.revertable && !c.revertedAt, reverted: !!c.revertedAt,
        });
      }
    }

    const events = await this.d.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.userId, userId), o.projectId ? eq(auditEvents.projectId, o.projectId) : undefined, sql`(${auditEvents.actorKind} = 'token' or ${auditEvents.action} like 'token.%' or ${auditEvents.action} = 'change.revert')`))
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit * 2);
    for (const e of events) {
      if (e.actorKind === 'token' && COVERED_BY_CHANGES.has(e.action)) continue;
      const meta = (e.meta ?? {}) as Record<string, unknown>;
      const tokenId = typeof meta.tokenId === 'string' ? meta.tokenId : null;
      const label: Record<string, string> = {
        'token.create': `Created token "${String(meta.name ?? '')}"`, 'token.revoke': `Revoked token "${String(meta.name ?? '')}"`, 'token.self_revoke': 'Token signed itself out',
        'token.rate_limited': `Slowed down: the token reached its ${String(meta.bucket ?? '')} limit`, 'build.trigger': 'Started a build', 'share.create': 'Created a share link',
        'share.revoke': 'Revoked a share link', 'change.revert': `Reverted a change to ${String(meta.path ?? 'a file')}`,
      };
      out.push({
        id: e.id, at: e.createdAt, kind: 'event', action: e.action, tokenId, tokenName: e.actorKind === 'token' && tokenId ? (tname.get(tokenId) ?? 'a deleted token') : null, // person-made events (create, revoke, undo) read as "You"
        projectId: e.projectId, projectName: e.projectId ? (pname.get(e.projectId) ?? null) : null, summary: label[e.action] ?? e.action, path: null, changeId: null, revertable: false, reverted: false,
      });
    }
    return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }
}

export { who };
