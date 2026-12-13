'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { DEVICES, deviceById, fitScale, resolveEnvironment, type Level } from '@gayflo/devices';
import { api, type ProjectState } from '@/lib/api';
import { PREVIEW_ORIGIN } from '@/lib/env';
import { ZOOMS, type Sim } from '@/lib/sim';
import { Button, ProofMark } from './ui';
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
  function reload() {
    setFailed(false);
    setToken(null);
    setNonce((n) => n + 1);
  }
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
    <section aria-label="App preview" className="preview-pane flex h-full min-h-0 w-full min-w-0 flex-col bg-paper-2">
      <div className="preview-tools grid items-center gap-2 border-b px-3 py-2">
        <PreviewPicker id="device" label="Preview device" items={deviceOptions} value={sim.deviceId} onChange={(deviceId) => onSim({ deviceId })} />
        <Button size="lg" onClick={() => onSim({ orientation: sim.orientation === 'portrait' ? 'landscape' : 'portrait' })}
          aria-label={`Rotate to ${sim.orientation === 'portrait' ? 'landscape' : 'portrait'}`}>
          {sim.orientation === 'portrait' ? 'Landscape' : 'Portrait'}
        </Button>
        <PreviewPicker id="zoom" label="Preview size" items={zoomOptions} value={sim.zoom} onChange={(zoom) => onSim({ zoom })} />
        <div role="group" aria-label="Appearance" className="flex">
          {(['light', 'dark'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={sim.scheme === s} onClick={() => onSim({ scheme: s })}
              className={`h-12 flex-1 cursor-pointer border border-ink px-2 text-ui font-semibold first:rounded-l-input last:rounded-r-input last:border-l-0 ${sim.scheme === s ? 'bg-ink text-paper' : 'bg-transparent text-ink'}`}>
              {s === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </div>

      <div ref={area} className="relative flex min-h-0 flex-1 overflow-auto p-2">
        {sameOrigin ? (
          <p role="alert" className="p-4 text-ui text-signal">Preview is disabled: its host name matches this app&apos;s host name, so they would share cookies. Set NEXT_PUBLIC_PREVIEW_ORIGIN to a different host name (for example 127.0.0.1 instead of localhost).</p>
        ) : failed ? (
          <p role="alert" className="p-4 text-ui text-signal">Could not open the preview. Check your connection and choose Reload preview.</p>
        ) : (
          <div className="m-auto shrink-0 leading-[0]">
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

      <div className="relative max-h-[40dvh] overflow-auto border-t px-3 py-1 text-meta text-ink-3">
        <Button variant="quiet" className="absolute right-3 top-1 px-1!" onClick={reload}>
          Reload preview
        </Button>
        <details>
          <summary className="mr-[7rem] cursor-pointer py-1 text-ink-2">
            <span data-testid="device-readout">{r.width} × {r.height} {unit} · @{device.scale}x</span>
            <span className="block text-ink-3">About these numbers</span>
          </summary>
          <p className="mt-1 font-medium">Web preview · {sim.orientation} · weakest source: {r.weakest}</p>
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

type PreviewOption = { value: string; label: string; detail: string; group?: string };

const deviceOptions = DEVICES.map((device) => ({
  value: device.id,
  label: device.name,
  detail: `${device.logical[0]} × ${device.logical[1]} ${device.platform === 'ios' ? 'pt' : 'dp'}`,
  group: device.platform === 'ios' ? 'iPhone' : 'Android',
}));

const zoomOptions = ZOOMS.map((zoom) => ({
  value: zoom,
  label: zoom === 'fit' ? 'Fit' : zoom === 'width' ? 'Fit width' : zoom + '%',
  detail: zoom === 'fit' ? 'Show the full device' : zoom === 'width' ? 'Fill preview width' : 'Fixed scale',
}));

function PreviewPicker<T extends PreviewOption>({ id, label, items, value, onChange }: {
  id: string; label: string; items: readonly T[]; value: string; onChange(value: T['value']): void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const options = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, items.findIndex((item) => item.value === value));
  const selected = items[selectedIndex]!;
  const groups = Array.from(new Set(items.map((item) => item.group)));

  useEffect(() => {
    if (!open) return;
    const list = menu.current!;
    const button = trigger.current!;
    const fit = () => {
      list.style.maxHeight = `min(22rem, ${Math.max(64, window.innerHeight - list.getBoundingClientRect().top - 12)}px)`;
    };
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !button.parentElement?.contains(event.target)) setOpen(false);
    };
    fit();
    options.current[selectedIndex]?.focus({ preventScroll: true });
    options.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
    window.addEventListener('resize', fit);
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      window.removeEventListener('resize', fit);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [open, selectedIndex]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function navigate(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === 'ArrowDown') next = Math.min(items.length - 1, index + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Escape' || (event.key === 'Tab' && event.shiftKey)) {
      event.preventDefault();
      close();
      return;
    } else return;
    event.preventDefault();
    options.current[next]?.focus();
  }

  return (
    <div className="relative min-w-0" onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    }}>
      <button
        ref={trigger}
        id={id + '-select'}
        type="button"
        aria-label={label + ', ' + selected.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id + '-options' : undefined}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="flex h-12 w-full items-center justify-between gap-2 rounded-input border border-ink/40 bg-paper px-3 text-left text-ui font-semibold text-ink transition-colors hover:border-ink aria-expanded:border-signal"
      >
        <span className="truncate">{selected.label}</span>
        <svg className={'shrink-0 text-ink-3 transition-transform ' + (open ? 'rotate-180' : '')} width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="m3 5 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div
          ref={menu}
          id={id + '-options'}
          role="listbox"
          aria-label={label}
          className="absolute left-0 top-full z-30 mt-2 max-h-[22rem] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-input border border-ink/40 bg-paper p-2 text-ink"
        >
          {groups.map((group) => (
            <div key={group ?? id} role={group ? 'group' : 'presentation'} aria-label={group}>
              {group && <p aria-hidden="true" className="px-3 pb-1 pt-2 text-meta font-semibold uppercase tracking-wider text-ink-3">{group}</p>}
              {items.map((item, index) => item.group === group && (
                <button
                  key={item.value}
                  ref={(node) => { options.current[index] = node; }}
                  type="button"
                  role="option"
                  aria-selected={item === selected}
                  tabIndex={-1}
                  onKeyDown={(event) => navigate(event, index)}
                  onClick={() => { onChange(item.value); close(); }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-input px-3 py-2 text-left hover:bg-paper-2 focus-visible:outline-offset-[-2px] aria-selected:bg-paper-2"
                >
                  <span>
                    <span className="block text-ui font-medium">{item.label}</span>
                    <span className="block text-meta text-ink-3">{item.detail}</span>
                  </span>
                  {item === selected && <ProofMark className="shrink-0 text-signal" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
