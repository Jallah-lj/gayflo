import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { looksLikeToken } from '@gayflo/core';
import { DEFAULT_SERVER } from './api.ts';

export interface StoredConfig {
  server: string;
  token: string;
}

/** Windows: %APPDATA%\gayflo; elsewhere $XDG_CONFIG_HOME or ~/.config. */
export function configPath(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string {
  if (env.GAYFLO_CONFIG) return env.GAYFLO_CONFIG;
  if (platform === 'win32') return join(env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'gayflo', 'config.json');
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'gayflo', 'config.json');
}

export function readStored(path: string = configPath()): StoredConfig | null {
  try {
    const j = JSON.parse(readFileSync(path, 'utf8')) as Partial<StoredConfig>;
    return typeof j.token === 'string' && typeof j.server === 'string' ? { server: j.server, token: j.token } : null;
  } catch {
    return null;
  }
}

/** The file holds a secret: owner-only permissions where the OS supports them. */
export function writeStored(c: StoredConfig, path: string = configPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    /* Windows: permissions are inherited from the user profile */
  }
}

export function clearStored(path: string = configPath()): boolean {
  if (!existsSync(path)) return false;
  rmSync(path);
  return true;
}

export type CredentialSource = 'environment' | 'login' | 'none';
export interface Credentials {
  server: string;
  token: string | null;
  source: CredentialSource;
}

/** GAYFLO_TOKEN / GAYFLO_API win over the saved login, so CI and agents never need a file. */
export function resolveCredentials(env: NodeJS.ProcessEnv = process.env, path: string = configPath(env)): Credentials {
  const stored = readStored(path);
  const envToken = env.GAYFLO_TOKEN?.trim();
  const server = (env.GAYFLO_API?.trim() || stored?.server || DEFAULT_SERVER).replace(/\/+$/, '');
  if (envToken) return { server, token: envToken, source: 'environment' };
  if (stored) return { server, token: stored.token, source: 'login' };
  return { server, token: null, source: 'none' };
}

export const isTokenShaped = looksLikeToken;
