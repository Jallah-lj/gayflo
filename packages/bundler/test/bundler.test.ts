import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import { buildProject, buildVendor, SUPPORTED_IMPORTS, TOOLCHAIN_VERSION } from '../src/index.ts';

const APP = `import React from 'react';\nimport { View, Text } from 'react-native';\nexport default function App(){ return <View><Text>Morning run</Text></View>; }`;

describe('buildProject', () => {
  it('builds a minimal app in memory', async () => {
    const r = await buildProject({ files: { 'App.tsx': APP } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.code).toContain('Morning run');
      expect(r.code).toContain('__GF_VENDOR__'); // vendor is referenced, not inlined
      expect(r.code.length).toBeLessThan(30_000);
      expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('is deterministic: same sources -> same hash', async () => {
    const a = await buildProject({ files: { 'App.tsx': APP } });
    const b = await buildProject({ files: { 'App.tsx': APP } });
    expect(a.ok && b.ok && a.hash === b.hash).toBe(true);
  });

  it('resolves relative imports, index files and json', async () => {
    const r = await buildProject({
      files: {
        'App.tsx': `import { View, Text } from 'react-native'; import Run from './screens'; import cfg from './config.json';\nexport default () => <View><Run/><Text>{cfg.unit}</Text></View>;`,
        'screens/index.tsx': `import { Text } from 'react-native'; export default () => <Text>Run list</Text>;`,
        'config.json': `{"unit":"km"}`,
      },
    });
    expect(r.ok).toBe(true);
  });

  it('bundles controlled SVG and uploaded PNG assets as image sources', async () => {
    const r = await buildProject({
      files: {
        'App.tsx': `import { Image, View } from 'react-native'; import icon from './icon.svg'; import photo from './photo.png'; export default () => <View><Image source={icon}/><Image source={photo}/></View>;`,
        'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0h2v2H0z"/></svg>',
        'photo.png': 'data:image/png;base64,AAAA',
      },
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.code).toContain('data:image/svg+xml;base64');
  });

  it('applies imported CSS inside the preview bundle', async () => {
    const r = await buildProject({ files: { 'App.tsx': `import './style.css'; export default () => <div className="travel-card">Trip</div>;`, 'style.css': '.travel-card { color: red; }' } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.code).toContain('.travel-card { color: red; }');
  });

  it('rejects malformed uploaded image data', async () => {
    const r = await buildProject({ files: { 'App.tsx': `import photo from './photo.jpg'; export default () => photo;`, 'photo.jpg': 'not an image' } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]!.message).toContain('Invalid JPG asset');
  });

  it('reports syntax errors with file, line and column', async () => {
    const r = await buildProject({ files: { 'App.tsx': `export default function App() {\n  return <View>;\n}` } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const d = r.diagnostics[0]!;
      expect(d.file).toBe('App.tsx');
      expect(d.line).toBe(3); // where the parser notices the unclosed tag
      expect(d.col).toBeGreaterThan(0);
      expect(d.severity).toBe('error');
    }
  });

  it('refuses imports outside the allow-list with a readable message (T-07)', async () => {
    for (const mod of ['lodash', 'fs', 'node:child_process', 'expo-camera', 'https://evil.example/x.js', 'react-native/Libraries/Foo']) {
      const r = await buildProject({ files: { 'App.tsx': `import x from '${mod}'; export default () => x;` } });
      expect(r.ok, mod).toBe(false);
      if (!r.ok) expect(r.diagnostics[0]!.message).toMatch(/isn't supported in web preview/);
    }
  });

  it('fails at BUILD time for react-native APIs that web preview lacks', async () => {
    const r = await buildProject({ files: { 'App.tsx': `import { View, TurboModuleRegistry } from 'react-native'; export default () => <View>{String(TurboModuleRegistry)}</View>;` } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diagnostics[0]!.message).toMatch(/`TurboModuleRegistry` is not available/);
      expect(r.diagnostics[0]!.file).toBe('App.tsx');
      expect(r.diagnostics[0]!.line).toBe(1);
    }
  });

  it('ignores an unused missing import (it cannot affect runtime)', async () => {
    const r = await buildProject({ files: { 'App.tsx': `import { View, TurboModuleRegistry } from 'react-native'; export default () => <View/>;` } });
    expect(r.ok).toBe(true);
  });

  it('does NOT flag type-only imports from react-native', async () => {
    const r = await buildProject({
      files: {
        'App.tsx': `import { View, type ViewStyle } from 'react-native';\nimport { StyleProp, TextStyle } from 'react-native';\nconst s: StyleProp<ViewStyle> = {}; const t: TextStyle = {};\nexport default () => <View style={s}/>;`,
      },
    });
    expect(r.ok).toBe(true);
  });

  it('cannot escape the project or read the real filesystem', async () => {
    for (const imp of ['../../etc/passwd', '../x', '/etc/passwd', './../../../etc/hostname']) {
      const r = await buildProject({ files: { 'App.tsx': `import x from '${imp}'; export default () => x;` } });
      expect(r.ok, imp).toBe(false);
    }
    const r = await buildProject({ files: { 'App.tsx': `import x from '../package.json'; export default () => x;` } });
    expect(r.ok).toBe(false);
  });

  it('rejects hostile paths even if a caller forgot to validate', async () => {
    const r = await buildProject({ files: { 'App.tsx': APP, '../evil.ts': 'x' } });
    expect(r.ok).toBe(false);
  });

  it('requires an App.tsx entry', async () => {
    const r = await buildProject({ files: { 'index.ts': 'export {}' } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]!.message).toMatch(/No App\.tsx/);
  });

  it('supports the expo-status-bar shim', async () => {
    const r = await buildProject({ files: { 'App.tsx': `import { StatusBar } from 'expo-status-bar'; import { View } from 'react-native'; export default () => <View><StatusBar style="auto"/></View>;` } });
    expect(r.ok).toBe(true);
  });

  it('builds in well under the NFR-01 budget', async () => {
    await buildProject({ files: { 'App.tsx': APP } }); // warm
    const t = performance.now();
    for (let i = 0; i < 10; i++) await buildProject({ files: { 'App.tsx': APP + `\n// ${i}` } });
    const per = (performance.now() - t) / 10;
    console.log(`app build: ${per.toFixed(1)} ms avg`);
    expect(per).toBeLessThan(100);
  });
});

describe('buildVendor', () => {
  it('produces a hashed vendor bundle that exposes the vendor map', async () => {
    const v = await buildVendor();
    expect(v.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(v.code).toContain('__GF_VENDOR__');
    console.log(`vendor: ${(v.code.length / 1024).toFixed(0)} KB raw, toolchain ${TOOLCHAIN_VERSION}`);
  });
  it('lists supported imports', () => {
    expect(SUPPORTED_IMPORTS).toContain('react-native');
  });
});

describe('device-aware vendor modules', () => {
  it('accepts react-native-safe-area-context and builds an app that uses it', async () => {
    expect(SUPPORTED_IMPORTS).toContain('react-native-safe-area-context');
    const r = await buildProject({ files: { 'App.tsx': `import { SafeAreaProvider, useSafeAreaInsets, SafeAreaView } from 'react-native-safe-area-context'; import { Text } from 'react-native'; export default function App(){ const i = useSafeAreaInsets(); return <SafeAreaProvider><SafeAreaView><Text>{i.top}</Text></SafeAreaView></SafeAreaProvider>; }` } });
    expect(r.ok).toBe(true);
  });
  it('reports a missing safe-area export at build time instead of shipping undefined', async () => {
    const r = await buildProject({ files: { 'App.tsx': `import { useSafeAreaThing } from 'react-native-safe-area-context'; export default () => useSafeAreaThing();` } });
    expect(r.ok).toBe(false);
  });
  it('the toolchain version changed with the vendor contents (cache keys must not reuse gf1 artifacts)', () => {
    expect(TOOLCHAIN_VERSION.startsWith('gf2+')).toBe(true);
  });
  it('vendor map: react-native exposes our SafeAreaView; the module follows the env store', async () => {
    const v = await buildVendor();
    const ctx: Record<string, unknown> = { console, setTimeout, clearTimeout, queueMicrotask };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(v.code, ctx);
    const map = ctx.__GF_VENDOR__ as Record<string, Record<string, unknown>>;
    const sa = map['react-native-safe-area-context']!;
    expect(map['react-native']!.SafeAreaView).toBe(sa.SafeAreaView);
    const R = map.react as { createElement: (...a: unknown[]) => unknown };
    expect(typeof R.createElement).toBe('function');
    // every name the facade exports exists at runtime
    for (const n of ['SafeAreaProvider', 'SafeAreaView', 'useSafeAreaInsets', 'useSafeAreaFrame', 'SafeAreaInsetsContext', 'SafeAreaFrameContext']) expect(sa[n], n).toBeDefined();
  });
});
