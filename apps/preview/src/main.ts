import { join } from 'node:path';
import { FsObjectStore } from '@gayflo/storage';
import { createPreview } from './server.ts';

const env = process.env;
const dataDir = env.DATA_DIR ?? '.data';
const secret = env.INTERNAL_SECRET ?? 'dev-only-change-me';
const host = env.PREVIEW_HOST ?? '127.0.0.1';
if (env.NODE_ENV === 'production' && secret === 'dev-only-change-me') {
  console.error('INTERNAL_SECRET must be set in production.');
  process.exit(2);
}
const p = await createPreview({
  apiUrl: env.API_URL ?? 'http://127.0.0.1:4000',
  internalSecret: secret,
  store: new FsObjectStore(join(dataDir, 'objects')),
  frameAncestors: (env.ALLOWED_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: env.TRUST_PROXY === '1',
});
const port = await p.listen(Number(env.PREVIEW_PORT ?? 4100), host);
console.log(JSON.stringify({ t: new Date().toISOString(), svc: 'preview', msg: 'preview listening', host, port }));
const stop = async () => { await p.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
