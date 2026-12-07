/**
 * The simulated device environment and the postMessage protocol between the workbench (platform origin),
 * the preview shell (preview origin) and the app frame (opaque origin).
 *
 * Dependency-free on purpose: the preview shell bundles this file for the browser, and everything that
 * arrives over postMessage is untrusted until `sanitizeEnv` has rebuilt it field by field.
 */
export type ColorScheme = 'light' | 'dark';
export interface Insets { top: number; right: number; bottom: number; left: number }

/** What the app can observe about the "device". Size is NOT here: the frame is sized to it and the app measures it. */
export interface PreviewEnv {
  colorScheme: ColorScheme;
  /** window.devicePixelRatio reported to the app (3 for @3x iPhones, 2.625 for a 420 dpi Pixel). */
  scale: number;
  insets: Insets;
}

export const DEFAULT_ENV: PreviewEnv = { colorScheme: 'light', scale: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 } };

const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

/** Rebuild an environment from untrusted input. Returns null if anything is off, so a bad message changes nothing. */
export function sanitizeEnv(input: unknown): PreviewEnv | null {
  if (typeof input !== 'object' || input === null) return null;
  const o = input as Record<string, unknown>;
  if (o.colorScheme !== 'light' && o.colorScheme !== 'dark') return null;
  const scale = num(o.scale, 1, 5);
  const ins = o.insets as Record<string, unknown> | null;
  if (scale === null || typeof ins !== 'object' || ins === null) return null;
  const top = num(ins.top, 0, 200), right = num(ins.right, 0, 200), bottom = num(ins.bottom, 0, 200), left = num(ins.left, 0, 200);
  if (top === null || right === null || bottom === null || left === null) return null;
  return { colorScheme: o.colorScheme, scale, insets: { top, right, bottom, left } };
}

/* ------------------------------------------------------------------ messages */

/** Workbench -> shell. */
export type ToShell = { gfw: 1; type: 'hello' } | { gfw: 1; type: 'env'; env: PreviewEnv };

/** Shell -> workbench. Only ever sent to an origin that completed the handshake. */
export type ToWorkbench =
  | { gfw: 1; type: 'ready' }
  /** `gen` counts app-frame loads, because request ids restart at 1 in every new frame. */
  | { gfw: 1; type: 'events'; events: LogEvent[]; dropped: number; gen: number }
  | { gfw: 1; type: 'rendered' };

/* ------------------------------------------------------------------ captured events */

export interface ConsoleEvent { k: 'console'; ts: number; level: 'log' | 'info' | 'warn' | 'error' | 'debug'; text: string }
export interface ErrorEvent_ { k: 'error'; ts: number; text: string; line: number | null; col: number | null }
export interface NetEvent {
  k: 'net';
  id: number;
  ts: number;
  via: 'fetch' | 'xhr';
  method: string;
  url: string;
  /** null while pending */
  status: number | null;
  statusText: string;
  durationMs: number | null;
  reqHeaders: [string, string][];
  resHeaders: [string, string][];
  reqSize: number | null;
  resSize: number | null;
  /** body previews, truncated */
  reqBody: string | null;
  resBody: string | null;
  error: string | null;
}
export type LogEvent = ConsoleEvent | ErrorEvent_ | NetEvent;

export const CAPTURE = {
  /** per 100 ms batch leaving the app frame */
  batchMax: 200,
  /** hard cap on events accepted per second inside the app frame; the rest are counted as dropped */
  perSecondMax: 2000,
  /** events waiting to leave the app frame; oldest are dropped (and counted) beyond this */
  queueMax: 5000,
  consoleBuffer: 2000,
  netBuffer: 1000,
  textMax: 4000,
  bodyMax: 2048,
  headersMax: 40,
  /** header NAMES whose values never leave the app frame (exports must not contain credentials) */
  redactHeaders: ['authorization', 'proxy-authorization', 'cookie', 'set-cookie', 'x-api-key', 'x-auth-token'],
} as const;

/* ------------------------------------------------------------------ event sanitising */

const LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;
const str = (v: unknown, max: number): string => (typeof v === 'string' ? (v.length > max ? `${v.slice(0, max)}… [+${v.length - max} chars]` : v) : v == null ? '' : String(v).slice(0, max));
const strOrNull = (v: unknown, max: number): string | null => (v == null ? null : str(v, max));
const intOrNull = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null);
const REDACTED = '[redacted]';
const redactSet = new Set<string>(CAPTURE.redactHeaders);

function headers(v: unknown): [string, string][] {
  if (!Array.isArray(v)) return [];
  const out: [string, string][] = [];
  for (const h of v) {
    if (out.length >= CAPTURE.headersMax) break;
    if (!Array.isArray(h) || typeof h[0] !== 'string') continue;
    const name = h[0].slice(0, 100).toLowerCase();
    out.push([name, redactSet.has(name) ? REDACTED : str(h[1], 500)]);
  }
  return out;
}

/**
 * Rebuild captured events from untrusted input (the app frame is user code). Unknown kinds are dropped, every
 * string is truncated, numbers are range-checked and credential headers are redacted by NAME, so a log export
 * can never contain them even if the capture code in the app frame is bypassed.
 */
export function sanitizeEvents(input: unknown, now: number = Date.now()): LogEvent[] {
  if (!Array.isArray(input)) return [];
  const out: LogEvent[] = [];
  for (const e of input.slice(0, CAPTURE.batchMax)) {
    if (typeof e !== 'object' || e === null) continue;
    const o = e as Record<string, unknown>;
    const ts = typeof o.ts === 'number' && Number.isFinite(o.ts) ? o.ts : now;
    if (o.k === 'console') {
      const level = (LEVELS as readonly unknown[]).includes(o.level) ? (o.level as ConsoleEvent['level']) : 'log';
      out.push({ k: 'console', ts, level, text: str(o.text, CAPTURE.textMax) });
    } else if (o.k === 'error') {
      out.push({ k: 'error', ts, text: str(o.text, CAPTURE.textMax), line: intOrNull(o.line, 0, 1e9), col: intOrNull(o.col, 0, 1e9) });
    } else if (o.k === 'net') {
      const id = intOrNull(o.id, 0, 2 ** 31);
      if (id === null) continue;
      out.push({
        k: 'net', id, ts, via: o.via === 'xhr' ? 'xhr' : 'fetch', method: str(o.method, 16).toUpperCase() || 'GET', url: str(o.url, 2000),
        status: intOrNull(o.status, 0, 999), statusText: str(o.statusText, 100), durationMs: intOrNull(o.durationMs, 0, 3.6e6),
        reqHeaders: headers(o.reqHeaders), resHeaders: headers(o.resHeaders), reqSize: intOrNull(o.reqSize, 0, 2 ** 40), resSize: intOrNull(o.resSize, 0, 2 ** 40),
        reqBody: strOrNull(o.reqBody, CAPTURE.bodyMax), resBody: strOrNull(o.resBody, CAPTURE.bodyMax), error: strOrNull(o.error, 500),
      });
    }
  }
  return out;
}

/** Message envelope check shared by shell and workbench. */
export function isGfw(d: unknown): d is { gfw: 1; type: string } {
  return typeof d === 'object' && d !== null && (d as { gfw?: unknown }).gfw === 1 && typeof (d as { type?: unknown }).type === 'string';
}
