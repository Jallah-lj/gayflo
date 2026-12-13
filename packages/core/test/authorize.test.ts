import { describe, expect, it } from 'vitest';
import { authorize, type Action, type Actor } from '../src/index.ts';

const alice: Actor = { kind: 'session', userId: 'alice' };
const share: Actor = { kind: 'share', projectId: 'p1' };
const ALL: Action[] = [
  'project.list', 'project.create', 'project.read', 'project.delete', 'file.read', 'file.write', 'file.delete',
  'build.trigger', 'build.read', 'share.manage', 'share.view', 'stage.view',
];
// Phase 3 actions that only a session may take. They are checked separately below so the Phase 1 expectations stay as they were.
const PHASE3_SESSION: Action[] = ['logs.read', 'logs.ingest', 'logs.clear', 'activity.read', 'change.revert'];

describe('authorize()', () => {
  it('denies everything for anonymous', () => {
    for (const a of ALL) {
      expect(authorize(null, a, { ownerId: 'alice', projectId: 'p1' })).toBe(false);
      expect(authorize(undefined, a)).toBe(false);
    }
  });

  it('session owner may act on own project; other users may not', () => {
    for (const a of ALL.filter((x) => !['project.list', 'project.create', 'share.view'].includes(x))) {
      expect(authorize(alice, a, { ownerId: 'alice', projectId: 'p1' }), a).toBe(true);
      expect(authorize(alice, a, { ownerId: 'bob', projectId: 'p1' }), a).toBe(false);
      expect(authorize(alice, a, { projectId: 'p1' }), `${a} without owner`).toBe(false);
    }
    expect(authorize(alice, 'project.list')).toBe(true);
    expect(authorize(alice, 'project.create')).toBe(true);
    expect(authorize(alice, 'share.view', { ownerId: 'alice', projectId: 'p1' })).toBe(false);
  });

  it('share viewer is read-only on exactly one project', () => {
    expect(authorize(share, 'share.view', { projectId: 'p1' })).toBe(true);
    expect(authorize(share, 'build.read', { projectId: 'p1' })).toBe(true);
    expect(authorize(share, 'share.view', { projectId: 'p2' })).toBe(false);
    for (const a of ALL.filter((x) => !['share.view', 'build.read'].includes(x))) {
      expect(authorize(share, a, { projectId: 'p1', ownerId: 'alice' }), a).toBe(false);
    }
  });

  it('default-denies unknown actor kinds', () => {
    expect(authorize({ kind: 'bogus', userId: 'alice' } as unknown as Actor, 'file.read', { ownerId: 'alice' })).toBe(false);
    // a token actor without scopes or a project list is malformed and is refused, never guessed at
    expect(authorize({ kind: 'token', userId: 'alice' } as unknown as Actor, 'file.read', { ownerId: 'alice' })).toBe(false);
  });

  it('the session owner also holds the Phase 3 owner actions, and only on their own project', () => {
    for (const a of PHASE3_SESSION) {
      expect(authorize(alice, a, { ownerId: 'alice', projectId: 'p1' }), a).toBe(true);
      expect(authorize(alice, a, { ownerId: 'bob', projectId: 'p1' }), a).toBe(false);
      expect(authorize(share, a, { projectId: 'p1', ownerId: 'alice' }), `share ${a}`).toBe(false);
    }
    expect(authorize(alice, 'token.manage')).toBe(true);
    expect(authorize(share, 'token.manage')).toBe(false);
  });
});
