/**
 * Builds the VS Code extension into dist/gayflo-<version>.vsix:
 *   - bundles the extension (dist/vsix/dist/extension.cjs) and the MCP server it ships (dist/vsix/dist/mcp.mjs) with esbuild,
 *   - copies packages/vscode/manifest.json as the extension's package.json,
 *   - packages it with @vscode/vsce.
 * Usage: npm run build:vsix
 */
import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'packages/vscode');
const stage = join(root, 'dist/vsix');
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, 'dist'), { recursive: true });

await build({
  entryPoints: [join(src, 'src/extension.ts')], outfile: join(stage, 'dist/extension.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20',
  external: ['vscode'], sourcemap: false, minify: false, legalComments: 'none', logLevel: 'warning',
});
await build({
  entryPoints: [join(root, 'packages/mcp/src/bin.ts')], outfile: join(stage, 'dist/mcp.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node20',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }, legalComments: 'none', logLevel: 'warning',
});

const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
copyFileSync(join(src, 'README.md'), join(stage, 'README.md'));
writeFileSync(join(stage, '.vscodeignore'), '');
writeFileSync(join(stage, 'LICENSE.txt'), 'Gayflo is not yet released under a license. All rights reserved.\n');

const out = join(root, 'dist', `gayflo-${manifest.version}.vsix`);
const vsce = join(root, 'node_modules/@vscode/vsce/vsce');
if (!existsSync(vsce)) throw new Error('@vscode/vsce is not installed. Run npm ci.');
execFileSync(process.execPath, [vsce, 'package', '--no-dependencies', '--allow-missing-repository', '--skip-license', '--out', out], { cwd: stage, stdio: 'inherit' });
console.log(`\nBuilt ${out}\nInstall: code --install-extension "${out}"`);
