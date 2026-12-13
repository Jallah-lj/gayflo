import { FILE_LIMITS } from './limits.ts';

export type PathResult = { ok: true; path: string } | { ok: false; reason: string };

const SEGMENT = /^[A-Za-z0-9._@+()-]+$/;

/**
 * The ONE place project file paths are validated (threat T-02). It REJECTS, never "cleans up":
 * a sanitizer that rewrites `..//x` into something else is how traversal bugs are born.
 * API, worker and (later) CLI all call this.
 */
export function normalizePath(input: unknown): PathResult {
  if (typeof input !== 'string') return { ok: false, reason: 'path must be a string' };
  if (input.length === 0) return { ok: false, reason: 'path is empty' };
  if (input.length > FILE_LIMITS.maxPathLength) return { ok: false, reason: 'path is too long' };
  if (input !== input.normalize('NFC')) return { ok: false, reason: 'path must be NFC-normalised' };
  if (input.includes('\\')) return { ok: false, reason: 'backslashes are not allowed' };
  if (input.startsWith('/')) return { ok: false, reason: 'path must be relative' };
  if (input.endsWith('/')) return { ok: false, reason: 'path must name a file' };
  const segments = input.split('/');
  if (segments.length > FILE_LIMITS.maxDepth) return { ok: false, reason: 'path is too deep' };
  for (const seg of segments) {
    if (seg === '' ) return { ok: false, reason: 'empty path segment' };
    if (seg === '.' || seg === '..') return { ok: false, reason: 'dot segments are not allowed' };
    if (seg.length > FILE_LIMITS.maxSegmentLength) return { ok: false, reason: 'path segment is too long' };
    if (!SEGMENT.test(seg)) return { ok: false, reason: 'path contains a character that is not allowed' };
    if (seg.endsWith('.')) return { ok: false, reason: 'segment may not end with a dot' };
  }
  const dot = input.lastIndexOf('.');
  const ext = dot > input.lastIndexOf('/') ? input.slice(dot).toLowerCase() : '';
  if (!(FILE_LIMITS.allowedExtensions as readonly string[]).includes(ext)) {
    return { ok: false, reason: `file type ${ext || '(none)'} is not supported in the local preview` };
  }
  return { ok: true, path: input };
}

/** Asset files are stored as text in the local project database. Binary uploads use a data URI. */
export function assetContentError(path: string, content: string): string | null {
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
  if (ext === '.svg') {
    const trimmed = content.trimStart();
    return /^<svg(?:\s|>)/i.test(trimmed) || /^<\?xml[\s\S]*<svg(?:\s|>)/i.test(trimmed) ? null : 'SVG assets must contain an <svg> document';
  }
  if (ext === '.png') return /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(content) ? null : 'PNG assets must be uploaded as a base64 data URI';
  if (ext === '.jpg' || ext === '.jpeg') return /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(content) ? null : 'JPEG assets must be uploaded as a base64 data URI';
  return null;
}
