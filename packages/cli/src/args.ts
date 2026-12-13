/** A tiny argument parser: no dependency, no surprises. `--key value`, `--key=value`, `--flag`, `-h`. */
export interface Parsed {
  command: string | null;
  positionals: string[];
  flags: Map<string, string | true>;
}

const SHORT: Record<string, string> = { h: 'help', v: 'version', j: 'json' };
/** flags that take a value; every other flag is a switch */
export const VALUE_FLAGS = new Set(['server', 'token', 'kind', 'tail', 'dir', 'expires', 'project', 'client']);

export function parseArgs(argv: string[]): Parsed {
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--') { rest.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
      if (eq >= 0) flags.set(name, a.slice(eq + 1));
      else if (VALUE_FLAGS.has(name) && i + 1 < argv.length && !argv[i + 1]!.startsWith('--')) flags.set(name, argv[++i]!);
      else flags.set(name, true);
    } else if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) flags.set(SHORT[ch] ?? ch, true);
    } else rest.push(a);
  }
  return { command: rest[0] ?? null, positionals: rest.slice(1), flags };
}

export const flagStr = (p: Parsed, n: string): string | undefined => {
  const v = p.flags.get(n);
  return typeof v === 'string' ? v : undefined;
};
export const flagOn = (p: Parsed, n: string): boolean => p.flags.get(n) !== undefined && p.flags.get(n) !== 'false';
