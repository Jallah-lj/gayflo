import { mkdir, readFile, rename, writeFile, access } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';

/** S3-shaped interface. Dev uses the filesystem adapter; production swaps in S3 (assumption A9). */
export interface ObjectStore {
  put(key: string, data: Uint8Array | string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  has(key: string): Promise<boolean>;
}

/** Only keys of the form `bundles/<64 hex>.js` or `vendor/<64 hex>.js` exist. Everything else is refused. */
const KEY_RE = /^(bundles|vendor)\/[0-9a-f]{64}\.js$/;
export const bundleKey = (hash: string) => `bundles/${hash}.js`;
export const vendorKey = (hash: string) => `vendor/${hash}.js`;

export class FsObjectStore implements ObjectStore {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string): string {
    if (!KEY_RE.test(key)) throw new Error('invalid object key');
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error('invalid object key');
    return p;
  }
  async put(key: string, data: Uint8Array | string): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, p); // atomic: readers never see a partial bundle
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  async has(key: string): Promise<boolean> {
    try {
      await access(this.path(key));
      return true;
    } catch {
      return false;
    }
  }
}
