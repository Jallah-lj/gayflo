import { PGlite } from '@electric-sql/pglite';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import * as schema from './schema.ts';

export * as schema from './schema.ts';
export type Db = PgliteDatabase<typeof schema>;
export { and, asc, desc, eq, gt, isNull, lt, ne, sql, inArray } from 'drizzle-orm';

export interface OpenedDb {
  db: Db;
  close(): Promise<void>;
}

/**
 * Local development database: PGlite (Postgres compiled to WASM) so no server is needed.
 * Pass dataDir=null for an in-memory database (tests). Production uses real Postgres (risk R-13).
 */
export async function openDb(dataDir: string | null): Promise<OpenedDb> {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir ?? undefined);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  return { db, close: () => client.close() };
}
