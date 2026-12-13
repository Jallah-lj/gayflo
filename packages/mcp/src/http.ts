import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { looksLikeToken } from '@gayflo/core';
import { ClientError, GayfloClient } from '@gayflo/client';
import { buildServer } from './server.ts';

export interface HttpOptions {
  /** the Gayflo API this server talks to */
  api: string;
  port: number;
  fetch?: typeof fetch;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const hostOnly = (h: string) => h.replace(/:\d+$/, '').toLowerCase();

/** Loopback only, Host and Origin checked (DNS rebinding), and every request must carry its own Gayflo token. */
export function isAllowedRequest(req: Pick<IncomingMessage, 'headers'>): { ok: true } | { ok: false; status: number; message: string } {
  const host = req.headers.host;
  if (!host || !LOOPBACK.has(hostOnly(host))) return { ok: false, status: 403, message: 'Host not allowed. This server only answers on localhost.' };
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let h = '';
    try { h = new URL(origin).hostname; } catch { /* invalid */ }
    if (!LOOPBACK.has(h) && !LOOPBACK.has(`[${h}]`)) return { ok: false, status: 403, message: 'Origin not allowed. Web pages cannot talk to this server.' };
  }
  return { ok: true };
}

export function bearerOf(req: Pick<IncomingMessage, 'headers'>): string | null {
  const m = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '');
  return m && looksLikeToken(m[1]!) ? m[1]! : null;
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

/**
 * Streamable HTTP, stateless: each request builds a server for the token it carries and throws it away, so nothing is
 * remembered between requests (revoking a token in Gayflo therefore stops it on the very next call) and nothing from one
 * person's token can leak into another's. This is the HTTP twin of stdio and is for an assistant on the same computer.
 */
export function startHttp(o: HttpOptions): Promise<{ server: Server; port: number; close(): Promise<void> }> {
  const server = createServer(async (req, res) => {
    try {
      const allowed = isAllowedRequest(req);
      if (!allowed.ok) return send(res, allowed.status, { error: allowed.message });
      if (req.url !== '/mcp') return send(res, 404, { error: 'The MCP endpoint is /mcp.' });
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' }, { allow: 'POST' });
      const token = bearerOf(req);
      if (!token) return send(res, 401, { error: 'Send your Gayflo token as "Authorization: Bearer gfl_...".' }, { 'www-authenticate': 'Bearer realm="gayflo"' });
      const client = new GayfloClient({ server: o.api, token, fetch: o.fetch });
      let info;
      try {
        info = await client.whoami();
      } catch (e) {
        if (e instanceof ClientError && e.status === 401) return send(res, 401, { error: e.message }, { 'www-authenticate': 'Bearer realm="gayflo", error="invalid_token"' });
        return send(res, 502, { error: e instanceof ClientError ? e.message : 'Cannot reach Gayflo.' });
      }
      const mcp = buildServer({ client, scopes: info.token.scopes });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { void transport.close(); void mcp.close(); });
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) send(res, 500, { error: 'Internal error.' });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : o.port, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) });
    });
  });
}
