/**
 * Design-brief guardrails (docs/00-plan/07-design-brief.md), enforced in code:
 *  - no raw hex/rgb colours in components (colours come from tokens in globals.css),
 *  - no gradients, no box shadows, no emoji used as icons in the platform UI,
 *  - Tailwind utilities limited to the token scale (the @theme resets the rest, so an off-scale class silently does nothing).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['apps/web/app', 'apps/web/components', 'apps/web/lib'];
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|css)$/.test(f)) files.push(p);
  }
};
roots.forEach(walk);

const spacing = new Set(['px', '0', '0_5', '1', '2', '3', '4', '6', '8', '12', '16']);
const problems: string[] = [];
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const isTheme = file.endsWith('globals.css');
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const at = (m: string) => problems.push(`${file}:${i + 1}  ${m}`);
    if (!isTheme && /#[0-9a-fA-F]{3,8}\b/.test(line) && !/(fgColor|bgColor)=/.test(line) && !/&#\d/.test(line)) at(`raw hex colour: ${line.trim().slice(0, 80)}`);
    if (/gradient\(/.test(line)) at('gradient is not allowed');
    if (/box-shadow|\bshadow-(sm|md|lg|xl|2xl)\b/.test(line) && !/shadow:\s*initial|--shadow/.test(line)) at('shadow is not allowed');
    if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(line.replace(/[✓✕]/g, ''))) at('emoji/pictograph used as an icon');
    if (!isTheme) {
      for (const m of line.matchAll(/\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-(\d+(?:_\d+)?)\b/g)) {
        if (!spacing.has(m[1]!)) at(`off-scale spacing class "${m[0]}"`);
      }
      if (/\b(?:bg|text|border)-(?:red|blue|green|gray|slate|zinc|purple|violet|indigo|pink|yellow|orange|amber|emerald)-\d{2,3}\b/.test(line)) at('default Tailwind palette colour');
    }
  });
}
if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} design-token problem(s).`);
  process.exit(1);
}
console.log(`design tokens: ${files.length} files clean`);
