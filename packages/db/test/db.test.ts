import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '@gayflo/core';
import { eq, openDb, schema, type OpenedDb } from '../src/index.ts';

let o: OpenedDb;
const uid = uuidv7();
const pid = uuidv7();

beforeAll(async () => {
  o = await openDb(null);
  await o.db.insert(schema.users).values({ id: uid, email: 'a@example.com' });
  await o.db.insert(schema.projects).values({ id: pid, ownerId: uid, name: 'demo', template: 'blank' });
});
afterAll(() => o.close());

describe('schema constraints', () => {
  it('migrations apply to an empty database', async () => {
    const rows = await o.db.select().from(schema.users);
    expect(rows).toHaveLength(1);
  });

  it('rejects upper-case emails (stored lower-cased)', async () => {
    await expect(o.db.insert(schema.users).values({ id: uuidv7(), email: 'B@Example.com' })).rejects.toThrow();
  });

  it('rejects duplicate emails', async () => {
    await expect(o.db.insert(schema.users).values({ id: uuidv7(), email: 'a@example.com' })).rejects.toThrow();
  });

  it('file paths are unique case-insensitively per project', async () => {
    const row = { projectId: pid, content: 'x', size: 1, sha256: 'ab' };
    await o.db.insert(schema.projectFiles).values({ ...row, path: 'App.tsx' });
    await expect(o.db.insert(schema.projectFiles).values({ ...row, path: 'app.tsx' })).rejects.toThrow();
  });

  it('project name is unique per owner while live, reusable after soft delete', async () => {
    await expect(
      o.db.insert(schema.projects).values({ id: uuidv7(), ownerId: uid, name: 'demo', template: 'blank' }),
    ).rejects.toThrow();
    await o.db.update(schema.projects).set({ deletedAt: new Date() }).where(eq(schema.projects.id, pid));
    await o.db.insert(schema.projects).values({ id: uuidv7(), ownerId: uid, name: 'demo', template: 'blank' });
  });

  it('deleting a user cascades to projects and files', async () => {
    await o.db.delete(schema.users).where(eq(schema.users.id, uid));
    expect(await o.db.select().from(schema.projects)).toHaveLength(0);
    expect(await o.db.select().from(schema.projectFiles)).toHaveLength(0);
  });
});

describe('Phase 3 tables', () => {
  const owner = uuidv7();
  const proj = uuidv7();
  const tok = uuidv7();
  const base = { userId: owner, name: 'k', prefix: 'gfl_abcdef', scopes: ['project:read'], expiresAt: new Date(Date.now() + 1e6) };
  beforeAll(async () => {
    await o.db.insert(schema.users).values({ id: owner, email: 'owner3@example.com' });
    await o.db.insert(schema.projects).values({ id: proj, ownerId: owner, name: 'p3', template: 'blank' });
    await o.db.insert(schema.apiTokens).values({ ...base, id: tok, tokenHash: 'h1' });
  });

  it('a token hash is unique, and a token defaults to no projects (not all)', async () => {
    await expect(o.db.insert(schema.apiTokens).values({ ...base, id: uuidv7(), tokenHash: 'h1' })).rejects.toThrow();
    const [row] = await o.db.select().from(schema.apiTokens).where(eq(schema.apiTokens.id, tok));
    expect(row!.allProjects).toBe(false);
    expect(row!.revokedAt).toBeNull();
  });

  it('a token cannot be tied to the same project twice, nor to a project that does not exist', async () => {
    await o.db.insert(schema.tokenProjects).values({ tokenId: tok, projectId: proj });
    await expect(o.db.insert(schema.tokenProjects).values({ tokenId: tok, projectId: proj })).rejects.toThrow();
    await expect(o.db.insert(schema.tokenProjects).values({ tokenId: tok, projectId: uuidv7() })).rejects.toThrow();
  });

  it('change log rows keep their history when the token is deleted; the token name is not needed to revert', async () => {
    const id = uuidv7();
    await o.db.insert(schema.changeLog).values({ id, projectId: proj, tokenId: tok, rev: 2, op: 'write', path: 'App.tsx', beforeExists: true, beforeContent: 'old', afterSha: 'ab', revertable: true });
    await o.db.delete(schema.apiTokens).where(eq(schema.apiTokens.id, tok));
    const [row] = await o.db.select().from(schema.changeLog).where(eq(schema.changeLog.id, id));
    expect(row).toMatchObject({ tokenId: null, beforeContent: 'old', revertable: true });
    expect(await o.db.select().from(schema.tokenProjects)).toHaveLength(0);
  });

  it('log rows are ordered by an increasing id', async () => {
    await o.db.insert(schema.previewLogs).values([{ projectId: proj, kind: 'console', payload: { text: 'a' } }, { projectId: proj, kind: 'network', payload: { url: '/x' } }]);
    const rows = await o.db.select().from(schema.previewLogs).where(eq(schema.previewLogs.projectId, proj));
    expect(rows.map((r) => r.kind)).toEqual(['console', 'network']);
    expect(rows[1]!.id).toBeGreaterThan(rows[0]!.id);
  });

  it('deleting the project removes its logs, changes and token links', async () => {
    await o.db.delete(schema.projects).where(eq(schema.projects.id, proj));
    expect(await o.db.select().from(schema.previewLogs).where(eq(schema.previewLogs.projectId, proj))).toHaveLength(0);
    expect(await o.db.select().from(schema.changeLog).where(eq(schema.changeLog.projectId, proj))).toHaveLength(0);
  });
});
