import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { FILE_LIMITS, normalizePath } from '@gayflo/core';
import type { GayfloClient, RemoteFile } from './api.ts';

const SKIP_DIRS = new Set(['node_modules', '.git', '.gayflo', '.expo', 'dist', 'build', '.next']);

export interface LocalFile { path: string; sha256: string; size: number }
export interface Skipped { path: string; reason: string }

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** Convert a folder-relative OS path into the project's forward-slash form, or say why it can't be one. */
export function toProjectPath(root: string, abs: string): { ok: true; path: string } | { ok: false; reason: string } {
  const rel = relative(root, abs).split(sep).join('/');
  const n = normalizePath(rel);
  return n.ok ? { ok: true, path: n.path } : { ok: false, reason: n.reason };
}

/** Everything in the folder Gayflo would accept, and what was left out and why. */
export function scanFolder(root: string): { files: LocalFile[]; skipped: Skipped[] } {
  const files: LocalFile[] = [];
  const skipped: Skipped[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
        walk(abs);
      } else if (e.isFile()) {
        if (e.name.startsWith('.')) continue;
        const p = toProjectPath(root, abs);
        if (!p.ok) { skipped.push({ path: relative(root, abs).split(sep).join('/'), reason: p.reason }); continue; }
        const size = statSync(abs).size;
        if (size > FILE_LIMITS.maxFileBytes) { skipped.push({ path: p.path, reason: 'larger than 2 MB' }); continue; }
        files.push({ path: p.path, sha256: sha(readFileSync(abs)), size });
      }
    }
  };
  walk(root);
  if (files.length > FILE_LIMITS.maxFiles) {
    for (const f of files.splice(FILE_LIMITS.maxFiles)) skipped.push({ path: f.path, reason: 'over the 500-file limit' });
  }
  return { files: files.sort((a, b) => a.path.localeCompare(b.path)), skipped };
}

export interface SyncPlan { upload: string[]; unchanged: number; remoteOnly: string[] }

/** Local is the source of truth while syncing; remote files with no local copy are reported, never deleted. */
export function planSync(local: LocalFile[], remote: Pick<RemoteFile, 'path' | 'sha256'>[]): SyncPlan {
  const rmap = new Map(remote.map((r) => [r.path, r.sha256]));
  const lset = new Set(local.map((l) => l.path));
  const upload: string[] = [];
  let unchanged = 0;
  for (const l of local) (rmap.get(l.path) === l.sha256 ? (unchanged++, undefined) : upload.push(l.path));
  return { upload, unchanged, remoteOnly: remote.map((r) => r.path).filter((p) => !lset.has(p)) };
}

/** Write the project's files into `dir`. Refuses any path that would land outside it. */
export async function pullProject(client: GayfloClient, projectId: string, dir: string, opts: { overwrite?: boolean } = {}): Promise<{ written: string[]; kept: string[] }> {
  const root = resolve(dir);
  const written: string[] = [];
  const kept: string[] = [];
  for (const f of await client.files(projectId)) {
    const n = normalizePath(f.path);
    if (!n.ok) continue;
    const target = resolve(root, ...n.path.split('/'));
    if (target !== root && !target.startsWith(root + sep)) continue; // never write outside the folder
    if (existsSync(target) && !opts.overwrite) { kept.push(n.path); continue; }
    const { content } = await client.readFile(projectId, n.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    written.push(n.path);
  }
  return { written, kept };
}

/** Push the files in `plan.upload`. Returns what happened per file; one failure does not stop the rest. */
export async function pushFiles(client: GayfloClient, projectId: string, root: string, paths: string[]): Promise<{ ok: string[]; failed: { path: string; message: string }[] }> {
  const ok: string[] = [];
  const failed: { path: string; message: string }[] = [];
  for (const path of paths) {
    try {
      await client.writeFile(projectId, path, readFileSync(join(root, ...path.split('/')), 'utf8'));
      ok.push(path);
    } catch (e) {
      failed.push({ path, message: (e as Error).message });
    }
  }
  return { ok, failed };
}

/** Debounced recursive watcher. Calls back with project-relative paths that changed (created, edited or removed). */
export function watchFolder(root: string, onChange: (paths: string[]) => void, debounceMs = 150): { close(): void } {
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | null = null;
  const w: FSWatcher = watch(root, { recursive: true }, (_ev, name) => {
    if (!name) return;
    const abs = resolve(root, name.toString());
    const parts = relative(root, abs).split(sep);
    if (parts.some((p) => SKIP_DIRS.has(p) || p.startsWith('.'))) return;
    const p = toProjectPath(root, abs);
    if (!p.ok) return;
    pending.add(p.path);
    timer ??= setTimeout(() => {
      timer = null;
      const batch = [...pending];
      pending.clear();
      onChange(batch);
    }, debounceMs);
  });
  return { close: () => { if (timer) clearTimeout(timer); w.close(); } };
}

export const fileExists = (root: string, path: string) => existsSync(join(root, ...path.split('/')));
