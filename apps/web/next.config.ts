import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';
const previewOrigin = process.env.NEXT_PUBLIC_PREVIEW_ORIGIN ?? 'http://127.0.0.1:4100';
const apiWsOrigin = process.env.NEXT_PUBLIC_API_WS_ORIGIN ?? 'ws://127.0.0.1:4000';
const dev = process.env.NODE_ENV !== 'production';
// Local development only: the app and the preview must have different HOST names (cookies ignore ports). The preview
// uses 127.0.0.1, so a visitor who opens the app at 127.0.0.1 (the address Next prints) is sent to the canonical origin
// (scripts/dev.mts sets WEB_CANONICAL_ORIGIN to http://localhost:<port>).
const canonicalWeb = process.env.WEB_CANONICAL_ORIGIN;
const previewHost = new URL(previewOrigin).hostname;

// The platform app must never be framed, and may frame only the preview origin (threat T-19, T-03).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self' ${apiWsOrigin}${dev ? ' ws: wss:' : ''}`,
  `frame-src ${previewOrigin}`,
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

const config: NextConfig = {
  reactStrictMode: true,
  // Next would otherwise write an AGENTS.md into the repo on every dev start; we don't want generated instructions committed.
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  transpilePackages: ['@gayflo/core', '@gayflo/devices', '@gayflo/docs'],
  allowedDevOrigins: ['*.e2b.app', '127.0.0.1', 'localhost'],
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
  async rewrites() {
    // The browser only ever talks to its own origin; Next forwards /v1 to the API (no CORS, cookies stay first-party).
    return [{ source: '/v1/:path*', destination: `${API_URL}/v1/:path*` }];
  },
  async redirects() {
    if (!canonicalWeb) return [];
    return [{ source: '/:path*', has: [{ type: 'host', value: previewHost }], destination: `${canonicalWeb}/:path*`, permanent: false }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default config;
