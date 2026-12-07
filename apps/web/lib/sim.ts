'use client';
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_DEVICE_ID, deviceById, type ColorScheme, type Orientation } from '@gayflo/devices';

export interface Sim { deviceId: string; orientation: Orientation; scheme: ColorScheme }
const KEY = 'gf.sim';
const DEFAULT: Sim = { deviceId: DEFAULT_DEVICE_ID, orientation: 'portrait', scheme: 'light' };

/** Parse whatever is in localStorage; anything unexpected falls back to the default (it is user-editable storage). */
export function parseSim(raw: string | null): Sim {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Sim> | null;
    if (!o || typeof o !== 'object') return DEFAULT;
    return {
      deviceId: typeof o.deviceId === 'string' && deviceById(o.deviceId) ? o.deviceId : DEFAULT.deviceId,
      orientation: o.orientation === 'landscape' ? 'landscape' : 'portrait',
      scheme: o.scheme === 'dark' ? 'dark' : 'light',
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
