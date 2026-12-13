'use client';
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_DEVICE_ID, deviceById, type ColorScheme, type Orientation } from '@gayflo/devices';

/** `fit` shows the whole phone as large as the pane allows (up to 150%). `width` fills the pane's width (up to 150%) and the pane scrolls down. The others are fixed sizes. */
export const ZOOMS = ['fit', 'width', '100', '125', '150'] as const;
export type Zoom = (typeof ZOOMS)[number];
export interface Sim { deviceId: string; orientation: Orientation; scheme: ColorScheme; zoom: Zoom }
const KEY = 'gf.sim';
const DEFAULT: Sim = { deviceId: DEFAULT_DEVICE_ID, orientation: 'portrait', scheme: 'light', zoom: 'fit' };

/** Parse whatever is in localStorage; anything unexpected falls back to the default (it is user-editable storage). */
export function parseSim(raw: string | null): Sim {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Sim> | null;
    if (!o || typeof o !== 'object') return DEFAULT;
    return {
      deviceId: typeof o.deviceId === 'string' && deviceById(o.deviceId) ? o.deviceId : DEFAULT.deviceId,
      orientation: o.orientation === 'landscape' ? 'landscape' : 'portrait',
      scheme: o.scheme === 'dark' ? 'dark' : 'light',
      zoom: ZOOMS.includes(o.zoom as Zoom) ? (o.zoom as Zoom) : 'fit',
    };
  } catch { return DEFAULT; }
}

/** Device selection, remembered per browser. The first render uses the default so server and client markup match. */
export function useSim() {
  const [sim, setSimState] = useState<Sim>(DEFAULT);
  useEffect(() => { setSimState(parseSim(localStorage.getItem(KEY))); }, []);
  const setSim = useCallback((patch: Partial<Sim>) => {
    setSimState((s) => {
      const n = { ...s, ...patch };
      try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* private mode: keep it in memory */ }
      return n;
    });
  }, []);
  return [sim, setSim] as const;
}
