import { relative, sep } from 'node:path';
import { FILE_LIMITS, normalizePath } from '@gayflo/core';
import type { Diagnostic } from '@gayflo/client';

const SKIP_DIRS = new Set(['node_modules', '.git', '.gayflo', '.expo', 'dist', 'build', '.next']);

/** Which project path (if any) a saved file maps to. Same rules as `gayflo dev`: nothing hidden, vendored or too big. */
export function projectPathFor(root: string, abs: string, size: number): { ok: true; path: string } | { ok: false; why: string } {
  const rel = relative(root, abs);
  if (rel === '' || rel.startsWith('..') || rel.split(sep).includes('..')) return { ok: false, why: 'outside the linked folder' };
  const parts = rel.split(sep);
  if (parts.some((p) => SKIP_DIRS.has(p) || p.startsWith('.'))) return { ok: false, why: 'hidden or generated' };
  if (size > FILE_LIMITS.maxFileBytes) return { ok: false, why: 'larger than 2 MB' };
  const n = normalizePath(parts.join('/'));
  return n.ok ? { ok: true, path: n.path } : { ok: false, why: n.reason };
}

export function statusLabel(status: string, diagnostics: Diagnostic[]): { text: string; tip: string } {
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  switch (status) {
    case 'ok': return { text: 'Gayflo: build ok', tip: 'The preview is up to date.' };
    case 'error': return { text: `Gayflo: ${errors} error${errors === 1 ? '' : 's'}`, tip: 'The last build failed. Click to see why.' };
    case 'timeout': return { text: 'Gayflo: build timed out', tip: 'The build took too long.' };
    case 'building': case 'queued': return { text: 'Gayflo: building…', tip: 'A build is running.' };
    case 'none': return { text: 'Gayflo: not built yet', tip: 'Save a file to start the first build.' };
    default: return { text: `Gayflo: ${status}`, tip: '' };
  }
}

/** One line, control characters removed (a log line must not move the cursor or fake an output line). */
export function oneLine(s: string, max = 500): string {
  // eslint-disable-next-line no-control-regex
  const c = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
  return c.length > max ? c.slice(0, max) + '…' : c;
}
