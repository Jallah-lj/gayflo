import { describe, expect, it } from 'vitest';
import { DEVICES, deviceById, resolveEnvironment, fitScale, sanitizeEnv, sanitizeEvents, weakestLevel, CAPTURE, type Source } from '../src/index.ts';

const VENDOR_HOSTS = ['apple.com', 'store.google.com', 'samsung.com'];
const hostOk = (u: string) => { const h = new URL(u).hostname; return VENDOR_HOSTS.some((v) => h === v || h.endsWith(`.${v}`)); };

describe('catalogue provenance', () => {
  const all = DEVICES.flatMap((d) => Object.entries(d.sources).map(([k, s]) => ({ d, k, s: s as Source })));

  it('every fact has a check date', () => {
    for (const { d, k, s } of all) expect(s.checkedOn, `${d.id}.${k}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('vendor facts cite a vendor domain', () => {
    for (const { d, k, s } of all.filter((x) => x.s.level === 'vendor')) {
      expect(s.url, `${d.id}.${k}`).toBeTruthy();
      expect(hostOk(s.url!), `${d.id}.${k} -> ${s.url}`).toBe(true);
    }
  });
  it('secondary facts cite a URL or say who reported them; estimates explain themselves', () => {
    for (const { d, k, s } of all.filter((x) => x.s.level === 'secondary' || x.s.level === 'estimate')) {
      expect(Boolean(s.url) || Boolean(s.note), `${d.id}.${k}`).toBe(true);
    }
  });
  it('estimates are never labelled vendor: insets and frame geometry are not vendor facts', () => {
    for (const d of DEVICES) {
      expect(d.sources.frame.level).toBe('estimate');
      expect(d.sources.insets.level).not.toBe('vendor');
    }
  });
});

describe('catalogue geometry', () => {
  it('ids are unique and portrait is taller than wide', () => {
    expect(new Set(DEVICES.map((d) => d.id)).size).toBe(DEVICES.length);
    for (const d of DEVICES) { expect(d.px[1]).toBeGreaterThan(d.px[0]); expect(d.logical[1]).toBeGreaterThan(d.logical[0]); }
  });
  it('logical size is vendor pixels / scale, within rounding', () => {
    for (const d of DEVICES) {
      expect(Math.abs(d.px[0] / d.scale - d.logical[0]), d.id).toBeLessThan(1);
      expect(Math.abs(d.px[1] / d.scale - d.logical[1]), d.id).toBeLessThan(1);
    }
  });
  it('insets fit inside the screen', () => {
    for (const d of DEVICES) for (const o of ['portrait', 'landscape'] as const) {
      const i = d.insets[o]; const [w, h] = o === 'portrait' ? d.logical : [d.logical[1], d.logical[0]];
      expect(i.left + i.right).toBeLessThan(w / 2); expect(i.top + i.bottom).toBeLessThan(h / 2);
    }
  });
  it('covers both platforms with at least three phones each', () => {
    expect(DEVICES.filter((d) => d.platform === 'ios').length).toBeGreaterThanOrEqual(3);
    expect(DEVICES.filter((d) => d.platform === 'android').length).toBeGreaterThanOrEqual(3);
  });
  // Snapshot of the sizes a frame must have; a change here is a deliberate catalogue edit.
  it('frame sizes match the catalogue (snapshot)', () => {
    expect(DEVICES.map((d) => `${d.id} ${d.logical[0]}x${d.logical[1]}@${d.scale}`)).toMatchInlineSnapshot(`
      [
        "iphone-17e 390x844@3",
        "iphone-17 402x874@3",
        "iphone-air 420x912@3",
        "iphone-18-pro 402x874@3",
        "iphone-18-pro-max 440x956@3",
        "pixel-11 412x924@2.625",
        "pixel-11-pro 410x914@3.125",
        "pixel-11-pro-xl 448x997@3",
        "galaxy-s26 360x780@3",
        "galaxy-s26-ultra 412x891@3.5",
      ]
    `);
  });
});

describe('resolveEnvironment', () => {
  const d = deviceById('iphone-17')!;
  it('portrait uses the logical size and portrait insets', () => {
    const r = resolveEnvironment(d, 'portrait', 'light');
    expect([r.width, r.height]).toEqual([402, 874]);
    expect(r.env).toEqual({ colorScheme: 'light', scale: 3, insets: { top: 62, right: 0, bottom: 34, left: 0 } });
  });
  it('landscape swaps the size and uses landscape insets', () => {
    const r = resolveEnvironment(d, 'landscape', 'dark');
    expect([r.width, r.height]).toEqual([874, 402]);
    expect(r.env.insets).toEqual({ top: 20, right: 62, bottom: 20, left: 62 });
    expect(r.env.colorScheme).toBe('dark');
  });
  it('does not alias catalogue insets (callers may mutate)', () => {
    const r = resolveEnvironment(d, 'portrait', 'light'); r.env.insets.top = 999;
    expect(d.insets.portrait.top).toBe(62);
  });
  it('reports the weakest level among the facts it depends on', () => {
    expect(weakestLevel(['vendor', 'derived'])).toBe('derived');
    expect(weakestLevel(['vendor', 'estimate', 'secondary'])).toBe('estimate');
    expect(resolveEnvironment(d, 'portrait', 'light').weakest).toBe('estimate'); // frame geometry is always an estimate
  });
  it('fitScale shrinks to fit and never enlarges', () => {
    expect(fitScale(402, 874, 800, 1748)).toBe(1);
    expect(fitScale(402, 874, 800, 437)).toBeCloseTo(0.5, 2);
    expect(fitScale(402, 874, 0, 0)).toBe(0.1);
    // a larger ceiling lets a big stage show the phone bigger, and a small stage still shrinks it
    expect(fitScale(402, 874, 2000, 2000, 0, 1.5)).toBe(1.5);
    expect(fitScale(402, 874, 800, 437, 0, 1.5)).toBeCloseTo(0.5, 2);
  });
});

describe('sanitizeEnv (untrusted input from postMessage)', () => {
  const good = { colorScheme: 'dark', scale: 3, insets: { top: 62, right: 0, bottom: 34, left: 0 } };
  it('accepts a valid environment and rebuilds it field by field', () => {
    const out = sanitizeEnv({ ...good, extra: '<script>', insets: { ...good.insets, __proto__: { x: 1 } } });
    expect(out).toEqual(good);
    expect(out).not.toHaveProperty('extra');
  });
  it.each([
    ['null', null], ['string', 'dark'], ['bad scheme', { ...good, colorScheme: 'sepia' }],
    ['NaN scale', { ...good, scale: NaN }], ['scale too big', { ...good, scale: 50 }], ['negative inset', { ...good, insets: { ...good.insets, top: -1 } }],
    ['huge inset', { ...good, insets: { ...good.insets, left: 1e9 } }], ['string inset', { ...good, insets: { ...good.insets, top: '10' } }],
    ['missing insets', { colorScheme: 'light', scale: 1 }],
  ])('rejects %s', (_n, v) => expect(sanitizeEnv(v)).toBeNull());
});

describe('sanitizeEvents (untrusted input from the app frame)', () => {
  it('drops unknown kinds and non-objects, and caps the batch', () => {
    const out = sanitizeEvents([null, 5, { k: 'weird' }, { k: 'console', level: 'warn', text: 'hi', ts: 1 }]);
    expect(out).toEqual([{ k: 'console', ts: 1, level: 'warn', text: 'hi' }]);
    expect(sanitizeEvents(Array.from({ length: 500 }, () => ({ k: 'console', text: 'x' }))).length).toBe(CAPTURE.batchMax);
    expect(sanitizeEvents('nope')).toEqual([]);
  });
  it('truncates long strings and coerces bad levels', () => {
    const [e] = sanitizeEvents([{ k: 'console', level: 'exploit', text: 'a'.repeat(10_000) }]) as unknown as [{ level: string; text: string }];
    expect(e.level).toBe('log');
    expect(e.text.length).toBeLessThan(CAPTURE.textMax + 40);
    expect(e.text).toContain('[+');
  });
  it('redacts credential headers by name, case-insensitively, and never leaks their values', () => {
    const [n] = sanitizeEvents([{ k: 'net', id: 1, method: 'post', url: 'https://x.test/a', status: 200, reqHeaders: [['Authorization', 'Bearer SECRET'], ['COOKIE', 'sid=SECRET'], ['Content-Type', 'application/json']], resHeaders: [['Set-Cookie', 'sid=SECRET'], ['x-api-key', 'SECRET']] }]) as unknown as [import('../src/index.ts').NetEvent];
    expect(JSON.stringify(n)).not.toContain('SECRET');
    expect(n.method).toBe('POST');
    expect(n.reqHeaders).toContainEqual(['content-type', 'application/json']);
    expect(n.reqHeaders).toContainEqual(['authorization', '[redacted]']);
  });
  it('range-checks numbers and requires a numeric id on network events', () => {
    expect(sanitizeEvents([{ k: 'net', id: 'x', url: 'u' }])).toEqual([]);
    const [n] = sanitizeEvents([{ k: 'net', id: 2, url: 'u', status: 99999, durationMs: -5, resSize: NaN }]) as unknown as [import('../src/index.ts').NetEvent];
    expect([n.status, n.durationMs, n.resSize]).toEqual([null, null, null]);
  });
  it('caps header count', () => {
    const [n] = sanitizeEvents([{ k: 'net', id: 3, url: 'u', reqHeaders: Array.from({ length: 200 }, (_, i) => [`h${i}`, 'v']) }]) as unknown as [import('../src/index.ts').NetEvent];
    expect(n.reqHeaders.length).toBe(CAPTURE.headersMax);
  });
});
