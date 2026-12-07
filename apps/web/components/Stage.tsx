'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEVICES, deviceById, fitScale, resolveEnvironment, type Level } from '@gayflo/devices';
import { api, type ProjectState } from '@/lib/api';
import { PREVIEW_ORIGIN } from '@/lib/env';
import { ZOOMS, type Sim } from '@/lib/sim';
import { Button } from './ui';
import { DeviceFrame, FRAME_PAD } from './DeviceFrame';

const LEVEL_TEXT: Record<Level, string> = {
  vendor: 'from the maker’s spec page',
  derived: 'worked out from the maker’s pixel count',
  secondary: 'reported by an independent developer reference',
  estimate: 'our estimate, not confirmed',
};

/**
 * The embedded preview. The frame points at the PREVIEW origin, which must differ from this app's origin:
 * if the host name ever matched, the browser would send the session cookie to the preview server, so we refuse to render (threat T-03).
 */
export function Stage({ projectId, state, sim, onSim, attach, onFrameLoad }: {
  projectId: string; state: ProjectState | null; sim: Sim; onSim(p: Partial<Sim>): void;
  attach(el: HTMLIFrameElement | null): void; onFrameLoad(): void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState(false);
  const area = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // Cookies are scoped to a HOST, not a port: localhost:3000 and localhost:4100 would share the session cookie.
  // So the guard compares hostnames, which also covers the identical-origin case.
  // The browser's host name does not exist on the server, so the check runs after mount: the first client render matches
  // the server HTML (no hydration mismatch), and nothing is requested or framed until the check says it is safe.
  const [hostCheck, setHostCheck] = useState<'pending' | 'same' | 'ok'>('pending');
  useEffect(() => {
    setHostCheck(new URL(PREVIEW_ORIGIN).hostname === window.location.hostname ? 'same' : 'ok');
  }, []);
  const sameOrigin = hostCheck === 'same';

  useEffect(() => {
    if (hostCheck !== 'ok') return;
    let live = true;
    api.stage(projectId).then((r) => live && setToken(r.token)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [projectId, hostCheck, nonce]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const device = deviceById(sim.deviceId) ?? DEVICES[0]!;
  const r = useMemo(() => resolveEnvironment(device, sim.orientation, sim.scheme), [device, sim.orientation, sim.scheme]);
  // Fit: as large as the pane allows, up to 150%. A fixed zoom keeps its size and the pane scrolls.
  const k = sim.zoom === 'fit' ? fitScale(r.width + FRAME_PAD, r.height + FRAME_PAD, box.w, box.h, 16, 1.5)
    : sim.zoom === 'width' ? fitScale(r.width + FRAME_PAD, 1, box.w, 1e9, 24, 1.5)
    : Number(sim.zoom) / 100;
  const unit = device.platform === 'ios' ? 'pt' : 'dp';
  const noBuildYet = !state?.publish;
  const src = device.sources;

  return (
    <section aria-label="App preview" className="flex h-full min-h-0 flex-col bg-paper-2">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <label className="sr-only" htmlFor="device-select">Device</label>
        <select id="device-select" value={sim.deviceId} onChange={(e) => onSim({ deviceId: e.target.value })}
          className="h-8 min-w-0 flex-1 rounded-input border border-ink bg-paper px-2 text-ui text-ink">
          <optgroup label="iPhone">
            {DEVICES.filter((d) => d.platform === 'ios').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </optgroup>
          <optgroup label="Android">
            {DEVICES.filter((d) => d.platform === 'android').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </optgroup>
        </select>
        <Button onClick={() => onSim({ orientation: sim.orientation === 'portrait' ? 'landscape' : 'portrait' })}
          aria-label={`Rotate to ${sim.orientation === 'portrait' ? 'landscape' : 'portrait'}`}>
          {sim.orientation === 'portrait' ? 'Landscape' : 'Portrait'}
        </Button>
        <label className="sr-only" htmlFor="zoom-select">Size</label>
        <select id="zoom-select" value={sim.zoom} onChange={(e) => onSim({ zoom: e.target.value as Sim['zoom'] })}
          className="h-8 rounded-input border border-ink bg-paper px-2 text-ui text-ink">
          {ZOOMS.map((z) => <option key={z} value={z}>{z === 'fit' ? 'Fit' : z === 'width' ? 'Fit width' : `${z}%`}</option>)}
        </select>
        <div role="group" aria-label="Appearance" className="flex">
          {(['light', 'dark'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={sim.scheme === s} onClick={() => onSim({ scheme: s })}
              className={`h-8 cursor-pointer border border-ink px-3 text-ui font-semibold first:rounded-l-input last:rounded-r-input last:border-l-0 ${sim.scheme === s ? 'bg-ink text-paper' : 'bg-transparent text-ink'}`}>
              {s === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </div>

      <div ref={area} className="relative flex min-h-0 flex-1 overflow-auto p-2">
        {sameOrigin ? (
          <p role="alert" className="p-4 text-ui text-signal">Preview is disabled: its host name matches this app&apos;s host name, so they would share cookies. Set NEXT_PUBLIC_PREVIEW_ORIGIN to a different host name (for example 127.0.0.1 instead of localhost).</p>
        ) : failed ? (
          <p role="alert" className="p-4 text-ui text-signal">Could not open the preview.</p>
        ) : (
          <div className="m-auto">
          <DeviceFrame r={r} scale={k}>
            {token && (
              <iframe
                key={`${token}`}
                ref={attach}
                onLoad={onFrameLoad}
                title="App preview"
                src={`${PREVIEW_ORIGIN}/s/${token}`}
                // The frame keeps its own (preview) origin; the app inside it runs in a further sandbox with an opaque origin.
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals"
                referrerPolicy="no-referrer"
                style={{ width: r.width, height: r.height, border: 0, display: 'block' }}
              />
            )}
          </DeviceFrame>
          </div>
        )}
        {noBuildYet && token && (
          <p className="pointer-events-none absolute inset-x-0 top-0 bg-paper p-3 text-ui text-ink-2" role="status">
            {state?.status === 'error' || state?.status === 'timeout' ? 'Fix the build error to see your app here.' : 'Building the first version…'}
          </p>
        )}
      </div>

      <div className="border-t px-3 py-2 text-meta text-ink-3">
        <div className="flex items-center justify-between gap-2">
          <span data-testid="device-readout">{r.width} × {r.height} {unit} · @{device.scale}x · {sim.orientation}</span>
          <Button variant="quiet" className="h-6! px-1!" onClick={() => { setToken(null); setNonce((n) => n + 1); }}>
            Reload preview
          </Button>
        </div>
        <details className="mt-1">
          <summary className="cursor-pointer text-ink-2">About these numbers · weakest source: {r.weakest}</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {([['Screen size', src.resolution], ['Pixel ratio', src.scale], ['Safe-area insets', src.insets], ['Bezel and cutout drawing', src.frame]] as const).map(([name, s]) => (
              <li key={name}>
                <span className="font-medium text-ink-2">{name}:</span> {LEVEL_TEXT[s.level]}
                {s.url && <> (<a className="underline underline-offset-2" href={s.url} target="_blank" rel="noreferrer noopener">source</a>)</>}
                {s.note ? <> — {s.note}</> : null}. Checked {s.checkedOn}.
              </li>
            ))}
            <li>Web preview only: the app runs through react-native-web, so <code className="font-mono">Platform.OS</code> is <code className="font-mono">web</code> on every device.</li>
          </ul>
        </details>
      </div>
    </section>
  );
}
