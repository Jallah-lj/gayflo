import { crc32, deflateSync } from 'node:zlib';

/**
 * The home-screen icon of a shared preview, drawn here so the repository holds no binary asset.
 * Flat, in the product palette only: ink ground, a paper phone, one red button.
 * Everything sits inside the central 76% so a round or squircle mask on a phone never cuts it.
 */
const INK: [number, number, number] = [0x17, 0x18, 0x1b];
const PAPER: [number, number, number] = [0xf3, 0xef, 0xe6];
const SIGNAL: [number, number, number] = [0xc8, 0x38, 0x1c];

interface Rect { x0: number; y0: number; x1: number; y1: number; r: number; color: [number, number, number] }
const LAYERS: Rect[] = [
  { x0: 0.31, y0: 0.17, x1: 0.69, y1: 0.83, r: 0.075, color: PAPER }, // the phone's body
  { x0: 0.335, y0: 0.205, x1: 0.665, y1: 0.795, r: 0.052, color: INK }, // its screen
  { x0: 0.37, y0: 0.29, x1: 0.56, y1: 0.325, r: 0.017, color: PAPER }, // a title line
  { x0: 0.37, y0: 0.35, x1: 0.5, y1: 0.375, r: 0.012, color: PAPER }, // a shorter line
  { x0: 0.37, y0: 0.655, x1: 0.63, y1: 0.745, r: 0.03, color: SIGNAL }, // the button
];

function inside(x: number, y: number, a: Rect): boolean {
  if (x < a.x0 || x > a.x1 || y < a.y0 || y > a.y1) return false;
  const cx = Math.min(Math.max(x, a.x0 + a.r), a.x1 - a.r);
  const cy = Math.min(Math.max(y, a.y0 + a.r), a.y1 - a.r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= a.r ** 2;
}

const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
};

const cache = new Map<number, Buffer>();
/** A square, opaque PNG. Anti-aliased by taking 3 x 3 samples per pixel. */
export function iconPng(size: number): Buffer {
  const hit = cache.get(size);
  if (hit) return hit;
  if (!Number.isInteger(size) || size < 16 || size > 1024) throw new RangeError('icon size');
  const S = 3;
  const row = 1 + size * 3;
  const raw = Buffer.alloc(row * size);
  for (let py = 0; py < size; py++) {
    raw[py * row] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const x = (px + (sx + 0.5) / S) / size;
        const y = (py + (sy + 0.5) / S) / size;
        let c = INK;
        for (const l of LAYERS) if (inside(x, y, l)) c = l.color;
        r += c[0]; g += c[1]; b += c[2];
      }
      const n = S * S;
      const o = py * row + 1 + px * 3;
      raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8 bits, RGB
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  cache.set(size, png);
  return png;
}

export const ICON_SIZES = [180, 192, 512] as const;

/** The web app manifest of a share link. Nothing in it is about the project: no name, no files. */
export function manifestFor(token: string): string {
  const base = `/s/${token}`;
  return JSON.stringify({
    id: base,
    name: 'Gayflo preview',
    short_name: 'Preview',
    description: 'A preview shared from Gayflo',
    start_url: base,
    scope: base,
    display: 'standalone',
    orientation: 'any',
    background_color: '#F3EFE6',
    theme_color: '#F3EFE6',
    icons: [
      { src: `${base}/icon/192.png`, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: `${base}/icon/512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  });
}
