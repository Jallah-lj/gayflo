import type { Scope } from './scopes.ts';

/**
 * The ONLY place that decides who may do what (docs/00-plan/03-data-model.md §3).
 * Default-deny: an unknown actor kind or action returns false.
 * Three actor kinds: a signed-in `session` user, a `share` link viewer, and an API `token` (Phase 3).
 *
 * A token is a delegate of its owner, never more than the owner: it needs (1) to be the owner's, (2) to be allowed
 * the project, and (3) to carry a scope that grants the action. Actions that are not in TOKEN_SCOPES (account,
 * tokens, project create/delete, share passwords, log ingestion, revert, the activity log) are session-only.
 */
export type Actor =
  | { kind: 'session'; userId: string }
  | { kind: 'share'; projectId: string }
  | { kind: 'token'; tokenId: string; userId: string; scopes: readonly Scope[]; projectIds: readonly string[] | 'all' };

export type Action =
  | 'project.list'
  | 'project.create'
  | 'project.read'
  | 'project.delete'
  | 'file.read'
  | 'file.write'
  | 'file.delete'
  | 'build.trigger'
  | 'build.read'
  | 'share.manage'
  | 'share.view'
  | 'stage.view'
  | 'logs.read'
  | 'logs.ingest'
  | 'logs.clear'
  | 'token.manage'
  | 'activity.read'
  | 'change.revert';

export const ALL_ACTIONS: readonly Action[] = [
  'project.list', 'project.create', 'project.read', 'project.delete', 'file.read', 'file.write', 'file.delete', 'build.trigger', 'build.read',
  'share.manage', 'share.view', 'stage.view', 'logs.read', 'logs.ingest', 'logs.clear', 'token.manage', 'activity.read', 'change.revert',
];

export interface Resource {
  ownerId?: string;
  projectId?: string;
}

const SESSION_OWNER_ACTIONS: ReadonlySet<Action> = new Set<Action>([
  'project.read', 'project.delete', 'file.read', 'file.write', 'file.delete', 'build.trigger', 'build.read', 'share.manage', 'stage.view',
  'logs.read', 'logs.ingest', 'logs.clear', 'activity.read', 'change.revert',
]);

const SHARE_ACTIONS: ReadonlySet<Action> = new Set<Action>(['share.view', 'build.read']);

/** An action appears here if and only if some token scope may grant it. Any-of semantics within one entry. */
export const TOKEN_SCOPES: Readonly<Partial<Record<Action, readonly Scope[]>>> = {
  'project.list': ['project:read'],
  'project.read': ['project:read'],
  'file.read': ['project:read'],
  'file.write': ['project:write'],
  'file.delete': ['project:delete'],
  'build.trigger': ['preview:trigger'],
  'build.read': ['project:read', 'preview:trigger'],
  'share.manage': ['share:manage'],
  'logs.read': ['logs:read'],
};

export type Decision =
  | { ok: true }
  | { ok: false; reason: 'no_actor' | 'not_found' | 'not_allowed' }
  /** the token is fine for this project but lacks a scope; `required` lists the scopes that would grant it */
  | { ok: false; reason: 'insufficient_scope'; required: readonly Scope[] };

export function decide(actor: Actor | null | undefined, action: Action, resource: Resource = {}): Decision {
  if (!actor) return { ok: false, reason: 'no_actor' };
  switch (actor.kind) {
    case 'session': {
      if (action === 'project.list' || action === 'project.create' || action === 'token.manage') return { ok: true };
      if (!SESSION_OWNER_ACTIONS.has(action)) return { ok: false, reason: 'not_allowed' };
      return resource.ownerId !== undefined && resource.ownerId === actor.userId ? { ok: true } : { ok: false, reason: 'not_found' };
    }
    case 'share': {
      if (!SHARE_ACTIONS.has(action)) return { ok: false, reason: 'not_allowed' };
      return resource.projectId !== undefined && resource.projectId === actor.projectId ? { ok: true } : { ok: false, reason: 'not_found' };
    }
    case 'token': {
      // A malformed token actor (should never be built) is refused rather than guessed at.
      if (!Array.isArray(actor.scopes) || !(actor.projectIds === 'all' || Array.isArray(actor.projectIds))) return { ok: false, reason: 'not_allowed' };
      const needs = TOKEN_SCOPES[action];
      if (!needs) return { ok: false, reason: 'not_allowed' };
      if (action !== 'project.list') {
        // owner first, then the project allow-list: a token must not learn that another project exists
        if (resource.ownerId === undefined || resource.ownerId !== actor.userId) return { ok: false, reason: 'not_found' };
        if (resource.projectId === undefined) return { ok: false, reason: 'not_found' };
        if (actor.projectIds !== 'all' && !actor.projectIds.includes(resource.projectId)) return { ok: false, reason: 'not_found' };
      }
      if (!needs.some((s) => actor.scopes.includes(s))) return { ok: false, reason: 'insufficient_scope', required: needs };
      return { ok: true };
    }
    default:
      return { ok: false, reason: 'no_actor' };
  }
}

export function authorize(actor: Actor | null | undefined, action: Action, resource: Resource = {}): boolean {
  return decide(actor, action, resource).ok;
}
