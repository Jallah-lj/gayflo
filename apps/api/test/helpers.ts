import type { App } from '../src/app.ts';
import { createApp } from '../src/app.ts';
import { assertSafeConfig, type Config } from '../src/config.ts';

export const ORIGIN = 'http://app.test';
export const SECRET = 'test-internal-secret-123';

export function testConfig(over: Partial<Config> = {}): Config {
  const cfg: Config = {
    nodeEnv: 'test', host: '127.0.0.1', port: 0, dataDir: null, internalSecret: SECRET, devEchoCode: true,
    allowUnsafeWorker: false, allowedOrigins: [ORIGIN], secureCookies: false, trustProxy: false, allowedEmails: null,
    publicWebOrigin: ORIGIN, publicPreviewOrigin: 'http://preview.test', ...over,
  };
  assertSafeConfig(cfg);
  return cfg;
}

export async function testApp(over: Partial<Config> = {}, extra: Parameters<typeof createApp>[0] = {}): Promise<App> {
  return createApp({ cfg: testConfig(over), quiet: true, ...extra });
}

export interface Client {
  cookie: string;
  email: string;
  req(method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; json: any; headers: Record<string, any> }>;
}

let ipCounter = 10;
export async function login(app: App, email: string): Promise<Client> {
  const ip = `10.0.${ipCounter >> 8}.${ipCounter++ & 255}`; // distinct address per client so rate limits don't couple tests
  const start = await app.server.inject({ method: 'POST', url: '/v1/auth/start', payload: { email }, remoteAddress: ip });
  const code = start.json().devCode as string;
  const v = await app.server.inject({ method: 'POST', url: '/v1/auth/verify', payload: { email, code }, remoteAddress: ip });
  if (v.statusCode !== 200) throw new Error(`login failed: ${v.body}`);
  const set = String(v.headers['set-cookie']);
  const cookie = set.split(';')[0]!;
  return {
    cookie, email,
    async req(method, url, body, headers = {}) {
      const r = await app.server.inject({
        method: method as 'GET', url, remoteAddress: ip,
        headers: { cookie, origin: ORIGIN, ...headers },
        payload: body === undefined ? undefined : (body as object),
      });
      let json: any = null;
      try { json = r.json(); } catch { /* no body */ }
      return { status: r.statusCode, json, headers: r.headers };
    },
  };
}

export const APP_OK = `import { View, Text } from 'react-native';\nexport default function App() { return <View><Text>Morning run</Text></View>; }\n`;
export const APP_BROKEN = `import { View } from 'react-native';\nexport default function App() { return <View>; }\n`;
