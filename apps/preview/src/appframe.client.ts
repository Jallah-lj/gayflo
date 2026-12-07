/**
 * Runs INSIDE the sandboxed app frame, before the vendor bundle and the user's code (stage previews only).
 * It does four things:
 *   1. holds the simulated device environment and applies changes live (no reload),
 *   2. makes `matchMedia('(prefers-color-scheme: …)')` and `devicePixelRatio` answer for the simulated device,
 *   3. captures console, errors and network requests (fetch + XMLHttpRequest),
 *   4. batches captured events to the parent (the preview shell) with a hard rate cap.
 * It is not a security boundary: the user's code shares this frame and can bypass it. Everything it sends is
 * treated as untrusted by the shell (see `sanitizeEvents`).
 */
import { CAPTURE, DEFAULT_ENV, sanitizeEnv, type LogEvent, type NetEvent, type PreviewEnv } from '@gayflo/devices/env';

/* eslint-disable @typescript-eslint/no-explicit-any */
const w = window as any;
const send = (m: unknown) => { try { parent.postMessage(m, '*'); } catch { /* parent gone */ } };
const setT = w.setTimeout.bind(window) as (fn: () => void, ms: number) => number;
const now = () => Date.now();

/* ------------------------------------------------------------ 1. environment */
let env: PreviewEnv = sanitizeEnv(w.__GF_INIT__) ?? DEFAULT_ENV;
const subs = new Set<() => void>();
w.__GF_ENV__ = { get: () => env, subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; } };

/* ------------------------------------------------------------ 2. media query + pixel ratio */
interface Mq { want: 'dark' | 'light'; last: boolean; listeners: Set<(e: { matches: boolean; media: string }) => void>; media: string }
const mqs: Mq[] = [];
const isDark = () => env.colorScheme === 'dark';
const realMatchMedia = w.matchMedia?.bind(window) as ((q: string) => MediaQueryList) | undefined;
if (realMatchMedia) {
  w.matchMedia = (query: string) => {
    const m = /^\s*\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)\s*$/i.exec(String(query));
    if (!m) return realMatchMedia(query);
    const mq: Mq = { want: m[1]!.toLowerCase() as 'dark' | 'light', last: false, listeners: new Set(), media: String(query) };
    mq.last = (mq.want === 'dark') === isDark();
    mqs.push(mq);
    const add = (fn: any) => { if (typeof fn === 'function') mq.listeners.add(fn); else if (fn && typeof fn.handleEvent === 'function') mq.listeners.add((e) => fn.handleEvent(e)); };
    return {
      media: mq.media,
      get matches() { return (mq.want === 'dark') === isDark(); },
      onchange: null,
      addListener: add, removeListener: (fn: any) => { mq.listeners.delete(fn); },
      addEventListener: (t: string, fn: any) => { if (t === 'change') add(fn); },
      removeEventListener: (t: string, fn: any) => { if (t === 'change') mq.listeners.delete(fn); },
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  };
}
try { Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => env.scale }); } catch { /* keep the real value */ }

function applyEnv(next: PreviewEnv) {
  const schemeChanged = next.colorScheme !== env.colorScheme;
  env = next;
  document.documentElement.style.colorScheme = env.colorScheme; // native scrollbars and form controls follow
  if (schemeChanged) {
    for (const mq of mqs) {
      const matches = (mq.want === 'dark') === isDark();
      if (matches !== mq.last) { mq.last = matches; for (const fn of [...mq.listeners]) try { fn({ matches, media: mq.media }); } catch (e) { console.error(e); } }
    }
  }
  for (const fn of [...subs]) try { fn(); } catch { /* a subscriber must not break the others */ }
  // react-native-web's Dimensions re-reads devicePixelRatio and the viewport on resize
  try { window.visualViewport?.dispatchEvent(new Event('resize')); } catch { /* ignore */ }
  window.dispatchEvent(new Event('resize'));
}
document.documentElement.style.colorScheme = env.colorScheme;

addEventListener('message', (ev) => {
  if (ev.source !== parent) return; // only the preview shell may change the environment
  const d = ev.data as { gf?: number; type?: string; env?: unknown } | null;
  if (!d || d.gf !== 1 || d.type !== 'env') return;
  const next = sanitizeEnv(d.env);
  if (next) applyEnv(next);
});

/* ------------------------------------------------------------ 4. batching (declared before capture uses it) */
const queue: LogEvent[] = [];
let dropped = 0;
let timer = 0;
let secStart = 0;
let secCount = 0;
function flush() {
  timer = 0;
  if (!queue.length && !dropped) return;
  const events = queue.splice(0, CAPTURE.batchMax);
  const d = dropped;
  dropped = 0;
  send({ gf: 1, type: 'events', events, dropped: d });
  if (queue.length) timer = setT(flush, 100);
}
function emit(e: LogEvent) {
  const t = now();
  if (t - secStart >= 1000) { secStart = t; secCount = 0; }
  if (++secCount > CAPTURE.perSecondMax) { dropped++; return; }
  if (queue.length >= CAPTURE.queueMax) { queue.shift(); dropped++; }
  queue.push(e);
  if (!timer) timer = setT(flush, 100);
}

/* ------------------------------------------------------------ 3. capture: console */
function show(v: unknown, depth: number, seen: Set<unknown>): string {
  try {
    if (typeof v === 'string') return depth === 0 ? v : JSON.stringify(v);
    if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v) + (typeof v === 'bigint' ? 'n' : '');
    if (typeof v === 'symbol') return v.toString();
    if (typeof v === 'function') return `ƒ ${v.name || '(anonymous)'}()`;
    if (v instanceof Error) return depth === 0 ? (v.stack || `${v.name}: ${v.message}`) : `${v.name}: ${v.message}`;
    if (typeof Node !== 'undefined' && v instanceof Node) return `<${(v as Element).localName ?? v.nodeName.toLowerCase()}>`;
    if (seen.has(v)) return '[Circular]';
    if (depth > 2) return Array.isArray(v) ? '[…]' : '{…}';
    seen.add(v);
    try {
      if (Array.isArray(v)) {
        const items = v.slice(0, 20).map((x) => show(x, depth + 1, seen));
        return `[${items.join(', ')}${v.length > 20 ? `, … ${v.length - 20} more` : ''}]`;
      }
      if (v instanceof Date) return v.toISOString();
      const keys = Object.keys(v as object);
      const items = keys.slice(0, 20).map((k) => `${k}: ${show((v as any)[k], depth + 1, seen)}`);
      return `{${items.join(', ')}${keys.length > 20 ? `, … ${keys.length - 20} more` : ''}}`;
    } finally { seen.delete(v); }
  } catch { return '[unprintable]'; }
}

function format(args: unknown[]): string {
  let i = 0;
  let out = '';
  const first = args[0];
  if (typeof first === 'string' && first.includes('%') && args.length > 1) {
    i = 1;
    out = first.replace(/%([sdifoOjc%])/g, (m, c: string) => {
      if (c === '%') return '%';
      if (i >= args.length) return m;
      const a = args[i++];
      if (c === 'c') return '';
      if (c === 's') return typeof a === 'string' ? a : show(a, 1, new Set());
      if (c === 'd' || c === 'i') return String(c === 'i' ? parseInt(String(a), 10) : Number(a));
      if (c === 'f') return String(parseFloat(String(a)));
      return show(a, 1, new Set());
    });
    for (; i < args.length; i++) out += ' ' + show(args[i], 0, new Set());
    return out;
  }
  return args.map((a) => show(a, 0, new Set())).join(' ');
}

for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const orig = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    try { emit({ k: 'console', ts: now(), level, text: format(args) }); } catch { /* never break the app's logging */ }
    orig(...args);
  };
}
addEventListener('error', (e) => { emit({ k: 'error', ts: now(), text: String(e.message || 'Error'), line: e.lineno || null, col: e.colno || null }); });
addEventListener('unhandledrejection', (e) => {
  const r = e.reason as { message?: unknown } | undefined;
  emit({ k: 'error', ts: now(), text: `Unhandled promise rejection: ${String((r && r.message) || r)}`, line: null, col: null });
});

/* ------------------------------------------------------------ 3. capture: network */
let netId = 0;
const redact = new Set<string>(CAPTURE.redactHeaders);
const hdr = (name: string, value: string): [string, string] => [name.toLowerCase(), redact.has(name.toLowerCase()) ? '[redacted]' : value];
function pairs(h: unknown): [string, string][] {
  const out: [string, string][] = [];
  try {
    if (!h) return out;
    if (typeof Headers !== 'undefined' && h instanceof Headers) h.forEach((v, k) => out.push(hdr(k, v)));
    else if (Array.isArray(h)) for (const [k, v] of h as [string, string][]) out.push(hdr(String(k), String(v)));
    else for (const k of Object.keys(h as object)) out.push(hdr(k, String((h as any)[k])));
  } catch { /* ignore */ }
  return out.slice(0, CAPTURE.headersMax);
}
function bodyOf(b: unknown): { preview: string | null; size: number | null } {
  if (b == null) return { preview: null, size: null };
  if (typeof b === 'string') return { preview: b.slice(0, CAPTURE.bodyMax), size: new Blob([b]).size };
  if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) { const s = b.toString(); return { preview: s.slice(0, CAPTURE.bodyMax), size: s.length }; }
  if (typeof Blob !== 'undefined' && b instanceof Blob) return { preview: `[Blob ${b.type || 'binary'}]`, size: b.size };
  if (typeof FormData !== 'undefined' && b instanceof FormData) return { preview: '[FormData]', size: null };
  if (b instanceof ArrayBuffer) return { preview: '[ArrayBuffer]', size: b.byteLength };
  return { preview: `[${Object.prototype.toString.call(b).slice(8, -1)}]`, size: null };
}
const TEXTY = /json|text|xml|javascript|html|x-www-form-urlencoded/i;

async function peek(res: Response): Promise<{ text: string | null; size: number | null }> {
  const ct = res.headers.get('content-type') || '';
  const len = Number(res.headers.get('content-length'));
  if (!TEXTY.test(ct) || !res.body) return { text: null, size: Number.isFinite(len) && len > 0 ? len : null };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = '';
  let bytes = 0;
  let capped = false;
  while (bytes < CAPTURE.bodyMax * 4) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    text += dec.decode(value, { stream: true });
    if (text.length >= CAPTURE.bodyMax) { capped = true; break; }
  }
  if (capped || bytes >= CAPTURE.bodyMax * 4) void reader.cancel().catch(() => undefined);
  return { text: text.slice(0, CAPTURE.bodyMax), size: Number.isFinite(len) && len > 0 ? len : capped ? null : bytes };
}

const origFetch = w.fetch as typeof fetch | undefined;
if (origFetch) {
  w.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const id = ++netId;
    const t0 = performance.now();
    let base: NetEvent = { k: 'net', id, ts: now(), via: 'fetch', method: 'GET', url: '', status: null, statusText: '', durationMs: null, reqHeaders: [], resHeaders: [], reqSize: null, resSize: null, reqBody: null, resBody: null, error: null };
    try {
      const req = typeof Request !== 'undefined' && input instanceof Request ? input : null;
      const b = bodyOf(init?.body);
      base = { ...base, url: String(req ? req.url : input), method: String(init?.method || req?.method || 'GET'), reqHeaders: pairs(init?.headers ?? req?.headers), reqBody: b.preview, reqSize: b.size };
    } catch { /* capture is best effort */ }
    emit(base);
    return (origFetch as (...a: unknown[]) => Promise<Response>).apply(this, arguments as unknown as unknown[]).then(
      (res) => {
        try {
          const done: NetEvent = { ...base, status: res.status, statusText: res.statusText, durationMs: Math.round(performance.now() - t0), resHeaders: pairs(res.headers), resSize: Number(res.headers.get('content-length')) || null };
          emit(done);
          peek(res.clone()).then((p) => emit({ ...done, resBody: p.text, resSize: done.resSize ?? p.size }), () => undefined);
        } catch { /* ignore */ }
        return res;
      },
      (err: unknown) => {
        emit({ ...base, durationMs: Math.round(performance.now() - t0), error: String((err as Error)?.message || err) });
        throw err;
      },
    );
  };
}

const XHR = w.XMLHttpRequest as typeof XMLHttpRequest | undefined;
if (XHR) {
  const meta = new WeakMap<XMLHttpRequest, { method: string; url: string; headers: [string, string][] }>();
  const { open, send: xsend, setRequestHeader } = XHR.prototype;
  XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
    meta.set(this, { method: String(method), url: String(url), headers: [] });
    return (open as (...a: unknown[]) => void).apply(this, arguments as unknown as unknown[]);
  } as typeof open;
  XHR.prototype.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
    meta.get(this)?.headers.push(hdr(String(name), String(value)));
    return setRequestHeader.call(this, name, value);
  };
  XHR.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this);
    if (m) {
      const id = ++netId;
      const t0 = performance.now();
      const b = bodyOf(body);
      const base: NetEvent = { k: 'net', id, ts: now(), via: 'xhr', method: m.method, url: m.url, status: null, statusText: '', durationMs: null, reqHeaders: m.headers.slice(0, CAPTURE.headersMax), resHeaders: [], reqSize: b.size, resSize: null, reqBody: b.preview, resBody: null, error: null };
      emit(base);
      this.addEventListener('loadend', () => {
        try {
          const raw = this.getAllResponseHeaders();
          const resHeaders = raw.trim() ? raw.trim().split(/\r?\n/).map((l) => { const i = l.indexOf(':'); return hdr(l.slice(0, i), l.slice(i + 1).trim()); }) : [];
          const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : null;
          emit({ ...base, status: this.status || null, statusText: this.statusText, durationMs: Math.round(performance.now() - t0), resHeaders: resHeaders.slice(0, CAPTURE.headersMax), resBody: text ? text.slice(0, CAPTURE.bodyMax) : null, resSize: text ? text.length : null, error: this.status === 0 ? 'Request failed' : null });
        } catch { /* ignore */ }
      });
    }
    return xsend.call(this, body);
  };
}

send({ gf: 1, type: 'hello' }); // the shell answers with the latest environment
