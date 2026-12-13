import type { Scope } from '@gayflo/core';

export const DEFAULT_SERVER = 'http://127.0.0.1:4000';

/** An API failure in words a person (or an agent relaying it) can act on. Never contains the token. */
export class ClientError extends Error {
  readonly status: number;
  readonly code: string;
  // No TypeScript "parameter properties": Node runs this file directly by stripping types, which does not support them.
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ClientError';
    this.status = status;
    this.code = code;
  }
}

export interface Diagnostic { file: string | null; line: number | null; col: number | null; severity: 'error' | 'warning'; message: string }
export interface ProjectState { rev: number; status: string; diagnostics: Diagnostic[]; publish: { rev: number; hash: string } | null }
export interface ProjectSummary { id: string; name: string; template: string; headRev: number; updatedAt: string; build: { status: string; rev: number } }
export interface RemoteFile { path: string; size: number; sha256: string; updatedAt: string }
export interface TokenInfo {
  token: { id: string; name: string; prefix: string; scopes: Scope[]; allProjects: boolean; projects: { id: string; name: string }[]; expiresAt: string; status: string };
  user: { email: string };
}
export type LogKind = 'console' | 'network';
export interface LogRow { id: number; kind: LogKind; at: string; event: Record<string, unknown> }
export interface LogPage { events: LogRow[]; next: number; collecting: boolean; lastEventAt: string | null; retentionHours: number; note: string }

export interface ClientOptions {
  server: string;
  token: string;
  /** injectable for tests */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export class GayfloClient {
  readonly server: string;
  private readonly token: string;
  private readonly f: typeof fetch;
  private readonly timeoutMs: number;

  constructor(o: ClientOptions) {
    this.server = o.server.replace(/\/+$/, '');
    this.token = o.token;
    this.f = o.fetch ?? fetch;
    this.timeoutMs = o.timeoutMs ?? 15_000;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.f(`${this.server}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.token}`, 'user-agent': 'gayflo-client/0.1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctl.signal,
      });
    } catch (e) {
      const timedOut = (e as Error).name === 'AbortError';
      throw new ClientError(0, timedOut ? 'timeout' : 'network', timedOut ? `The Gayflo server at ${this.server} did not answer in time.` : `Cannot reach the Gayflo server at ${this.server}. Is it running, and is the address right?`);
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 204) return undefined as T;
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      /* no body */
    }
    if (!res.ok) {
      const code = json?.error?.code ?? 'error';
      let message: string = json?.error?.message ?? `Request failed (${res.status})`;
      if (res.status === 401 && code === 'invalid_token') message = 'This token is not valid. It may have expired or been revoked. Create a new one in Gayflo under Connect tools.';
      throw new ClientError(res.status, code, message);
    }
    return json as T;
  }

  /** Who this token is and what it may do. Also the cheapest "is it still valid" check. */
  whoami = () => this.call<TokenInfo>('GET', '/v1/token');
  selfRevoke = () => this.call<void>('DELETE', '/v1/token');
  projects = () => this.call<{ projects: ProjectSummary[] }>('GET', '/v1/projects').then((r) => r.projects);
  project = (id: string) => this.call<{ project: { id: string; name: string; headRev: number }; state: ProjectState }>('GET', `/v1/projects/${id}`);
  files = (id: string) => this.call<{ files: RemoteFile[] }>('GET', `/v1/projects/${id}/files`).then((r) => r.files);
  readFile = (id: string, path: string) => this.call<{ path: string; content: string; size: number }>('GET', `/v1/projects/${id}/files/${enc(path)}`);
  writeFile = (id: string, path: string, content: string) => this.call<{ rev: number; unchanged: boolean }>('PUT', `/v1/projects/${id}/files/${enc(path)}`, { content });
  deleteFile = (id: string, path: string) => this.call<{ rev: number }>('DELETE', `/v1/projects/${id}/files/${enc(path)}`);
  renameFile = (id: string, from: string, to: string) => this.call<{ rev: number }>('POST', `/v1/projects/${id}/rename`, { from, to });
  triggerBuild = (id: string) => this.call<{ ok: true }>('POST', `/v1/projects/${id}/builds`);
  state = (id: string) => this.call<ProjectState>('GET', `/v1/projects/${id}/state`);
  links = (id: string) => this.call<{ editorUrl: string; previewOrigin: string }>('GET', `/v1/projects/${id}/links`);
  createShare = (id: string, expiresInSeconds?: number) => this.call<{ id: string; token: string; url: string }>('POST', `/v1/projects/${id}/shares`, expiresInSeconds ? { expiresInSeconds } : {});
  logs = (id: string, q: { kind?: LogKind; after?: number; tail?: number; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined) qs.set(k, String(v));
    return this.call<LogPage>('GET', `/v1/projects/${id}/logs${qs.size ? `?${qs}` : ''}`);
  };

  /** Find a project by its name (what people type) or its id. */
  async resolveProject(nameOrId: string): Promise<ProjectSummary> {
    const all = await this.projects();
    const hit = all.find((p) => p.id === nameOrId) ?? all.find((p) => p.name === nameOrId.toLowerCase());
    if (!hit) {
      const names = all.map((p) => p.name).join(', ') || 'none';
      throw new ClientError(404, 'not_found', `No project called "${nameOrId}" is available to this token. Projects this token can see: ${names}.`);
    }
    return hit;
  }
}

/** Remove anything shaped like a Gayflo token from text before it is printed or logged. */
export function redactTokens(text: string): string {
  return text.replace(/gfl_[A-Za-z0-9_-]{8,}/g, 'gfl_[redacted]');
}
