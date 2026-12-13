import { LEVEL_ORDER, type Device, type Level } from './catalogue.ts';
import type { ColorScheme, PreviewEnv } from './env.ts';

export type Orientation = 'portrait' | 'landscape';

export interface Resolved {
  device: Device;
  orientation: Orientation;
  /** Size of the app frame in logical units: what the app actually lays out in. */
  width: number;
  height: number;
  env: PreviewEnv;
  /** The least certain level among the facts this view depends on. Shown in the UI. */
  weakest: Level;
}

export function weakestLevel(levels: readonly Level[]): Level {
  let worst = 0;
  for (const l of levels) worst = Math.max(worst, LEVEL_ORDER.indexOf(l));
  return LEVEL_ORDER[worst]!;
}

/** Pure: everything the frame, the injected environment and the UI badge derive from one selection. */
export function resolveEnvironment(device: Device, orientation: Orientation, colorScheme: ColorScheme): Resolved {
  const [w, h] = device.logical;
  const landscape = orientation === 'landscape';
  const s = device.sources;
  return {
    device, orientation,
    width: landscape ? h : w,
    height: landscape ? w : h,
    env: { colorScheme, scale: device.scale, insets: { ...device.insets[orientation] } },
    weakest: weakestLevel([s.resolution.level, s.scale.level, s.insets.level, s.frame.level]),
  };
}

/** How much to shrink the frame so it fits a stage; never enlarges beyond `max` (default 1). Pure so it can be tested. */
export function fitScale(frameW: number, frameH: number, stageW: number, stageH: number, pad = 0, max = 1): number {
  const k = Math.min((stageW - pad) / frameW, (stageH - pad) / frameH, max);
  return Math.max(0.1, Number.isFinite(k) ? k : 1);
}
