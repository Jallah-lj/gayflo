/**
 * Device catalogue. Every fact carries a provenance level and the date it was checked, because a frame that
 * looks precise but is wrong is worse than one that says it is approximate.
 *
 *   vendor     read on the manufacturer's own spec page (url must be on a vendor domain)
 *   derived    computed from vendor facts (pixels / scale)
 *   secondary  reported by independent developer references, not by the vendor
 *   estimate   our best guess; shown as such in the UI. Replace with a measurement from a real phone.
 */
export type Level = 'vendor' | 'derived' | 'secondary' | 'estimate';
export const LEVEL_ORDER: readonly Level[] = ['vendor', 'derived', 'secondary', 'estimate'];

export interface Source { level: Level; checkedOn: string; url?: string; note?: string }
export interface InsetSet { top: number; right: number; bottom: number; left: number }
export type CutoutKind = 'dynamic-island' | 'notch' | 'punch-hole';

export interface Device {
  id: string;
  name: string;
  platform: 'ios' | 'android';
  /** Native panel resolution in physical pixels, portrait (width, height). */
  px: readonly [number, number];
  /** null where no vendor figure was found */
  ppi: number | null;
  /** Pixels per logical unit (iOS points / Android dp). This is `devicePixelRatio` for the app. */
  scale: number;
  /** What an app lays out in, portrait (width, height). */
  logical: readonly [number, number];
  cutout: { kind: CutoutKind; width: number; height: number; top: number };
  cornerRadius: number;
  insets: { portrait: InsetSet; landscape: InsetSet };
  sources: { resolution: Source; scale: Source; insets: Source; frame: Source };
}

const D = '2026-12-07';
const APPLE = (path: string) => `https://www.apple.com/${path}/specs/`;
const V = (url: string): Source => ({ level: 'vendor', checkedOn: D, url });
const DERIVED: Source = { level: 'derived', checkedOn: D, note: 'pixels divided by the scale factor' };
const FRAME: Source = { level: 'estimate', checkedOn: D, note: 'bezel, cutout and corner geometry are drawn approximately' };

const IOS_SCALE: Source = { level: 'derived', checkedOn: D, note: 'all current iPhones render at @3x; logical size is vendor pixels / 3' };
const ISLAND_INSETS: Source = {
  level: 'secondary', checkedOn: D,
  url: 'https://useyourloaf.com/blog/iphone-17-screen-sizes/',
  note: 'measured in Xcode by a third party for the iPhone 17 family; not confirmed by Apple',
};
const IOS_EST_INSETS: Source = { level: 'estimate', checkedOn: D, note: 'no source found for this model; values copied from the closest model with the same cutout' };

const islandPortrait: InsetSet = { top: 62, right: 0, bottom: 34, left: 0 };
const islandLandscape: InsetSet = { top: 20, right: 62, bottom: 20, left: 62 };
const island = { kind: 'dynamic-island', width: 126, height: 37, top: 11 } as const;

const ANDROID_SCALE: Source = { level: 'estimate', checkedOn: D, note: 'Android density is user-adjustable; value from reviewer and DevTools device lists' };
const ANDROID_INSETS: Source = { level: 'estimate', checkedOn: D, note: 'Android does not publish insets; 24 dp gesture bar, status bar sized to the camera hole, cutout on the left in landscape' };
const androidInsets = (top: number) => ({
  portrait: { top, right: 0, bottom: 24, left: 0 },
  landscape: { top: 24, right: 0, bottom: 24, left: top },
});
const hole = { kind: 'punch-hole', width: 12, height: 12, top: 14 } as const;

export const DEVICES: readonly Device[] = [
  {
    id: 'iphone-17e', name: 'iPhone 17e', platform: 'ios', px: [1170, 2532], ppi: 460, scale: 3, logical: [390, 844],
    cutout: { kind: 'notch', width: 162, height: 32, top: 0 }, cornerRadius: 47,
    insets: { portrait: { top: 47, right: 0, bottom: 34, left: 0 }, landscape: { top: 0, right: 47, bottom: 21, left: 47 } },
    sources: { resolution: V(APPLE('iphone-17e')), scale: IOS_SCALE, insets: IOS_EST_INSETS, frame: FRAME },
  },
  {
    id: 'iphone-17', name: 'iPhone 17', platform: 'ios', px: [1206, 2622], ppi: 460, scale: 3, logical: [402, 874],
    cutout: island, cornerRadius: 55,
    insets: { portrait: islandPortrait, landscape: islandLandscape },
    sources: { resolution: V(APPLE('iphone-17')), scale: IOS_SCALE, insets: ISLAND_INSETS, frame: FRAME },
  },
  {
    id: 'iphone-air', name: 'iPhone Air', platform: 'ios', px: [1260, 2736], ppi: 460, scale: 3, logical: [420, 912],
    cutout: island, cornerRadius: 55,
    insets: { portrait: islandPortrait, landscape: islandLandscape },
    sources: { resolution: V(APPLE('iphone-air')), scale: IOS_SCALE, insets: { ...ISLAND_INSETS, level: 'estimate', note: 'the Air is not in the cited measurement; values copied from the other Dynamic Island iPhones' }, frame: FRAME },
  },
  {
    id: 'iphone-18-pro', name: 'iPhone 18 Pro', platform: 'ios', px: [1206, 2622], ppi: 460, scale: 3, logical: [402, 874],
    cutout: { kind: 'dynamic-island', width: 118, height: 35, top: 11 }, cornerRadius: 55,
    insets: { portrait: islandPortrait, landscape: islandLandscape },
    sources: { resolution: V(APPLE('iphone-18-pro')), scale: IOS_SCALE, insets: { ...IOS_EST_INSETS, note: 'the 18 Pro island is reported smaller; insets copied from the iPhone 17 and not verified' }, frame: FRAME },
  },
  {
    id: 'iphone-18-pro-max', name: 'iPhone 18 Pro Max', platform: 'ios', px: [1320, 2868], ppi: 460, scale: 3, logical: [440, 956],
    cutout: { kind: 'dynamic-island', width: 118, height: 35, top: 11 }, cornerRadius: 55,
    insets: { portrait: islandPortrait, landscape: islandLandscape },
    sources: { resolution: V(APPLE('iphone-18-pro')), scale: IOS_SCALE, insets: { ...IOS_EST_INSETS, note: 'insets copied from the iPhone 17 and not verified' }, frame: FRAME },
  },
  {
    id: 'pixel-11', name: 'Pixel 11', platform: 'android', px: [1080, 2424], ppi: 422, scale: 2.625, logical: [412, 924],
    cutout: hole, cornerRadius: 40, insets: androidInsets(40),
    sources: { resolution: V('https://store.google.com/product/pixel_11_specs'), scale: ANDROID_SCALE, insets: ANDROID_INSETS, frame: FRAME },
  },
  {
    id: 'pixel-11-pro', name: 'Pixel 11 Pro', platform: 'android', px: [1280, 2856], ppi: 495, scale: 3.125, logical: [410, 914],
    cutout: hole, cornerRadius: 40, insets: androidInsets(40),
    sources: { resolution: V('https://store.google.com/us/product/pixel_11_pro_specs'), scale: ANDROID_SCALE, insets: ANDROID_INSETS, frame: FRAME },
  },
  {
    id: 'pixel-11-pro-xl', name: 'Pixel 11 Pro XL', platform: 'android', px: [1344, 2992], ppi: 486, scale: 3, logical: [448, 997],
    cutout: hole, cornerRadius: 40, insets: androidInsets(40),
    sources: { resolution: V('https://store.google.com/us/product/pixel_11_pro_specs'), scale: ANDROID_SCALE, insets: ANDROID_INSETS, frame: FRAME },
  },
  {
    id: 'galaxy-s26', name: 'Galaxy S26', platform: 'android', px: [1080, 2340], ppi: null, scale: 3, logical: [360, 780],
    cutout: hole, cornerRadius: 36, insets: androidInsets(36),
    sources: { resolution: V('https://www.samsung.com/latin_en/smartphones/galaxy-s26/specs/'), scale: DERIVED, insets: ANDROID_INSETS, frame: FRAME },
  },
  {
    id: 'galaxy-s26-ultra', name: 'Galaxy S26 Ultra', platform: 'android', px: [1440, 3120], ppi: null, scale: 3.5, logical: [412, 891],
    cutout: hole, cornerRadius: 28, insets: androidInsets(36),
    sources: {
      resolution: { level: 'secondary', checkedOn: D, note: 'reported by GSMArena and PhoneArena; the Samsung page could not be fetched' },
      scale: { level: 'estimate', checkedOn: D, note: 'Samsung ships with FHD+ rendering selected by default (scale 2.625); native QHD shown. The logical size is the same.' },
      insets: ANDROID_INSETS, frame: FRAME,
    },
  },
];

export const DEFAULT_DEVICE_ID = 'iphone-17';
export const deviceById = (id: string): Device | undefined => DEVICES.find((d) => d.id === id);
