/** WebSocket protocol v1 (docs/00-plan/02-architecture.md §5). */
export type BuildStatus = 'queued' | 'building' | 'ok' | 'error' | 'cancelled' | 'timeout';

export interface Diagnostic {
  file: string | null;
  line: number | null;
  col: number | null;
  severity: 'error' | 'warning';
  message: string;
}

export interface PublishInfo {
  rev: number;
  hash: string;
  vendorHash: string;
}

export interface ProjectState {
  rev: number;
  status: BuildStatus | 'none';
  diagnostics: Diagnostic[];
  publish: PublishInfo | null;
}

export type ClientFrame =
  | { t: 'hello'; v: 1; ticket: string; project: string }
  | { t: 'hello'; v: 1; share: string; password?: string }
  | { t: 'rendered'; rev: number; ms: number }
  | { t: 'ping' };

export type ServerFrame =
  | { t: 'ready'; seq: number; state: ProjectState }
  | { t: 'build'; seq: number; rev: number; status: BuildStatus; diagnostics: Diagnostic[] }
  | { t: 'publish'; seq: number; publish: PublishInfo }
  | { t: 'revoked'; seq: number }
  | { t: 'error'; code: string; message: string }
  | { t: 'pong' };

export const WS_LIMITS = {
  helloTimeoutMs: 5_000,
  maxFrameBytes: 4 * 1024,
  heartbeatMs: 20_000,
} as const;
