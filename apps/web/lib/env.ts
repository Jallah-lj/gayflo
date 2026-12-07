/** Origins injected at build/start time by scripts/dev.ts (NEXT_PUBLIC_*). */
export const PREVIEW_ORIGIN = process.env.NEXT_PUBLIC_PREVIEW_ORIGIN ?? 'http://127.0.0.1:4100';
export const API_WS_ORIGIN = process.env.NEXT_PUBLIC_API_WS_ORIGIN ?? 'ws://127.0.0.1:4000';
