import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { BUILD_LIMITS, type Diagnostic } from '@gayflo/core';
import { computeExportManifest, type BuildOutput } from '@gayflo/bundler';

export interface BuildJob {
  files: Record<string, string>;
}
export type JobResult = BuildOutput | { ok: false; timedOut: true; diagnostics: Diagnostic[] };

/** Interface from docs/00-plan/02-architecture.md §7. `container` is added for launch (Phase 5, needs Q2). */
export interface WorkerRuntime {
  readonly kind: 'process' | 'container';
  run(job: BuildJob): Promise<JobResult>;
}

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT_DIR = fileURLToPath(new URL('../dist/', import.meta.url));
const OUT_FILE = `${OUT_DIR}main.mjs`;
const MANIFEST_FILE = `${OUT_DIR}exports.json`;
const require = createRequire(import.meta.url);
const WORKER_FILE_NAMESPACE = 'gayflo-worker-file';
const WORKER_EXTERNALS = new Set(['esbuild', 'react', 'react-dom', 'react-native-web']);
const workerFilePlugin: esbuild.Plugin = {
  name: 'gayflo-worker-files',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.path.startsWith('node:') || WORKER_EXTERNALS.has(args.path)) return { path: args.path, external: true };
      try {
        const candidate = isAbsolute(args.path)
          ? args.path
          : args.path.startsWith('.')
            ? resolve(dirname(args.importer), args.path)
            : args.path;
        const file = require.resolve(candidate, { paths: [process.cwd()] });
        return { path: file, namespace: WORKER_FILE_NAMESPACE };
      } catch (error) {
        return { errors: [{ text: `Could not resolve worker module ${args.path}: ${String(error)}` }] };
      }
    });
    build.onLoad({ filter: /.*/, namespace: WORKER_FILE_NAMESPACE }, (args) => {
      const ext = extname(args.path).toLowerCase();
      const loader: esbuild.Loader = ext === '.json' ? 'json' : ext === '.ts' ? 'ts' : ext === '.tsx' ? 'tsx' : ext === '.jsx' ? 'jsx' : 'js';
      return { contents: readFileSync(args.path, 'utf8'), loader, resolveDir: dirname(args.path) };
    });
  },
};

/**
 * Bundle the worker entry into one file so each job starts a plain `node` (no TS loader cost).
 * The output sits inside the repo so Node can still resolve the externals below.
 */
export async function prepareWorkerBundle(): Promise<string> {
  mkdirSync(OUT_DIR, { recursive: true });
  await esbuild.build({
    entryPoints: [`${HERE}main.ts`],
    plugins: [workerFilePlugin],
    outfile: OUT_FILE,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['esbuild', 'react', 'react-dom', 'react-native-web'],
    logLevel: 'silent',
  });
  writeFileSync(MANIFEST_FILE, JSON.stringify(computeExportManifest()));
  return OUT_FILE;
}

/**
 * Child-process runtime. NOT a security boundary against hostile code (assumption A4, risk R-03):
 * it is acceptable only because bundling never executes project code and users are invited.
 * Controls: scrubbed env (no secrets), V8 heap cap, wall-clock kill, output cap, one job per process.
 */
export class ProcessRuntime implements WorkerRuntime {
  readonly kind = 'process' as const;
  private entry: Promise<string> | null = null;

  constructor(private readonly opts: { timeoutMs?: number; maxOldSpaceMb?: number } = {}) {}

  run(job: BuildJob): Promise<JobResult> {
    this.entry ??= prepareWorkerBundle();
    return this.entry.then((entry) => this.spawnJob(entry, job));
  }

  private spawnJob(entry: string, job: BuildJob): Promise<JobResult> {
    const timeoutMs = this.opts.timeoutMs ?? BUILD_LIMITS.timeoutMs;
    const heap = this.opts.maxOldSpaceMb ?? BUILD_LIMITS.maxOldSpaceMb;
    const maxOut = BUILD_LIMITS.maxBundleBytes * 2;

    return new Promise((resolve) => {
      const child = spawn(process.execPath, [`--max-old-space-size=${heap}`, entry, MANIFEST_FILE], {
        // Deliberately nothing else: no tokens, no DB URL, no PATH. Windows alone also gets SystemRoot (a public OS directory,
        // not a secret), because Windows programs started with a completely empty environment can fail to initialise.
        env: { NODE_ENV: 'production', ...(process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const out: Buffer[] = [];
      let size = 0;
      let settled = false;
      const finish = (r: JobResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(r);
      };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish({ ok: false, timedOut: true, diagnostics: [{ file: null, line: null, col: null, severity: 'error', message: `Build took longer than ${timeoutMs / 1000}s and was stopped.` }] });
      }, timeoutMs);

      child.stdout.on('data', (c: Buffer) => {
        size += c.length;
        if (size > maxOut) {
          child.kill('SIGKILL');
          finish({ ok: false, diagnostics: [{ file: null, line: null, col: null, severity: 'error', message: 'Build output was too large.' }] });
          return;
        }
        out.push(c);
      });
      child.on('error', (e) =>
        finish({ ok: false, diagnostics: [{ file: null, line: null, col: null, severity: 'error', message: `Worker could not start: ${e.message}` }] }),
      );
      child.on('close', (code, signal) => {
        if (settled) return;
        try {
          finish(JSON.parse(Buffer.concat(out).toString('utf8')) as JobResult);
        } catch {
          finish({
            ok: false,
            diagnostics: [{ file: null, line: null, col: null, severity: 'error', message: `Build worker stopped unexpectedly (${signal ?? `exit ${code}`}). The project may be too large.` }],
          });
        }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(job));
    });
  }
}
