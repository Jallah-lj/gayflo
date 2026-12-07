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
