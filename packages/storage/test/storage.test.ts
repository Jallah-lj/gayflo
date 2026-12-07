import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsObjectStore, bundleKey } from '../src/index.ts';

const H = 'a'.repeat(64);
describe('FsObjectStore', () => {
  const s = new FsObjectStore(mkdtempSync(join(tmpdir(), 'gf-')));
  it('round-trips and reports missing keys', async () => {
    expect(await s.get(bundleKey(H))).toBeNull();
    await s.put(bundleKey(H), 'hello');
    expect((await s.get(bundleKey(H)))?.toString()).toBe('hello');
    expect(await s.has(bundleKey(H))).toBe(true);
    expect(await s.has(bundleKey('b'.repeat(64)))).toBe(false);
  });
  it('refuses anything that is not a hash key', async () => {
    for (const k of ['../x', 'bundles/../../etc/passwd', 'bundles/x.js', '/abs', `bundles/${H}.js/../../x`, `other/${H}.js`, 'bundles/' + 'A'.repeat(64) + '.js']) {
      await expect(s.get(k)).rejects.toThrow();
      await expect(s.put(k, 'x')).rejects.toThrow();
    }
  });
});
