import { eq, openDb, schema, type OpenedDb } from '@gayflo/db';
import type { App } from '../../../apps/api/src/app.ts';
import { login, testApp, type Client } from '../../../apps/api/test/helpers.ts';
import type { Scope } from '@gayflo/core';

export interface Env {
  app: App;
  opened: OpenedDb;
  alice: Client;
  projectId: string;
  otherId: string;
  fetch: typeof fetch;
  mint(scopes: Scope[], over?: Record<string, unknown>): Promise<{ secret: string; id: string }>;
  close(): Promise<void>;
}

/** A real API app in memory, with a fetch that talks to it directly (no sockets needed). */
export async function makeEnv(): Promise<Env> {
  const opened = await openDb(null);
  const app = await testApp({}, { db: opened });
  const alice = await login(app, 'alice@mcp.test');
  const projectId = (await alice.req('POST', '/v1/projects', { name: 'mcp-app', template: 'blank' })).json.project.id as string;
  const otherId = (await alice.req('POST', '/v1/projects', { name: 'other-app', template: 'blank' })).json.project.id as string;
  await app.builds.whenIdle();
  let n = 1;
  const f: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const r = await app.server.inject({
      method: (init?.method ?? 'GET') as 'GET', url: url.pathname + url.search, remoteAddress: `10.55.0.${n++ % 250}`,
      headers: init?.headers as Record<string, string>, payload: init?.body as string | undefined,
    });
    return new Response(r.statusCode === 204 ? null : r.body, { status: r.statusCode, headers: r.headers as Record<string, string> });
  };
  return {
    app, opened, alice, projectId, otherId, fetch: f,
    async mint(scopes, over = {}) {
      const r = await alice.req('POST', '/v1/tokens', { name: 'mcp test', scopes, projectIds: [projectId], ...over });
      if (r.status !== 201) throw new Error(`mint ${r.status} ${JSON.stringify(r.json)}`);
      return { secret: r.json.secret, id: r.json.token.id };
    },
    async close() {
      await app.builds.whenIdle();
      await app.close();
      await opened.close();
    },
  };
}
export { eq, schema };
