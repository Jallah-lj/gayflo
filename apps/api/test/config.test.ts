import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.ts';

describe('startup guards (R-03, T-12)', () => {
  it('binds loopback by default', () => {
    expect(loadConfig({}).host).toBe('127.0.0.1');
  });
  it('refuses a public bind unless ALLOW_UNSAFE_WORKER=1', () => {
    expect(() => loadConfig({ API_HOST: '0.0.0.0' })).toThrow(ConfigError);
    expect(() => loadConfig({ API_HOST: '192.168.1.5' })).toThrow(/not isolation/);
    expect(loadConfig({ API_HOST: '0.0.0.0', ALLOW_UNSAFE_WORKER: '1' }).host).toBe('0.0.0.0');
  });
  it('refuses dev code echo in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DEV_ECHO_CODE: '1', INTERNAL_SECRET: 'x'.repeat(24) })).toThrow(/DEV_ECHO_CODE/);
  });
  it('refuses the default internal secret in production, and short secrets anywhere', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/INTERNAL_SECRET/);
    expect(() => loadConfig({ INTERNAL_SECRET: 'short' })).toThrow(/too short/);
  });
  it('parses origins and the email allow-list', () => {
    const c = loadConfig({ ALLOWED_ORIGINS: 'https://a.example, https://b.example', ALLOWED_EMAILS: 'A@x.com, b@x.com' });
    expect(c.allowedOrigins).toEqual(['https://a.example', 'https://b.example']);
    expect(c.allowedEmails).toEqual(['a@x.com', 'b@x.com']);
    expect(c.secureCookies).toBe(true);
  });
});
