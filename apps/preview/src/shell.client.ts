/**
 * Runs in the viewer's browser, on the PREVIEW origin. This is our code, not the user's.
 * It owns the token, the WebSocket and the network. The user's app runs in a nested sandboxed iframe
 * (opaque origin, scripts only) that never sees the token, cookies or this origin's storage (threat T-03/T-04).
 */
import { DEFAULT_ENV, isGfw, sanitizeEnv, sanitizeEvents, type PreviewEnv, type ToWorkbench } from '@gayflo/devices/env';

/** Compiled app-frame script (environment + capture), embedded at build time by the server. */
declare const __APPFRAME_JS__: string;

interface Publish { rev: number; hash: string; vendorHash: string }
interface State { rev: number; status: string; diagnostics: unknown[]; publish: Publish | null }

const token = location.pathname.split('/')[2] ?? '';
const base = `/s/${token}`;
const stage = document.getElementById('stage') as HTMLElement;
const notice = document.getElementById('notice') as HTMLElement;
const kind = document.body.dataset.kind;

// Home-screen metadata for share links. The links are added here, not written into the HTML, because the token is
// never put into the page (it lives only in the URL). The author's own stage (kind "stage") gets none.
if (kind === 'share') {
  const add = (rel: string, href: string, extra: Record<string, string> = {}) => {
    const l = document.createElement('link');
    l.rel = rel; l.href = href;
    for (const [k, v] of Object.entries(extra)) l.setAttribute(k, v);
    document.head.appendChild(l);
  };
  // credentials: a password-protected link keeps its unlock cookie for the manifest too
  add('manifest', `${base}/manifest.webmanifest`, { crossorigin: 'use-credentials' });
  add('apple-touch-icon', `${base}/icon/180.png`);
}

let vendor: { hash: string; code: string } | null = null;
let loadedHash: string | null = null;
let loading: string | null = null;
let current: HTMLIFrameElement | null = null;
let ws: WebSocket | null = null;
let attempt = 0;
const listeners = new WeakMap<HTMLIFrameElement, (ev: MessageEvent) => void>();

// Device simulation and log capture exist only for the author's workbench (kind "stage"), never for share links.
const isStage = kind === 'stage';
const parents = (document.body.dataset.parents ?? '').split(' ').filter(Boolean);
let workbench: string | null = null; // set only after a verified handshake
let env: PreviewEnv = DEFAULT_ENV;
let gen = 0; // app-frame loads so far

const toWorkbench = (m: ToWorkbench) => {
  // exact target origin: if the parent navigated elsewhere the browser drops the message
  // a detached iframe's `parent` is itself: nothing to tell
  if (workbench && parent !== window) try { parent.postMessage(m, workbench); } catch { /* ignore */ }
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function say(text: string | null, tone: 'info' | 'error' = 'info') {
  if (!text) {
    notice.hidden = true;
    return;
  }
  notice.textContent = text;
  notice.dataset.tone = tone;
  notice.hidden = false;
}

function esc(code: string) {
  // keep user code from closing our inline <script> early
  return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
}

const PRELUDE = `(function(){
  var send=function(m){try{parent.postMessage(m,'*')}catch(e){}};
  window.addEventListener('error',function(e){send({gf:1,type:'error',message:String(e.message||'Error'),line:e.lineno||null,col:e.colno||null})});
  window.addEventListener('unhandledrejection',function(e){var r=e.reason;send({gf:1,type:'error',message:'Unhandled promise rejection: '+String((r&&r.message)||r)})});
  var done=false;function fire(empty){if(done)return;done=true;send({gf:1,type:'rendered',empty:!!empty})}
  window.__gfStart=function(){
    var root=document.getElementById('root');
    var seen=function(){return root&&root.childNodes.length>0};
    if(seen()){requestAnimationFrame(function(){requestAnimationFrame(function(){fire(false)})});return}
    var mo=new MutationObserver(function(){if(seen()){mo.disconnect();requestAnimationFrame(function(){requestAnimationFrame(function(){fire(false)})})}});
    mo.observe(root,{childList:true});
    setTimeout(function(){mo.disconnect();fire(!seen())},1500);
  };
})();`;

function doc(vendorCode: string, appCode: string) {
  const device = isStage ? `<script>window.__GF_INIT__=${JSON.stringify(env)}</script>\n<script>${esc(__APPFRAME_JS__)}</script>\n` : '';
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>html,body{height:100%;margin:0}body{overscroll-behavior:none}#root{display:flex;height:100%;flex-direction:column}</style>
</head><body><div id="root"></div>
<script>${PRELUDE}</script>
${device}<script>${esc(vendorCode)}</script>
<script>try{${esc(appCode)}}catch(e){parent.postMessage({gf:1,type:'error',message:String(e&&e.message||e)},'*')}</script>
<script>window.__gfStart()</script>
</body></html>`;
}

async function fetchText(url: string): Promise<string> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.text();
}

async function load(pub: Publish, t0: number) {
  if (loadedHash === pub.hash || loading === pub.hash) return;
  loading = pub.hash;
  try {
    if (!vendor || vendor.hash !== pub.vendorHash) {
      vendor = { hash: pub.vendorHash, code: await fetchText(`${base}/v/${pub.vendorHash}.js`) };
    }
    const app = await fetchText(`${base}/b/${pub.hash}.js`);
    mount(doc(vendor.code, app), pub, t0);
  } catch {
    loading = null;
    say('Could not load the latest build. Retrying…', 'error');
    setTimeout(() => ws?.readyState === WebSocket.OPEN && void resync(), 1500);
  }
}

function mount(html: string, pub: Publish, t0: number) {
  const myGen = ++gen;
  const frame = document.createElement('iframe');
  // scripts only: opaque origin, so no access to this origin's storage, the token, or cookies
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals');
  frame.setAttribute('title', 'App preview');
  frame.className = 'frame';
  frame.style.opacity = current ? '0' : '1';
  const old = current;
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    frame.style.transition = reduceMotion ? 'none' : 'opacity 120ms ease-out';
    frame.style.opacity = '1';
    setTimeout(() => {
      old?.remove();
      const prev = listeners.get(old as HTMLIFrameElement);
      if (prev) removeEventListener('message', prev);
    }, reduceMotion ? 0 : 140);
    current = frame;
    loadedHash = pub.hash;
    loading = null;
    say(null);
    toWorkbench({ gfw: 1, type: 'rendered' });
    ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: 'rendered', rev: pub.rev, ms: Math.round(performance.now() - t0) }));
  };
  const onMsg = (ev: MessageEvent) => {
    if (ev.source !== frame.contentWindow) return; // only OUR child frame may speak
    const d = ev.data as { gf?: number; type?: string; message?: string; events?: unknown; dropped?: unknown } | null;
    if (!d || d.gf !== 1) return;
    if (isStage && d.type === 'hello') frame.contentWindow?.postMessage({ gf: 1, type: 'env', env }, '*');
    if (isStage && d.type === 'events') {
      const events = sanitizeEvents(d.events);
      const dropped = typeof d.dropped === 'number' && Number.isFinite(d.dropped) ? Math.max(0, Math.min(1e9, Math.round(d.dropped))) : 0;
      if (events.length || dropped) toWorkbench({ gfw: 1, type: 'events', events, dropped, gen: myGen });
    }
    if (d.type === 'rendered') show();
    if (d.type === 'error') {
      say(`Runtime error: ${String(d.message ?? 'unknown').slice(0, 300)}`, 'error');
      if (!current) show(); // nothing to fall back to: show what we have
    }
  };
  addEventListener('message', onMsg);
  listeners.set(frame, onMsg);
  frame.addEventListener('load', () => void 0);
  frame.srcdoc = html;
  stage.appendChild(frame);
}

function revokedScreen() {
  ws?.close();
  stage.replaceChildren();
  current = null;
  say(null);
  const p = document.createElement('p');
  p.className = 'gone';
  p.textContent = 'This link is no longer available.';
  stage.appendChild(p);
}

async function resync() {
  // after a reconnect, the server sends fresh state in `ready`, so there is nothing to poll
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}${base}/ws`);
  ws = sock;
  sock.onopen = () => {
    attempt = 0;
    if (notice.dataset.tone === 'info') say(null);
  };
  sock.onmessage = (ev) => {
    let f: { t: string; state?: State; publish?: Publish; status?: string };
    try {
      f = JSON.parse(ev.data as string);
    } catch {
      return;
    }
    const t0 = performance.now();
    if (f.t === 'ready' && f.state?.publish) void load(f.state.publish, t0);
    else if (f.t === 'ready') say('Waiting for the first successful build…');
    else if (f.t === 'publish' && f.publish) void load(f.publish, t0);
    else if (f.t === 'revoked') revokedScreen();
  };
  sock.onclose = (ev) => {
    if (ev.code === 4410 || ev.code === 4404) return revokedScreen();
    const wait = Math.min(250 * 2 ** attempt++, 8000);
    say('Reconnecting…');
    setTimeout(connect, wait);
  };
}

/* ---- workbench handshake (stage only). Accept nothing unless the sender is our parent window AND its origin
   is on the allow-list the server wrote into the page. Until then no log leaves this frame. ---- */
if (isStage) {
  addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== parent || !parents.includes(ev.origin) || !isGfw(ev.data)) return;
    const d = ev.data as { type: string; env?: unknown };
    if (d.type === 'hello') {
      workbench = ev.origin;
      toWorkbench({ gfw: 1, type: 'ready' });
    } else if (d.type === 'env' && workbench === ev.origin) {
      const next = sanitizeEnv(d.env);
      if (!next) return;
      env = next;
      for (const f of document.querySelectorAll('iframe')) f.contentWindow?.postMessage({ gf: 1, type: 'env', env }, '*');
    }
  });
  // Announce ourselves with no payload so a workbench that loaded first can start the handshake.
  try { parent.postMessage({ gfw: 1, type: 'ready' } satisfies ToWorkbench, '*'); } catch { /* ignore */ }
}

if (kind !== 'stage') {
  const bar = document.getElementById('bar');
  const toggle = bar?.querySelector('button');
  if (bar && toggle) toggle.addEventListener('click', () => {
    const collapsed = bar.classList.toggle('closed');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'Expand footer' : 'Collapse footer');
    toggle.textContent = collapsed ? '+' : '×';
  });
}
connect();
