/**
 * Web implementation of `react-native-safe-area-context`, and the replacement for react-native's own
 * `SafeAreaView`. It is compiled into the vendor bundle (never into user bundles) and reads the simulated
 * device from the store the preview shell installs in the app frame (`globalThis.__GF_ENV__`).
 *
 * Why not rely on react-native-web's SafeAreaView? It uses CSS `env(safe-area-inset-*)`, which is always 0
 * inside an iframe on a desktop browser and cannot be overridden from outside.
 *
 * Without a store (a share link opened on a real phone) every inset is 0: the phone's browser already keeps
 * page content out of its own chrome.
 */
import * as React from 'react';
import { View } from 'react-native-web';

export interface EdgeInsets { top: number; right: number; bottom: number; left: number }
export interface Rect { x: number; y: number; width: number; height: number }
interface Store { get(): { insets: EdgeInsets }; subscribe(fn: () => void): () => void }

const ZERO: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const store = (): Store | undefined => (globalThis as unknown as { __GF_ENV__?: Store }).__GF_ENV__;
const subscribe = (fn: () => void) => store()?.subscribe(fn) ?? (() => {});
const snapshot = (): EdgeInsets => store()?.get().insets ?? ZERO;

export function useSafeAreaInsets(): EdgeInsets {
  return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useSafeAreaFrame(): Rect {
  const [size, setSize] = React.useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  React.useEffect(() => {
    const on = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return { x: 0, y: 0, ...size };
}

export const SafeAreaInsetsContext = React.createContext<EdgeInsets | null>(null);
export const SafeAreaFrameContext = React.createContext<Rect | null>(null);

/** Provided for source compatibility; the insets come from the simulated device, so this is a pass-through. */
export function SafeAreaProvider(props: { children?: React.ReactNode; style?: unknown }): React.ReactElement {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  return React.createElement(
    SafeAreaFrameContext.Provider, { value: frame },
    React.createElement(SafeAreaInsetsContext.Provider, { value: insets },
      React.createElement(View, { style: [{ flex: 1 }, props.style as object] }, props.children)),
  );
}

type Edge = 'top' | 'right' | 'bottom' | 'left';
export function SafeAreaView(props: { edges?: readonly Edge[]; style?: unknown; children?: React.ReactNode } & Record<string, unknown>): React.ReactElement {
  const { edges, style, children, ...rest } = props;
  const insets = useSafeAreaInsets();
  const use = new Set<Edge>(edges ?? ['top', 'right', 'bottom', 'left']);
  const pad = {
    paddingTop: use.has('top') ? insets.top : 0, paddingRight: use.has('right') ? insets.right : 0,
    paddingBottom: use.has('bottom') ? insets.bottom : 0, paddingLeft: use.has('left') ? insets.left : 0,
  };
  // Padding is applied after the caller's style, like the native component, so insets always win.
  return React.createElement(View, { ...rest, style: [style as object, pad] }, children);
}

export const initialWindowMetrics = null;
export const useSafeArea = useSafeAreaInsets;
