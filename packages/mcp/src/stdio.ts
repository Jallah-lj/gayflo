import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { GayfloClient, resolveCredentials } from '@gayflo/client';
import { buildServer } from './server.ts';

/** Run over stdin/stdout. NOTHING else may print to stdout: it is the protocol channel. Messages go to stderr. */
export async function runStdio(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const cred = resolveCredentials(env);
  if (!cred.token) {
    process.stderr.write('gayflo-mcp: no token. Run "gayflo login", or set GAYFLO_TOKEN (and GAYFLO_API if not local).\n');
    process.exit(1);
  }
  const client = new GayfloClient({ server: cred.server, token: cred.token });
  let scopes;
  try {
    scopes = (await client.whoami()).token.scopes;
  } catch (e) {
    process.stderr.write(`gayflo-mcp: ${(e as Error).message}\n`);
    process.exit(1);
  }
  const server = buildServer({ client, scopes });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`gayflo-mcp: ready (${cred.server}, token from ${cred.source})\n`);
}
