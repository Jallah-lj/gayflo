/**
 * The ONLY place that decides who may do what (docs/00-plan/03-data-model.md §3).
 * Default-deny: an unknown actor kind or action returns false.
 * Phase 1 has two actor kinds: a signed-in `session` user and a `share` link viewer.
 * API tokens (scopes) arrive in Phase 3 and will be added here, with a test matrix.
 */
export type Actor =
  | { kind: 'session'; userId: string }
  | { kind: 'share'; projectId: string };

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
  | 'stage.view';

export interface Resource {
  ownerId?: string;
  projectId?: string;
}

const SESSION_OWNER_ACTIONS: ReadonlySet<Action> = new Set<Action>([
  'project.read',
  'project.delete',
  'file.read',
  'file.write',
  'file.delete',
  'build.trigger',
  'build.read',
  'share.manage',
  'stage.view',
]);

const SHARE_ACTIONS: ReadonlySet<Action> = new Set<Action>(['share.view', 'build.read']);

export function authorize(actor: Actor | null | undefined, action: Action, resource: Resource = {}): boolean {
  if (!actor) return false;
  switch (actor.kind) {
    case 'session': {
      if (action === 'project.list' || action === 'project.create') return true;
      if (!SESSION_OWNER_ACTIONS.has(action)) return false;
      return resource.ownerId !== undefined && resource.ownerId === actor.userId;
    }
    case 'share': {
      if (!SHARE_ACTIONS.has(action)) return false;
      return resource.projectId !== undefined && resource.projectId === actor.projectId;
    }
    default:
      return false;
  }
}
