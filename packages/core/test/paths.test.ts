import { describe, expect, it } from 'vitest';
import { randomInt } from 'node:crypto';
import { normalizePath } from '../src/index.ts';

describe('normalizePath (T-02)', () => {
  it.each(['App.tsx', 'src/screens/Run.tsx', 'a/b/c/d.ts', 'theme.json', 'README.md', 'v1.2/x.js', '@scope/a.ts'])(
    'accepts %s',
    (p) => expect(normalizePath(p)).toEqual({ ok: true, path: p }),
  );

  it.each([
    '', '/', '/etc/passwd', '../x.ts', 'a/../b.ts', './a.ts', 'a/./b.ts', 'a//b.ts', 'a/', 'a\\b.ts', '..\\x.ts',
    'a\0b.ts', 'a.ts\0', 'C:\\x.ts', 'C:/x.ts', 'a b.ts', 'a\nb.ts', '%2e%2e/x.ts', 'a/..%2fb.ts', '....//x.ts',
    'x.exe', 'x', 'x.TSX.exe', 'e\u0301.ts' /* decomposed é */, 'a\u202eb.ts' /* RTL override */, 'a.',
    'a/b/c/d/e/f/g/h/i.ts' /* too deep */, 'x'.repeat(300) + '.ts', '~/x.ts', 'a:b.ts', 'a*.ts', 'a?.ts',
  ])('rejects %j', (p) => expect(normalizePath(p).ok).toBe(false));

  it('rejects non-strings', () => {
    for (const v of [null, undefined, 1, {}, [], ['a.ts']]) expect(normalizePath(v).ok).toBe(false);
  });

  it('is case-preserving and never rewrites input', () => {
    const r = normalizePath('Src/App.TSX');
    expect(r).toEqual({ ok: true, path: 'Src/App.TSX' });
  });

  it('fuzz: 10,000 generated paths never yield an escaping path', () => {
    const alphabet = ['a', 'b', '.', '..', '/', '\\', '%2e', '\0', ' ', '~', ':', 'é', '\u202e', 'x.ts', '/', '.ts'];
    let accepted = 0;
    for (let i = 0; i < 10_000; i++) {
      const n = randomInt(1, 9);
      let s = '';
      for (let j = 0; j < n; j++) s += alphabet[randomInt(0, alphabet.length)];
      const r = normalizePath(s);
      if (!r.ok) continue;
      accepted++;
      // Invariants every accepted path must satisfy:
      expect(r.path).toBe(s);
      expect(r.path.startsWith('/')).toBe(false);
      expect(r.path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..')).toBe(true);
      expect(/[\\\0]/.test(r.path)).toBe(false);
      expect(r.path === r.path.normalize('NFC')).toBe(true);
    }
    expect(accepted).toBeGreaterThan(0); // fuzzer is actually reaching the accept branch
  });
});
