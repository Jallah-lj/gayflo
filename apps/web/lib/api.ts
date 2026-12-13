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
export interface ProjectRow { id: string; name: string; template: string; headRev: number; updatedAt: string; bytesTotal: number; build: { status: string; rev: number }; activeShares: number }
export interface ShareRow { id: string; createdAt: string; expiresAt: string | null; revokedAt: string | null; hasPassword: boolean; viewCount: number; status: 'active' | 'expired' | 'revoked' }
export interface TokenRow {
  id: string; name: string; prefix: string; scopes: string[]; allProjects: boolean; projects: { id: string; name: string }[];
  expiresAt: string; createdAt: string; lastUsedAt: string | null; status: 'active' | 'expired' | 'revoked';
}
export interface ActivityRow {
  id: string; at: string; kind: 'change' | 'event'; action: string; tokenId: string | null; tokenName: string | null; projectId: string | null; projectName: string | null;
  summary: string; path: string | null; changeId: string | null; revertable: boolean; reverted: boolean;
}
export interface TemplateRow { id: string; title: string; blurb: string }
export interface RevisionRow { id: string; n: number; authorKind: 'user' | 'token' | 'system'; summary: string | null; createdAt: string }
export interface ProjectArchive { format: 'gayflo-project'; version: 1; name: string; template: string; exportedAt: string; files: { path: string; content: string }[] }
export interface DependencyReport { dependencies: { name: string; supported: boolean; files: string[] }[]; assets: { path: string; kind: 'text' | 'image' }[]; supportedImports: string[] }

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
  renameProject: (id: string, name: string) => call<{ project: ProjectRow }>('PATCH', `/v1/projects/${id}`, { name }).then((r) => r.project),
  importProject: (archive: { name: string; template: string; files: { path: string; content: string }[] }) =>
    call<{ project: { id: string } }>('POST', '/v1/projects/import', archive).then((r) => r.project),
  restoreProject: (id: string, files: { path: string; content: string }[]) =>
    call<{ rev: number }>('PUT', `/v1/projects/${id}/restore`, { files }),
  deleteProject: (id: string) => call<void>('DELETE', `/v1/projects/${id}`),
  exportProject: (id: string) => call<ProjectArchive>('GET', `/v1/projects/${id}/export`),
  revisions: (id: string, limit = 50) => call<{ revisions: RevisionRow[] }>('GET', `/v1/projects/${id}/revisions?limit=${limit}`).then((r) => r.revisions),
  dependencies: (id: string) => call<{ dependencies: DependencyReport }>('GET', `/v1/projects/${id}/dependencies`).then((r) => r.dependencies),
  project: (id: string) => call<{ project: { id: string; name: string; headRev: number }; state: ProjectState }>('GET', `/v1/projects/${id}`),
  files: (id: string) => call<{ files: { path: string; size: number }[] }>('GET', `/v1/projects/${id}/files`).then((r) => r.files),
  readFile: (id: string, path: string) => call<{ path: string; content: string }>('GET', `/v1/projects/${id}/files/${enc(path)}`),
  writeFile: (id: string, path: string, content: string) => call<{ rev: number; unchanged: boolean }>('PUT', `/v1/projects/${id}/files/${enc(path)}`, { content }),
  deleteFile: (id: string, path: string) => call<{ rev: number }>('DELETE', `/v1/projects/${id}/files/${enc(path)}`),
  renameFile: (id: string, from: string, to: string) => call<{ rev: number }>('POST', `/v1/projects/${id}/rename`, { from, to }),
  stage: (id: string) => call<{ token: string }>('POST', `/v1/projects/${id}/stage`),
  build: (id: string) => call<{ ok: true }>('POST', `/v1/projects/${id}/builds`),
  ticket: (id: string) => call<{ ticket: string }>('POST', `/v1/projects/${id}/ws-ticket`),
  shares: (id: string) => call<{ shares: ShareRow[] }>('GET', `/v1/projects/${id}/shares`).then((r) => r.shares),
  createShare: (id: string, o: { expiresInSeconds?: number | null; password?: string | null }) =>
    call<{ id: string; token: string }>('POST', `/v1/projects/${id}/shares`, o),
  tokens: () => call<{ tokens: TokenRow[] }>('GET', '/v1/tokens').then((r) => r.tokens),
  createToken: (b: { name: string; scopes: string[]; projectIds: string[]; allProjects: boolean; expiresInDays: number }) =>
    call<{ secret: string; token: TokenRow }>('POST', '/v1/tokens', b),
  revokeToken: (id: string) => call<void>('DELETE', `/v1/tokens/${id}`),
  activity: (o: { projectId?: string; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (o.projectId) q.set('projectId', o.projectId);
    if (o.limit) q.set('limit', String(o.limit));
    return call<{ activity: ActivityRow[] }>('GET', `/v1/activity${q.size ? `?${q}` : ''}`).then((r) => r.activity);
  },
  revertChange: (projectId: string, changeId: string) => call<{ ok: true }>('POST', `/v1/projects/${projectId}/changes/${changeId}/revert`),
  logsStatus: (id: string) => call<{ collecting: boolean }>('GET', `/v1/projects/${id}/logs/status`),
  uploadLogs: (id: string, events: unknown[]) => call<{ accepted: number; collecting: boolean }>('POST', `/v1/projects/${id}/logs`, { events }),
  revokeShare: (id: string, shareId: string) => call<void>('DELETE', `/v1/projects/${id}/shares/${shareId}`),
};
