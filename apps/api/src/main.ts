import { createApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';

try {
  const cfg = loadConfig();
  const app = await createApp({ cfg });
  const port = await app.listen();
  console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'api listening', host: cfg.host, port, runtime: 'process' }));
  if (cfg.allowUnsafeWorker && cfg.host !== '127.0.0.1') {
    console.warn(
      '\n  ⚠  ALLOW_UNSAFE_WORKER=1 and a non-loopback bind: anyone who can reach this server can create projects.\n' +
        '     Phase 1 builds do not execute project code on the server, but this is NOT a hardened deployment.\n',
    );
  }
  const stop = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (e) {
  if (e instanceof ConfigError) {
    console.error(`\nConfiguration refused: ${e.message}\n`);
    process.exit(2);
  }
  throw e;
}
