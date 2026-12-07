import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function serializeCookie(name: string, value: string, o: { maxAgeSec: number; secure: boolean; path?: string }): string {
  return `${name}=${encodeURIComponent(value)}; Path=${o.path ?? '/'}; HttpOnly; SameSite=Lax; Max-Age=${o.maxAgeSec}${o.secure ? '; Secure' : ''}`;
}

/** Truncate an address before it is stored (IPv4 /24, IPv6 /48). */
export function ipPrefix(ip: string | undefined): string | null {
  if (!ip) return null;
  if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':') + '::/48';
  const p = ip.split('.');
  return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}.0/24` : null;
}

/** Sliding-window limiter, in memory. Fine for one API process; a shared store replaces it at launch (R-18). */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}
  /** True if `key` has already used up its budget in the current window (does not record anything). */
  blocked(key: string): boolean {
    const t = this.now();
    return (this.hits.get(key) ?? []).filter((x) => x > t - this.windowMs).length >= this.max;
  }
  /** Record one event without checking. */
  record(key: string): void {
    const t = this.now();
    const arr = (this.hits.get(key) ?? []).filter((x) => x > t - this.windowMs);
    arr.push(t);
    this.hits.set(key, arr);
  }
  /** Returns true if the action is allowed (and records it). */
  take(key: string): boolean {
    const t = this.now();
    const arr = (this.hits.get(key) ?? []).filter((x) => x > t - this.windowMs);
    if (arr.length >= this.max) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(t);
    this.hits.set(key, arr);
    if (this.hits.size > 50_000) this.sweep(t);
    return true;
  }
  private sweep(t: number) {
    for (const [k, v] of this.hits) if (!v.some((x) => x > t - this.windowMs)) this.hits.delete(k);
  }
}

const SCRYPT = { N: 16384, r: 8, p: 1 } as const;
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${h.toString('base64url')}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !n || !r || !p || !salt || !hash) return false;
  const expect = Buffer.from(hash, 'base64url');
  const got = await scrypt(pw, Buffer.from(salt, 'base64url'), expect.length, { N: Number(n), r: Number(r), p: Number(p) });
  return got.length === expect.length && timingSafeEqual(got, expect);
}
