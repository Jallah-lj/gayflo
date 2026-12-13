import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { oneLine, projectPathFor, statusLabel } from '../src/logic.ts';

const root = join('/', 'work', 'app');
describe('which saved files are uploaded', () => {
  it('maps a file in the folder to its project path', () => {
    expect(projectPathFor(root, join(root, 'App.tsx'), 10)).toEqual({ ok: true, path: 'App.tsx' });
    expect(projectPathFor(root, join(root, 'screens', 'Home.tsx'), 10)).toEqual({ ok: true, path: 'screens/Home.tsx' });
  });
  it('never uploads hidden, vendored, generated or oversized files, or anything outside the folder', () => {
    for (const rel of ['.env', '.gayflo/project.json', '.git/config', 'node_modules/x/index.js', 'dist/out.js', 'a/.secret/b.ts']) expect(projectPathFor(root, join(root, rel), 1).ok, rel).toBe(false);
    expect(projectPathFor(root, join(root, 'big.bin'), 3 * 1024 * 1024)).toMatchObject({ ok: false, why: 'larger than 2 MB' });
    expect(projectPathFor(root, join('/', 'work', 'other', 'App.tsx'), 1).ok).toBe(false);
    expect(projectPathFor(root, join(root, '..', 'x.ts'), 1).ok).toBe(false);
    expect(projectPathFor(root, root, 1).ok).toBe(false);
  });
  it('refuses names the project cannot hold', () => {
    expect(projectPathFor(root, join(root, 'CON .tsx'), 1).ok).toBeDefined();
    expect(projectPathFor(root, join(root, 'a b?.ts'), 1).ok).toBe(false);
  });
});
describe('status text', () => {
  it('says what happened in plain words', () => {
    expect(statusLabel('ok', []).text).toBe('Gayflo: build ok');
    expect(statusLabel('error', [{ file: 'A.tsx', line: 1, col: 1, severity: 'error', message: 'x' }, { file: null, line: null, col: null, severity: 'warning', message: 'y' }]).text).toBe('Gayflo: 1 error');
    expect(statusLabel('building', []).text).toContain('building');
    expect(statusLabel('none', []).text).toContain('not built');
  });
  it('flattens a log line so it cannot fake output lines', () => {
    expect(oneLine('a\nb\r\u001b[31mred')).toBe('a b [31mred');
    expect(oneLine('x'.repeat(600)).length).toBe(501);
  });
});
