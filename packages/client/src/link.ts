import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';

/** `.gayflo/project.json`: which Gayflo project a folder belongs to. Holds no secret, so it can be committed. */
export interface ProjectLink {
  v: 1;
  projectId: string;
  name: string;
  server: string;
}

export const LINK_DIR = '.gayflo';
export const LINK_FILE = 'project.json';

export function writeLink(dir: string, link: Omit<ProjectLink, 'v'>): string {
  const path = join(dir, LINK_DIR, LINK_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ v: 1, ...link }, null, 2) + '\n');
  return path;
}

/** Look for a link in `from` and then its parents, like git does. Returns the folder that holds it. */
export function findLink(from: string): { dir: string; link: ProjectLink } | null {
  let dir = resolve(from);
  for (;;) {
    const f = join(dir, LINK_DIR, LINK_FILE);
    if (existsSync(f)) {
      try {
        const j = JSON.parse(readFileSync(f, 'utf8')) as Partial<ProjectLink>;
        if (j.v === 1 && typeof j.projectId === 'string' && typeof j.name === 'string') return { dir, link: { v: 1, projectId: j.projectId, name: j.name, server: typeof j.server === 'string' ? j.server : '' } };
      } catch {
        /* unreadable link: treat as not linked */
      }
      return null;
    }
    const up = dirname(dir);
    if (up === dir || parse(dir).root === dir) return null;
    dir = up;
  }
}
