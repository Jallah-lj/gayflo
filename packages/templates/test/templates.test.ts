import { describe, expect, it } from 'vitest';
import { FILE_LIMITS, TEMPLATES, normalizePath } from '@gayflo/core';
import { buildProject } from '@gayflo/bundler';
import { loadTemplate } from '../src/index.ts';

describe.each(TEMPLATES)('template %s', (id) => {
  const files = loadTemplate(id);
  it('has only valid paths and fits project limits', () => {
    for (const p of Object.keys(files)) expect(normalizePath(p).ok, p).toBe(true);
    expect(Object.keys(files).length).toBeLessThanOrEqual(FILE_LIMITS.maxFiles);
  });
  it('builds with no errors', async () => {
    const r = await buildProject({ files });
    if (!r.ok) console.log(JSON.stringify(r.diagnostics, null, 1));
    expect(r.ok).toBe(true);
  });
  it('uses realistic content, not placeholders', () => {
    const all = Object.values(files).join('\n').toLowerCase();
    expect(all).not.toMatch(/lorem ipsum|item 1|foo|bar baz|todo/);
  });
});
