import { sql } from 'drizzle-orm';
import {
  bigserial, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, check,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => ts('created_at').notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    status: text('status', { enum: ['active', 'suspended', 'pending_delete'] }).notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email), check('users_email_lower', sql`${t.email} = lower(${t.email})`)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** hex SHA-256 of the opaque cookie value; the raw value is never stored */
    secretHash: text('secret_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    userAgent: text('user_agent'),
    ipPrefix: text('ip_prefix'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('sessions_secret_uq').on(t.secretHash), index('sessions_user_idx').on(t.userId)],
);

export const loginChallenges = pgTable(
  'login_challenges',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    consumedAt: ts('consumed_at'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('login_challenges_email_idx').on(t.email, t.createdAt)],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    template: text('template').notNull(),
    /** monotonic revision counter; increments on every accepted file change */
    headRev: integer('head_rev').notNull().default(0),
    /** latest SUCCESSFUL build: the "last good" one that viewers keep seeing */
    publishedBuildId: uuid('published_build_id'),
    bytesTotal: integer('bytes_total').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    uniqueIndex('projects_owner_name_uq').on(t.ownerId, t.name).where(sql`${t.deletedAt} is null`),
    index('projects_owner_idx').on(t.ownerId),
  ],
);

export const projectFiles = pgTable(
  'project_files',
  {
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    content: text('content').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.path] }),
    uniqueIndex('project_files_ci_path_uq').on(t.projectId, sql`lower(${t.path})`),
  ],
);

/** Phase 1 keeps revision metadata only. File snapshots + revert arrive in Phase 3. */
export const revisions = pgTable(
  'revisions',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    n: integer('n').notNull(),
    authorKind: text('author_kind', { enum: ['user', 'token', 'system'] }).notNull(),
    authorId: uuid('author_id'),
    summary: text('summary'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('revisions_project_n_uq').on(t.projectId, t.n)],
);

export const builds = pgTable(
  'builds',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    rev: integer('rev').notNull(),
    status: text('status', { enum: ['queued', 'building', 'ok', 'error', 'cancelled', 'timeout'] }).notNull(),
    artifactHash: text('artifact_hash'),
    vendorHash: text('vendor_hash'),
    diagnostics: jsonb('diagnostics').notNull().default(sql`'[]'::jsonb`),
    toolchainVersion: text('toolchain_version').notNull(),
    queuedAt: ts('queued_at').notNull().defaultNow(),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    durationMs: integer('duration_ms'),
  },
  (t) => [index('builds_project_idx').on(t.projectId, t.queuedAt.desc())],
);

export const shareLinks = pgTable(
  'share_links',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    /** 'stage' = the owner's own embedded preview in the workbench; never listed or shared */
    kind: text('kind', { enum: ['share', 'stage'] }).notNull(),
    /** hex SHA-256 of a 128-bit random token; the raw token appears only in the URL given to the user */
    tokenHash: text('token_hash').notNull(),
    passwordHash: text('password_hash'),
    expiresAt: ts('expires_at'),
    revokedAt: ts('revoked_at'),
    createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
    viewCount: integer('view_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('share_links_token_uq').on(t.tokenHash), index('share_links_project_idx').on(t.projectId)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorKind: text('actor_kind', { enum: ['session', 'token', 'share', 'system'] }).notNull(),
    action: text('action').notNull(),
    projectId: uuid('project_id'),
    /** never contains file contents */
    meta: jsonb('meta').notNull().default(sql`'{}'::jsonb`),
    ipPrefix: text('ip_prefix'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_project_idx').on(t.projectId, t.createdAt.desc())],
);

/**
 * API tokens (Phase 3). The secret is shown once and only its SHA-256 is stored. A token belongs to one user, carries
 * scopes, and is limited to the projects in `token_projects` unless `allProjects` was switched on explicitly.
 */
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    /** first characters of the secret, so a person can tell tokens apart in a list; not enough to use it */
    prefix: text('prefix').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    allProjects: boolean('all_projects').notNull().default(false),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    lastUsedAt: ts('last_used_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('api_tokens_hash_uq').on(t.tokenHash), index('api_tokens_user_idx').on(t.userId)],
);

export const tokenProjects = pgTable(
  'token_projects',
  {
    tokenId: uuid('token_id').notNull().references(() => apiTokens.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.tokenId, t.projectId] })],
);

/**
 * What a token changed, with enough to put it back (RF-23, T-30). Only token edits are recorded here; the user's own
 * edits are already in `revisions`. Bounded per project and by age (see CHANGES in @gayflo/core).
 */
export const changeLog = pgTable(
  'change_log',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    tokenId: uuid('token_id').references(() => apiTokens.id, { onDelete: 'set null' }),
    rev: integer('rev').notNull(),
    op: text('op', { enum: ['write', 'delete', 'rename'] }).notNull(),
    path: text('path').notNull(),
    toPath: text('to_path'),
    beforeExists: boolean('before_exists').notNull(),
    beforeContent: text('before_content'),
    /** sha256 of the file right after this change; revert refuses if the file has been edited since */
    afterSha: text('after_sha'),
    revertable: boolean('revertable').notNull(),
    revertedAt: ts('reverted_at'),
    createdAt: createdAt(),
  },
  (t) => [index('change_log_project_idx').on(t.projectId, t.createdAt.desc())],
);

/** Console and network events uploaded by the workbench while an active token can read them (ADR-033). 24-hour ring. */
export const previewLogs = pgTable(
  'preview_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['console', 'network'] }).notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('preview_logs_project_idx').on(t.projectId, t.kind, t.id)],
);
