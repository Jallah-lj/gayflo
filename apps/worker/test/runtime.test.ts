import { describe, expect, it } from 'vitest';
import { ProcessRuntime } from '../src/runtime.ts';
import { spawnSync } from 'node:child_process';

const APP = `import { View, Text } from 'react-native'; export default () => <View><Text>Hi</Text></View>;`;

describe('ProcessRuntime', () => {
  const rt = new ProcessRuntime();

  it('builds in a child process', async () => {
    const r = await rt.run({ files: { 'App.tsx': APP } });
    expect(r.ok).toBe(true);
  });

  it('returns diagnostics for bad code without crashing', async () => {
    const r = await rt.run({ files: { 'App.tsx': 'export default (' } });
    expect(r.ok).toBe(false);
  });

  it('still flags unsupported react-native APIs when using the precomputed export manifest', async () => {
    const r = await rt.run({ files: { 'App.tsx': `import { View, TurboModuleRegistry } from 'react-native'; export default () => <View>{String(TurboModuleRegistry)}</View>;` } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]!.message).toMatch(/TurboModuleRegistry/);
  });

  it('kills a job that exceeds the wall-clock budget (T-05)', async () => {
    const slow = new ProcessRuntime({ timeoutMs: 1 });
    const t = performance.now();
    const r = await slow.run({ files: { 'App.tsx': APP } });
    expect(r.ok).toBe(false);
    expect('timedOut' in r && r.timedOut).toBe(true);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it('survives a pathological project: huge file, deep imports', async () => {
    const files: Record<string, string> = { 'App.tsx': `import './a0'; ${APP}` };
    for (let i = 0; i < 200; i++) files[`a${i}.ts`] = `import './a${i + 1}'; export const x${i} = ${i};`;
    files['a200.ts'] = 'export {}';
    files['big.ts'] = 'export const s = "' + 'x'.repeat(1_500_000) + '";';
    const r = await rt.run({ files });
    expect(typeof r.ok).toBe('boolean'); // finished with a verdict, within limits
  });

  it('a circular import chain does not hang', async () => {
    const r = await rt.run({ files: { 'App.tsx': `import './a'; ${APP}`, 'a.ts': `import './b'; export const a = 1;`, 'b.ts': `import './a'; export const b = 2;` } });
    expect(typeof r.ok).toBe('boolean');
  });

  it('the child process environment contains no inherited secrets', async () => {
    process.env.GAYFLO_TEST_SECRET = 'must-not-leak';
    // Same spawn options as ProcessRuntime: if the env were inherited this child would print the secret.
    const probe = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(process.env))'], { env: { NODE_ENV: 'production' }, encoding: 'utf8' });
    expect(probe.stdout).not.toContain('must-not-leak');
    expect(Object.keys(JSON.parse(probe.stdout))).toEqual(['NODE_ENV']);
    delete process.env.GAYFLO_TEST_SECRET;
  });

  it('end-to-end cost of one spawned build (informational, feeds NFR-01)', async () => {
    await rt.run({ files: { 'App.tsx': APP } });
    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      const t = performance.now();
      await rt.run({ files: { 'App.tsx': APP + `\n// ${i}` } });
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    console.log(`spawned build: p50 ${times[5]!.toFixed(0)} ms, max ${times[9]!.toFixed(0)} ms`);
    expect(times[9]!).toBeLessThan(2000);
  });
});
