/**
 * Child-process entry. Reads ONE job from stdin, writes ONE result to stdout, exits.
 * It receives no secrets (the parent scrubs the environment) and cannot write to storage;
 * the API persists the artifact.
 */
import { readFileSync } from 'node:fs';
import { buildProject, useExportManifest, type ExportManifest } from '@gayflo/bundler';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

try {
  const manifestPath = process.argv[2];
  if (manifestPath) useExportManifest(JSON.parse(readFileSync(manifestPath, 'utf8')) as ExportManifest);
  const job = JSON.parse(await readStdin()) as { files: Record<string, string> };
  const result = await buildProject({ files: job.files });
  process.stdout.write(JSON.stringify(result));
  process.exit(0);
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, diagnostics: [{ file: null, line: null, col: null, severity: 'error', message: `Build failed: ${(e as Error).message}` }] }));
  process.exit(0);
}
