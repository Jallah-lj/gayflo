/**
 * Writes the CLI reference into packages/docs/content/cli.md, between the generated markers, from the CLI's own help text.
 *   npm run gen:cli-ref          rewrite the page
 *   npm run gen:cli-ref -- --check   fail if the page is out of date (the docs test does the same)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cliReferenceMarkdown } from '@gayflo/cli';
import { GENERATED_BEGIN, GENERATED_END } from '@gayflo/docs';

const file = join(process.cwd(), 'packages/docs/content/cli.md');
const current = readFileSync(file, 'utf8');
const a = current.indexOf(GENERATED_BEGIN);
const b = current.indexOf(GENERATED_END);
if (a < 0 || b < a) throw new Error('cli.md has no generated markers');
const newline = current.includes('\r\n') ? '\r\n' : '\n';
const generated = ('\n\n' + cliReferenceMarkdown() + '\n').replace(/\r?\n/g, newline);
const next = current.slice(0, a + GENERATED_BEGIN.length) + generated + current.slice(b);
if (process.argv.includes('--check')) {
  if (next !== current) { console.error('packages/docs/content/cli.md is out of date. Run: npm run gen:cli-ref'); process.exit(1); }
  console.log('cli.md matches the CLI.');
} else {
  writeFileSync(file, next);
  console.log('cli.md updated.');
}
