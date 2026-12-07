import { describe, expect, it } from 'vitest';
import {
  ALL_ACTIONS, SCOPES, SCOPE_INFO, SCOPE_PRESETS, TOKEN, TOKEN_SCOPES, authorize, createTokenBody, decide, looksLikeToken, newTokenSecret,
  tokenDisplayPrefix, type Action, type Actor, type Scope,
} from '../src/index.ts';

/**
 * Gate G3: the exhaustive scope x action matrix. The expectations below are written out by hand (not read back from
 * TOKEN_SCOPES) so that a change to the rules fails this test and has to be made on purpose.
 */
const GRANTS: Record<string, readonly Scope[]> = {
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
const NEVER_FOR_TOKENS: Action[] = ['project.create', 'project.delete', 'share.view', 'stage.view', 'logs.ingest', 'logs.clear', 'token.manage', 'activity.read', 'change.revert'];

const subsets = (): Scope[][] => {
  const out: Scope[][] = [];
  for (let m = 0; m < 1 << SCOPES.length; m++) out.push(SCOPES.filter((_, i) => m & (1 << i)));
  return out;
};
const tok = (scopes: readonly Scope[], projectIds: readonly string[] | 'all'): Actor => ({ kind: 'token', tokenId: 't1', userId: 'alice', scopes, projectIds });

describe('token scope matrix (G3)', () => {
  it('covers every action: each is either granted by listed scopes or never granted to tokens', () => {
    for (const a of ALL_ACTIONS) expect(a in GRANTS || NEVER_FOR_TOKENS.includes(a), `${a} must be classified`).toBe(true);
    expect(Object.keys(TOKEN_SCOPES).sort()).toEqual(Object.keys(GRANTS).sort());
  });

  it('for all 64 scope subsets x every action x project situation, the decision matches the table', () => {
    let checked = 0;
    for (const scopes of subsets()) {
      for (const action of ALL_ACTIONS) {
        const grants = GRANTS[action];
        const has = !!grants && grants.some((g) => scopes.includes(g));
        // project the token may use, own project
        expect(authorize(tok(scopes, ['p1']), action, { ownerId: 'alice', projectId: 'p1' }), `${scopes.join(',')} ${action} own+allowed`).toBe(has);
        expect(authorize(tok(scopes, 'all'), action, { ownerId: 'alice', projectId: 'p9' }), `${scopes.join(',')} ${action} own+all`).toBe(has);
        if (action !== 'project.list') {
          // not on the allow-list, someone else's project, no owner, no project id: always refused
          expect(authorize(tok(scopes, ['p1']), action, { ownerId: 'alice', projectId: 'p2' }), `${action} other project`).toBe(false);
          expect(authorize(tok(scopes, 'all'), action, { ownerId: 'bob', projectId: 'p1' }), `${action} other owner`).toBe(false);
          expect(authorize(tok(scopes, 'all'), action, { projectId: 'p1' }), `${action} no owner`).toBe(false);
          expect(authorize(tok(scopes, 'all'), action, { ownerId: 'alice' }), `${action} no project`).toBe(false);
          expect(authorize(tok([...scopes], []), action, { ownerId: 'alice', projectId: 'p1' }), `${action} empty allow-list`).toBe(false);
        }
        checked += 1;
      }
    }
    expect(checked).toBe(64 * ALL_ACTIONS.length);
  });

  it('a token holding EVERY scope still cannot do what only a person may do', () => {
    const everything = tok([...SCOPES], 'all');
    for (const a of NEVER_FOR_TOKENS) {
      expect(authorize(everything, a, { ownerId: 'alice', projectId: 'p1' }), a).toBe(false);
      expect(decide(everything, a, { ownerId: 'alice', projectId: 'p1' })).toEqual({ ok: false, reason: 'not_allowed' });
    }
    // and in particular nothing can mint tokens, touch the account, delete a project or set share passwords
    expect(authorize(everything, 'token.manage')).toBe(false);
    expect(authorize(everything, 'project.delete', { ownerId: 'alice', projectId: 'p1' })).toBe(false);
    expect(authorize(everything, 'project.create')).toBe(false);
  });

  it('tells apart "no such project" from "missing scope" so an agent can recover, without leaking other projects', () => {
    const readOnly = tok(['project:read'], ['p1']);
    expect(decide(readOnly, 'file.write', { ownerId: 'alice', projectId: 'p1' })).toEqual({ ok: false, reason: 'insufficient_scope', required: ['project:write'] });
    // a project outside the allow-list is "not found" even for an action the token has no scope for
    expect(decide(readOnly, 'file.write', { ownerId: 'alice', projectId: 'p2' })).toEqual({ ok: false, reason: 'not_found' });
    expect(decide(readOnly, 'file.read', { ownerId: 'bob', projectId: 'p1' })).toEqual({ ok: false, reason: 'not_found' });
  });

  it('delete and share are separate from write, as decided', () => {
    expect(authorize(tok(['project:write'], 'all'), 'file.delete', { ownerId: 'alice', projectId: 'p1' })).toBe(false);
    expect(authorize(tok(['preview:trigger'], 'all'), 'share.manage', { ownerId: 'alice', projectId: 'p1' })).toBe(false);
    expect(authorize(tok(['project:write', 'project:delete'], 'all'), 'file.delete', { ownerId: 'alice', projectId: 'p1' })).toBe(true);
  });
});

describe('scope definitions', () => {
  it('every scope is described, and the defaults are the decided ones', () => {
    expect(Object.keys(SCOPE_INFO).sort()).toEqual([...SCOPES].sort());
    const on = SCOPES.filter((s) => SCOPE_INFO[s].defaultOn).sort();
    expect(on).toEqual(['logs:read', 'preview:trigger', 'project:read', 'project:write']);
  });
  it('presets only use known scopes; the default preset is not allowed to delete or share', () => {
    for (const p of Object.values(SCOPE_PRESETS)) for (const s of p.scopes) expect(SCOPES).toContain(s);
    expect(SCOPE_PRESETS.editor.scopes).not.toContain('project:delete');
    expect(SCOPE_PRESETS.editor.scopes).not.toContain('share:manage');
    expect(SCOPE_PRESETS.reviewer.scopes).not.toContain('project:write');
  });
  it('limits match the decision: 7-day default, 90-day maximum, 60 writes a minute', () => {
    expect(TOKEN.defaultDays).toBe(7);
    expect(TOKEN.maxDays).toBe(90);
    expect(TOKEN.writesPerMinute).toBe(60);
  });
});

describe('token secrets and the create body', () => {
  it('has the gfl_ prefix, 192 random bits, and never repeats', () => {
    const a = newTokenSecret();
    expect(a).toMatch(/^gfl_[A-Za-z0-9_-]{32}$/);
    expect(looksLikeToken(a)).toBe(true);
    expect(newTokenSecret()).not.toBe(a);
    expect(tokenDisplayPrefix(a)).toBe(a.slice(0, 10));
    for (const bad of ['', 'gfl_', 'gfl_short', `${a} `, a.toUpperCase(), `x${a}`, `${a}extra`]) expect(looksLikeToken(bad), bad).toBe(false);
  });
  it('accepts one project or all projects, never both or neither', () => {
    const id = '01a2510c-144f-70b8-9b6f-538f5ee6b34f';
    const ok = createTokenBody.safeParse({ name: 'Claude Code', scopes: ['project:read'], projectIds: [id] });
    expect(ok.success && ok.data.expiresInDays).toBe(7);
    expect(createTokenBody.safeParse({ name: 'x', scopes: ['project:read'], allProjects: true }).success).toBe(true);
    expect(createTokenBody.safeParse({ name: 'x', scopes: ['project:read'] }).success).toBe(false);
    expect(createTokenBody.safeParse({ name: 'x', scopes: ['project:read'], allProjects: true, projectIds: [id] }).success).toBe(false);
  });
  it('rejects empty scopes, unknown scopes, a blank name and an expiry beyond 90 days', () => {
    const id = '01a2510c-144f-70b8-9b6f-538f5ee6b34f';
    for (const bad of [{ scopes: [] }, { scopes: ['account:admin'] }, { name: '   ' }, { expiresInDays: 91 }, { expiresInDays: 0 }, { expiresInDays: 1.5 }]) {
      expect(createTokenBody.safeParse({ name: 'x', scopes: ['project:read'], projectIds: [id], ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
