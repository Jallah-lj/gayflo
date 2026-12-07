#!/usr/bin/env node
import { startHttp } from './http.ts';
import { runStdio } from './stdio.ts';
import { DEFAULT_SERVER, resolveCredentials } from '@gayflo/client';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(`gayflo-mcp: Gayflo as an MCP server.

  gayflo-mcp                    stdio (for Claude Code, Cursor, VS Code, Codex, Gemini CLI, Zed)
  gayflo-mcp --http [--port N]  Streamable HTTP on http://127.0.0.1:N/mcp (default 4200); each request carries its own token

Token: from "gayflo login", or GAYFLO_TOKEN. Server address: GAYFLO_API (default ${DEFAULT_SERVER}).
`);
} else if (args.includes('--http')) {
  const i = args.indexOf('--port');
  const port = i >= 0 ? Number(args[i + 1]) : 4200;
  const api = resolveCredentials().server;
  const r = await startHttp({ api, port });
  process.stderr.write(`gayflo-mcp: http://127.0.0.1:${r.port}/mcp  (Authorization: Bearer <your gfl_ token>)  api=${api}\n`);
} else {
  await runStdio();
}
