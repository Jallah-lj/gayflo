export interface Config {
  nodeEnv: 'development' | 'production' | 'test';
  host: string;
  port: number;
  dataDir: string | null;
  internalSecret: string;
  devEchoCode: boolean;
  allowUnsafeWorker: boolean;
  /** Origins allowed to make cookie-authenticated mutations and to open editor WebSockets (T-10, T-11). */
  allowedOrigins: string[];
  secureCookies: boolean;
  trustProxy: boolean;
  /** Where people open the workbench and the preview; used to build links that tokens hand to agents and the CLI. */
  publicWebOrigin: string;
  publicPreviewOrigin: string;
  /** If set, only these emails may sign in. */
  allowedEmails: string[] | null;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
const DEV_SECRET = 'dev-only-change-me';

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = (env.NODE_ENV as Config['nodeEnv']) ?? 'development';
  const origins = (env.ALLOWED_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean);
  const emails = env.ALLOWED_EMAILS ? env.ALLOWED_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null;
  const cfg: Config = {
    nodeEnv,
    host: env.API_HOST ?? '127.0.0.1',
    port: Number(env.API_PORT ?? 4000),
    dataDir: env.DATA_DIR === 'memory' ? null : (env.DATA_DIR ?? '.data'),
    internalSecret: env.INTERNAL_SECRET ?? DEV_SECRET,
    devEchoCode: env.DEV_ECHO_CODE === '1',
    allowUnsafeWorker: env.ALLOW_UNSAFE_WORKER === '1',
    allowedOrigins: origins,
    secureCookies: origins[0]?.startsWith('https://') ?? false,
    trustProxy: env.TRUST_PROXY === '1',
    allowedEmails: emails,
    publicWebOrigin: (env.PUBLIC_WEB_ORIGIN ?? origins[0] ?? 'http://localhost:3000').replace(/\/$/, ''),
    publicPreviewOrigin: (env.PUBLIC_PREVIEW_ORIGIN ?? 'http://127.0.0.1:4100').replace(/\/$/, ''),
  };
  assertSafeConfig(cfg);
  return cfg;
}

/**
 * Startup guards. Each one turns a known-dangerous combination into a refusal to start (risk R-03, T-12, T-09).
 */
export function assertSafeConfig(cfg: Config): void {
  // R-03: the `process` worker runtime is not a boundary against hostile code. Only loopback is safe by default.
  if (!LOOPBACK.has(cfg.host) && !cfg.allowUnsafeWorker) {
    throw new ConfigError(
      `Refusing to bind ${cfg.host}: the Phase 1 worker runs as a plain child process, which is not isolation against hostile users. ` +
        `Bind 127.0.0.1, or set ALLOW_UNSAFE_WORKER=1 if you accept that only people you trust can reach this server.`,
    );
  }
  if (cfg.nodeEnv === 'production' && cfg.devEchoCode) {
    throw new ConfigError('DEV_ECHO_CODE=1 shows sign-in codes to anyone and is refused when NODE_ENV=production.');
  }
  if (cfg.nodeEnv === 'production' && cfg.internalSecret === DEV_SECRET) {
    throw new ConfigError('INTERNAL_SECRET must be set to a random value in production.');
  }
  if (cfg.internalSecret.length < 12) throw new ConfigError('INTERNAL_SECRET is too short.');
}
