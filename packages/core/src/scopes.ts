import { z } from 'zod';
import { randomSecret } from './ids.ts';

/**
 * API token scopes (docs/phase-3/decisions-needed.md §2, ADR-032). A scope only ever widens what a token may do;
 * what a token can NEVER do is not a scope at all (see authorize.ts: TOKEN_SCOPES is the whole list).
 */
export const SCOPES = ['project:read', 'project:write', 'project:delete', 'preview:trigger', 'share:manage', 'logs:read'] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_INFO: Record<Scope, { title: string; allows: string; defaultOn: boolean }> = {
  'project:read': { title: 'Read projects', allows: 'List your projects, list and read files, read build status and diagnostics.', defaultOn: true },
  'project:write': { title: 'Edit files', allows: 'Create, change and rename files. Every change is recorded and can be reverted.', defaultOn: true },
  'project:delete': { title: 'Delete files', allows: 'Delete files (never a whole project). Off by default because a mistaken delete is the costly one.', defaultOn: false },
  'preview:trigger': { title: 'Rebuild the preview', allows: 'Start a build and read its result.', defaultOn: true },
  'share:manage': { title: 'Create share links', allows: 'Create, list and revoke public share links (24 hours by default, 7 days at most, never with a password). Off by default because a share link shows your app to anyone who has it.', defaultOn: false },
  'logs:read': { title: 'Read console and network logs', allows: 'Read the logs the Gayflo workbench collects from your running app. Logs can contain data your app handled.', defaultOn: true },
};

export const SCOPE_PRESETS = {
  reviewer: { title: 'Reviewer', scopes: ['project:read', 'logs:read'] },
  editor: { title: 'Editor', scopes: ['project:read', 'project:write', 'preview:trigger', 'logs:read'] },
  'editor-sharing': { title: 'Editor with sharing', scopes: ['project:read', 'project:write', 'preview:trigger', 'logs:read', 'share:manage'] },
} as const satisfies Record<string, { title: string; scopes: readonly Scope[] }>;

export const TOKEN = {
  prefix: 'gfl_',
  secretBytes: 24,
  defaultDays: 7,
  maxDays: 90,
  maxActivePerUser: 25,
  /** T-32: a looping agent is slowed, not allowed to thrash builds */
  writesPerMinute: 60,
  readsPerMinute: 600,
  nameMax: 60,
  shareDefaultSeconds: 24 * 3600,
  shareMaxSeconds: 7 * 24 * 3600,
} as const;

export const LOGS = {
  /** docs/phase-3/decisions-needed.md §3: collected only while an active token can read them, kept 24 hours */
  retentionHours: 24,
  consoleCap: 2000,
  networkCap: 1000,
  payloadMaxBytes: 16 * 1024,
} as const;

export const CHANGES = {
  /** how many token edits per project stay revertable */
  keep: 200,
  keepDays: 30,
  /** the previous content is stored for revert only up to this size */
  beforeMaxBytes: 512 * 1024,
} as const;

const TOKEN_RE = /^gfl_[A-Za-z0-9_-]{32}$/;

/** A fresh secret. 192 random bits; shown once, stored only as a SHA-256 hash. */
export function newTokenSecret(): string {
  return `${TOKEN.prefix}${randomSecret(TOKEN.secretBytes)}`;
}
export const looksLikeToken = (s: string): boolean => TOKEN_RE.test(s);
/** The non-secret part shown in lists so a person can tell tokens apart. */
export const tokenDisplayPrefix = (secret: string): string => secret.slice(0, TOKEN.prefix.length + 6);

export const createTokenBody = z
  .object({
    name: z.string().trim().min(1).max(TOKEN.nameMax),
    scopes: z.array(z.enum(SCOPES)).min(1).max(SCOPES.length),
    /** exactly one of these two; "all projects" must be asked for explicitly (T-33) */
    projectIds: z.array(z.string().regex(/^[0-9a-f-]{36}$/)).max(100).default([]),
    allProjects: z.boolean().default(false),
    expiresInDays: z.number().int().min(1).max(TOKEN.maxDays).default(TOKEN.defaultDays),
  })
  .refine((b) => b.allProjects !== b.projectIds.length > 0, { message: 'Choose either specific projects or all projects', path: ['projectIds'] });
export type CreateTokenBody = z.infer<typeof createTokenBody>;
