export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? `Request failed (${res.status})`);
  return json as T;
}

export interface Diagnostic { file: string | null; line: number | null; col: number | null; severity: 'error' | 'warning'; message: string }
export interface PublishInfo { rev: number; hash: string; vendorHash: string }
export interface ProjectState { rev: number; status: string; diagnostics: Diagnostic[]; publish: PublishInfo | null }
export interface ProjectRow { id: string; name: string; template: string; headRev: number; updatedAt: string; build: { status: string; rev: number }; activeShares: number }
export interface ShareRow { id: string; createdAt: string; expiresAt: string | null; revokedAt: string | null; hasPassword: boolean; viewCount: number; status: 'active' | 'expired' | 'revoked' }
export interface TemplateRow { id: string; title: string; blurb: string }

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export const api = {
  async me(): Promise<{ id: string; email: string } | null> {
    try {
      return (await call<{ user: { id: string; email: string } }>('GET', '/v1/me')).user;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  },
  start: (email: string) => call<{ ok: true; devCode?: string }>('POST', '/v1/auth/start', { email }),
  verify: (email: string, code: string) => call<{ user: { id: string; email: string } }>('POST', '/v1/auth/verify', { email, code }),
  logout: () => call<{ ok: true }>('POST', '/v1/auth/logout'),
  templates: () => call<TemplateRow[]>('GET', '/v1/templates'),
  projects: () => call<{ projects: ProjectRow[] }>('GET', '/v1/projects').then((r) => r.projects),
  createProject: (name: string, template: string) => call<{ project: { id: string } }>('POST', '/v1/projects', { name, template }).then((r) => r.project),
  deleteProject: (id: string) => call<void>('DELETE', `/v1/projects/${id}`),
  project: (id: string) => call<{ project: { id: string; name: string; headRev: number }; state: ProjectState }>('GET', `/v1/projects/${id}`),
  files: (id: string) => call<{ files: { path: string; size: number }[] }>('GET', `/v1/projects/${id}/files`).then((r) => r.files),
  readFile: (id: string, path: string) => call<{ path: string; content: string }>('GET', `/v1/projects/${id}/files/${enc(path)}`),
  writeFile: (id: string, path: string, content: string) => call<{ rev: number; unchanged: boolean }>('PUT', `/v1/projects/${id}/files/${enc(path)}`, { content }),
  deleteFile: (id: string, path: string) => call<{ rev: number }>('DELETE', `/v1/projects/${id}/files/${enc(path)}`),
  renameFile: (id: string, from: string, to: string) => call<{ rev: number }>('POST', `/v1/projects/${id}/rename`, { from, to }),
  stage: (id: string) => call<{ token: string }>('POST', `/v1/projects/${id}/stage`),
  ticket: (id: string) => call<{ ticket: string }>('POST', `/v1/projects/${id}/ws-ticket`),
  shares: (id: string) => call<{ shares: ShareRow[] }>('GET', `/v1/projects/${id}/shares`).then((r) => r.shares),
  createShare: (id: string, o: { expiresInSeconds?: number | null; password?: string | null }) =>
    call<{ id: string; token: string }>('POST', `/v1/projects/${id}/shares`, o),
  revokeShare: (id: string, shareId: string) => call<void>('DELETE', `/v1/projects/${id}/shares/${shareId}`),
};
