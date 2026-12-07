import { describe, expect, it } from 'vitest';
import { authorize, type Action, type Actor } from '../src/index.ts';

const alice: Actor = { kind: 'session', userId: 'alice' };
const share: Actor = { kind: 'share', projectId: 'p1' };
const ALL: Action[] = [
  'project.list', 'project.create', 'project.read', 'project.delete', 'file.read', 'file.write', 'file.delete',
  'build.trigger', 'build.read', 'share.manage', 'share.view', 'stage.view',
];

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
    expect(authorize({ kind: 'token', userId: 'alice' } as unknown as Actor, 'file.read', { ownerId: 'alice' })).toBe(false);
  });
});
