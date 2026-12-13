import * as esbuild from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_LIMITS, FILE_LIMITS, normalizePath, sha256Hex, type Diagnostic } from '@gayflo/core';

const require = createRequire(import.meta.url);

/** Modules a project may import. Everything else is refused with a diagnostic (no install, no network: T-07). */
const VENDOR_MODULES = ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client', 'react-native', 'react-native-safe-area-context'] as const;
const VENDOR_SOURCE: Record<string, string> = { 'react-native': 'react-native-web' };

/** Our own vendor modules (not an npm package we load): compiled from source into the vendor bundle. */
const OWN_VENDOR: Record<string, string> = { 'react-native-safe-area-context': fileURLToPath(new URL('./vendor/safe-area.ts', import.meta.url)) };
const OWN_EXPORTS: Record<string, string[]> = {
  'react-native-safe-area-context': ['SafeAreaProvider', 'SafeAreaView', 'SafeAreaInsetsContext', 'SafeAreaFrameContext', 'useSafeAreaInsets', 'useSafeAreaFrame', 'useSafeArea', 'initialWindowMetrics'],
};

/** Tiny web implementations of Expo modules that templates commonly use. */
const SHIMS: Record<string, string> = {
  'expo-status-bar': `export function StatusBar() { return null; }\nexport default StatusBar;`,
};

export const SUPPORTED_IMPORTS = [...VENDOR_MODULES, ...Object.keys(SHIMS)] as readonly string[];

const pkgVersion = (name: string): string => (require(`${name}/package.json`) as { version: string }).version;
export const TOOLCHAIN_VERSION = `gf2+rnw${pkgVersion('react-native-web')}+react${pkgVersion('react')}+esbuild${esbuild.version}`;

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const EXTENSIONS = ['', '.tsx', '.ts', '.jsx', '.js', '.json', '.css', '.svg', '.png', '.jpg', '.jpeg', '/index.tsx', '/index.ts', '/index.jsx', '/index.js'];
const ASSET_EXTENSIONS = new Set(['.svg', '.png', '.jpg', '.jpeg']);

function assetModule(ext: string, contents: string): string | null {
  if (ext === '.svg') {
    const source = contents.trimStart();
    if (!/^<svg(?:\s|>)/i.test(source) && !/^<\?xml[\s\S]*<svg(?:\s|>)/i.test(source)) return null;
    const uri = `data:image/svg+xml;base64,${Buffer.from(contents, 'utf8').toString('base64')}`;
    return `export default { uri: ${JSON.stringify(uri)} };`;
  }
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  if (!new RegExp(`^data:${mime};base64,[A-Za-z0-9+/]+=*$`).test(contents)) return null;
  return `export default { uri: ${JSON.stringify(contents)} };`;
}

function cssModule(contents: string): string {
  return `const css = ${JSON.stringify(contents)}; if (typeof document !== 'undefined') { const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style); } export default css;`;
}

const exportCache = new Map<string, string[]>();
function exportNames(mod: string): string[] {
  let names = exportCache.get(mod);
  if (!names && OWN_EXPORTS[mod]) { names = OWN_EXPORTS[mod]; exportCache.set(mod, names); }
  if (!names) {
    const real = require(VENDOR_SOURCE[mod] ?? mod) as Record<string, unknown>;
    names = Object.keys(real).filter((k) => IDENT.test(k) && k !== 'default' && k !== '__esModule');
    exportCache.set(mod, names);
  }
  return names;
}

/**
 * Loading react-native-web just to list its exports costs ~230 ms, which a per-job worker process would pay
 * on every build. The list is fixed per toolchain version, so the API computes it once and hands workers a manifest.
 */
export type ExportManifest = { toolchain: string; modules: Record<string, string[]> };
export function computeExportManifest(): ExportManifest {
  return { toolchain: TOOLCHAIN_VERSION, modules: Object.fromEntries(VENDOR_MODULES.map((m) => [m, exportNames(m)])) };
}
export function useExportManifest(m: ExportManifest): void {
  if (m.toolchain !== TOOLCHAIN_VERSION) throw new Error('export manifest does not match the installed toolchain');
  for (const [mod, names] of Object.entries(m.modules)) exportCache.set(mod, names);
}

/**
 * esbuild never errors on a missing named import in a TypeScript file (it might be a type), so a missing
 * runtime API would silently become `undefined` on the phone. To keep web preview honest (risk R-01) we
 * first strip type-only imports with esbuild's own TS transform, then check what is left against the real
 * export list of the vendor module.
 */
async function missingVendorImports(source: string, loader: 'ts' | 'tsx' | 'jsx'): Promise<{ mod: string; name: string }[]> {
  let out: string;
  try {
    out = (await esbuild.transform(source, { loader, jsx: 'preserve', format: 'esm', target: 'esnext', logLevel: 'silent' })).code;
  } catch {
    return []; // syntax errors are reported by the real build
  }
  const missing: { mod: string; name: string }[] = [];
  const re = /import\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  for (const m of out.matchAll(re)) {
    const mod = m[2]!;
    if (!(VENDOR_MODULES as readonly string[]).includes(mod)) continue;
    const have = new Set(exportNames(mod));
    for (const part of m[1]!.split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0]!.trim();
      if (name && name !== 'default' && !have.has(name)) missing.push({ mod, name });
    }
  }
  return missing;
}

function locate(source: string, name: string): { line: number; column: number; lineText: string } | undefined {
  const m = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).exec(source);
  if (!m) return undefined;
  const before = source.slice(0, m.index);
  const line = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  return { line, column: m.index - lineStart, lineText: source.split('\n')[line - 1] ?? '' };
}

/** ESM facade so esbuild can check named imports at BUILD time against the real export list. */
function vendorFacade(mod: string): string {
  const names = exportNames(mod);
  const get = `globalThis.__GF_VENDOR__[${JSON.stringify(mod)}]`;
  return [
    `const __m = ${get};`,
    `export default __m;`,
    ...names.map((n) => `export const ${n} = __m.${n};`),
  ].join('\n');
}

/**
 * On the managed Windows workspace, esbuild's normal package resolver walks
 * above the checkout and receives an access-denied response from the parent
 * directory. Resolve vendor dependencies with Node instead, then let esbuild
 * bundle the resulting in-memory file namespace.
 */
const VENDOR_FILE_NAMESPACE = 'gf-vendor-file';
function vendorFilePlugin(): esbuild.Plugin {
  return {
    name: 'gayflo-vendor-files',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        try {
          const candidate = isAbsolute(args.path)
            ? args.path
            : args.path.startsWith('.')
              ? resolve(dirname(args.importer), args.path)
              : args.path;
          const file = require.resolve(candidate, { paths: [process.cwd()] });
          return { path: file, namespace: VENDOR_FILE_NAMESPACE };
        } catch (error) {
          return { errors: [{ text: `Could not resolve vendor module ${args.path}: ${String(error)}` }] };
        }
      });
      build.onLoad({ filter: /.*/, namespace: VENDOR_FILE_NAMESPACE }, (args) => {
        const ext = extname(args.path).toLowerCase();
        const loader: esbuild.Loader = ext === '.json' ? 'json' : ext === '.ts' ? 'ts' : ext === '.tsx' ? 'tsx' : ext === '.jsx' ? 'jsx' : 'js';
        return { contents: readFileSync(args.path, 'utf8'), loader, resolveDir: dirname(args.path) };
      });
    },
  };
}

/**
 * The shared vendor bundle: react, react-dom, react-native-web. Built once per toolchain version and
 * cached by hash (ADR-003), so a per-edit build only compiles the user's own files.
 */
export async function buildVendor(): Promise<{ hash: string; code: string }> {
  const entry = [
    ...VENDOR_MODULES.map((m, i) => `import * as m${i} from ${JSON.stringify(OWN_VENDOR[m] ?? VENDOR_SOURCE[m] ?? m)};`),
    // react-native-web's SafeAreaView reads CSS env(), which is 0 in an iframe; ours reads the simulated device.
    `import { SafeAreaView as __GFSafeAreaView } from ${JSON.stringify(OWN_VENDOR['react-native-safe-area-context'])};`,
    `globalThis.__GF_VENDOR__ = {`,
    ...VENDOR_MODULES.map((m, i) => (m === 'react-native' ? `  "react-native": { ...m${i}, SafeAreaView: __GFSafeAreaView },` : `  ${JSON.stringify(m)}: m${i},`)),
    `};`,
  ].join('\n');
  const r = await esbuild.build({
    stdin: { contents: entry, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'js' },
    plugins: [vendorFilePlugin()],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2020',
    minifyWhitespace: true,
    minifySyntax: true,
    define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true' },
    logLevel: 'silent',
    legalComments: 'none',
  });
  const code = r.outputFiles[0]!.text;
  return { code, hash: sha256Hex(code + TOOLCHAIN_VERSION) };
}

export interface BuildInput {
  /** path -> content. Paths must already be valid per normalizePath (re-checked here). */
  files: Record<string, string>;
}
export type BuildOutput =
  | { ok: true; code: string; hash: string; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

const ENTRY_CANDIDATES = ['App.tsx', 'App.jsx', 'App.ts', 'App.js'];

function friendlyMessage(text: string): string {
  const m = /No matching export in "gf-vendor:([^"]+)" for import "([^"]+)"/.exec(text);
  if (m) {
    return `\`${m[2]}\` is not available from \`${m[1]}\` in web preview. Remove it, or keep it out of screens you want to preview.`;
  }
  const u = /^Unsupported import:(.+)$/.exec(text);
  if (u) return `\`${u[1]}\` isn't supported in web preview yet. Supported imports: ${SUPPORTED_IMPORTS.join(', ')}.`;
  return text;
}

function toDiagnostics(msgs: esbuild.Message[], severity: 'error' | 'warning'): Diagnostic[] {
  return msgs.map((m) => ({
    file: m.location?.file ? m.location.file.replace(/^gf-file:/, '') : null,
    line: m.location?.line ?? null,
    col: m.location ? m.location.column + 1 : null,
    severity,
    message: friendlyMessage(m.text),
  }));
}

function fail(message: string, file: string | null = null): BuildOutput {
  return { ok: false, diagnostics: [{ file, line: null, col: null, severity: 'error', message }] };
}

/** Bundle a project from an in-memory file map. No disk access; the only imports that resolve are the project's own files and the allow-list. */
export async function buildProject(input: BuildInput): Promise<BuildOutput> {
  const files = new Map<string, string>();
  let total = 0;
  for (const [p, content] of Object.entries(input.files)) {
    const n = normalizePath(p);
    if (!n.ok) return fail(`Invalid file path "${p}": ${n.reason}`);
    if (files.size >= FILE_LIMITS.maxFiles) return fail('Too many files');
    total += Buffer.byteLength(content);
    if (total > FILE_LIMITS.maxProjectBytes) return fail('Project is too large');
    files.set(n.path, content);
  }
  const entry = ENTRY_CANDIDATES.find((c) => files.has(c));
  if (!entry) return fail('No App.tsx found. Add an App.tsx that default-exports your root component.');

  const plugin: esbuild.Plugin = {
    name: 'gayflo-virtual-fs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.path === 'gf:entry') return { path: 'gf:entry', namespace: 'gf-entry' };
        const spec = args.path;
        const isRel = spec.startsWith('./') || spec.startsWith('../');
        if (isRel) {
          if (args.namespace !== 'gf-file' && args.namespace !== 'gf-entry') return { errors: [{ text: `Unsupported import:${spec}` }] };
          const baseDir = args.namespace === 'gf-entry' ? '' : posix.dirname(args.importer);
          const joined = posix.normalize(posix.join(baseDir, spec));
          if (joined.startsWith('../') || joined === '..' || joined.startsWith('/')) {
            return { errors: [{ text: `"${spec}" points outside the project` }] };
          }
          for (const ext of EXTENSIONS) {
            const cand = joined + ext;
            if (files.has(cand)) return { path: cand, namespace: 'gf-file' };
          }
          return { errors: [{ text: `Cannot find "${spec}" (looked for ${joined} with .tsx, .ts, .jsx, .js, .json)` }] };
        }
        if ((VENDOR_MODULES as readonly string[]).includes(spec)) return { path: spec, namespace: 'gf-vendor' };
        if (spec in SHIMS) return { path: spec, namespace: 'gf-shim' };
        return { errors: [{ text: `Unsupported import:${spec}` }] };
      });

      build.onLoad({ filter: /.*/, namespace: 'gf-entry' }, () => ({
        loader: 'js',
        resolveDir: '/',
        contents: [
          `import App from ${JSON.stringify('./' + entry)};`,
          `import { AppRegistry } from 'react-native';`,
          `AppRegistry.registerComponent('main', () => App);`,
          `AppRegistry.runApplication('main', { rootTag: document.getElementById('root') });`,
        ].join('\n'),
      }));
      build.onLoad({ filter: /.*/, namespace: 'gf-vendor' }, (args) => ({ loader: 'js', contents: vendorFacade(args.path) }));
      build.onLoad({ filter: /.*/, namespace: 'gf-shim' }, (args) => ({ loader: 'js', contents: SHIMS[args.path]! }));
      build.onLoad({ filter: /.*/, namespace: 'gf-file' }, async (args) => {
        const contents = files.get(args.path);
        if (contents === undefined) return { errors: [{ text: `Missing file ${args.path}` }] };
        const ext = posix.extname(args.path).toLowerCase();
        if (ext === '.css') return { contents: cssModule(contents), loader: 'js' };
        if (ASSET_EXTENSIONS.has(ext)) {
          const module = assetModule(ext, contents);
          return module ? { contents: module, loader: 'js' } : { errors: [{ text: `Invalid ${ext.slice(1).toUpperCase()} asset ${args.path}` }] };
        }
        const loader: esbuild.Loader =
          ext === '.tsx' ? 'tsx' : ext === '.ts' ? 'ts' : ext === '.json' ? 'json' : ext === '.md' || ext === '.txt' ? 'text' : 'jsx';
        if (loader === 'tsx' || loader === 'ts' || loader === 'jsx') {
          const missing = await missingVendorImports(contents, loader);
          if (missing.length) {
            return {
              errors: missing.map(({ mod, name }) => {
                const at = locate(contents, name);
                return {
                  text: `No matching export in "gf-vendor:${mod}" for import "${name}"`,
                  location: at ? { file: args.path, namespace: 'gf-file', line: at.line, column: at.column, lineText: at.lineText } : undefined,
                };
              }),
            };
          }
        }
        return { contents, loader };
      });
    },
  };

  let result: esbuild.BuildResult;
  try {
    result = await esbuild.build({
      entryPoints: ['gf:entry'],
      plugins: [plugin],
      bundle: true,
      write: false,
      format: 'iife',
      target: 'es2020',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true' },
      // Never read a tsconfig from disk; pin the compiler options instead.
      tsconfigRaw: { compilerOptions: { jsx: 'react-jsx' } },
      logLevel: 'silent',
      legalComments: 'none',
      sourcemap: false,
    });
  } catch (e) {
    const err = e as esbuild.BuildFailure;
    const diagnostics = toDiagnostics(err.errors ?? [], 'error').slice(0, BUILD_LIMITS.maxDiagnostics);
    return { ok: false, diagnostics: diagnostics.length ? diagnostics : fail(String(err.message ?? e)).diagnostics };
  }
  const code = result.outputFiles?.[0]?.text ?? '';
  if (Buffer.byteLength(code) > BUILD_LIMITS.maxBundleBytes) return fail('Bundle is larger than the 8 MB limit');
  return {
    ok: true,
    code,
    hash: sha256Hex(code + TOOLCHAIN_VERSION),
    diagnostics: toDiagnostics(result.warnings, 'warning').slice(0, BUILD_LIMITS.maxDiagnostics),
  };
}
