/**
 * npm run verify:docs: the checks that need no browser (the browser walk is `npm run docs-walk`).
 *   1. every internal link between pages and to app routes resolves (pages, headings, and the routes under apps/web/app)
 *   2. every external link is well formed (they are NOT fetched: CI must not depend on other people's servers)
 *   3. every code block is checked: `bash` blocks are parsed and each `gayflo <command> --flag` must exist in the real
 *      CLI help; `npm run <script>` must exist in package.json; `json` blocks must parse; and the safe ones are RUN
 *      (`gayflo --version`, `gayflo <command> --help`, `npm run gayflo -- --version`, `node --version`)
 *   4. the claims table matches the pages: no unknown ids, no page missing from its rows, evidence files exist
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadMetas, loadPage, rawPage } from '@gayflo/docs';
import { COMMAND_HELP, HELP } from '@gayflo/cli';

const root = process.cwd();
const problems: string[] = [];
const bad = (m: string) => problems.push(m);
const metas = loadMetas();
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

/* 1 + 2: links */
const routes = ['/login', '/projects', '/connect', '/docs'];
let links = 0;
for (const m of metas) {
  const page = loadPage(m.slug)!;
  const md = page.markdown.replace(/```[\s\S]*?```/g, '');
  for (const l of md.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const href = l[1]!;
    links++;
    if (/^https?:\/\//.test(href)) { try { new URL(href); } catch { bad(`${m.slug}: malformed link ${href}`); } continue; }
    const [path, hash] = href.split('#');
    const slug = path === '' ? m.slug : path === '/docs' ? 'index' : path!.startsWith('/docs/') ? path!.slice(6) : null;
    if (slug === null) { if (!routes.includes(path!)) bad(`${m.slug}: link ${href} is not a page or a known app route`); continue; }
    const target = loadPage(slug);
    if (!target) { bad(`${m.slug}: link ${href} points at a page that does not exist`); continue; }
    if (hash && !target.html.includes(`id="${hash}"`)) bad(`${m.slug}: link ${href} points at a heading that does not exist`);
  }
}

/* 3: code blocks */
const commandNames = Object.keys(COMMAND_HELP);
const flagsOf = (cmd: string) => new Set([...(COMMAND_HELP[cmd] ?? '').matchAll(/--[a-z][a-z-]*/g)].map((x) => x[0]));
const globalFlags = new Set([...HELP.matchAll(/--[a-z][a-z-]*/g)].map((x) => x[0]));
const ran = new Set<string>();
let blocks = 0;
for (const m of metas) {
  const raw = rawPage(m.slug).body;
  const begin = raw.indexOf('[//]: # (generated:begin)');
  const end = raw.indexOf('[//]: # (generated:end)');
  const body = begin >= 0 ? raw.slice(0, begin) + raw.slice(end) : raw; // the generated block is checked by the diff test instead
  for (const b of body.matchAll(/```([a-z]*)\n([\s\S]*?)```/g)) {
    blocks++;
    const [, lang, code] = b as unknown as [string, string, string];
    if (lang === 'json') { try { JSON.parse(code); } catch { bad(`${m.slug}: a json block does not parse`); } }
    if (lang !== 'bash') continue;
    for (const line of code.split('\n').map((x) => x.trim()).filter(Boolean)) {
      const words = line.replace(/^\w+=\S+\s+/, '').split(/\s+/);
      if (words[0] === 'npm' && words[1] === 'run') {
        if (!pkg.scripts[words[2]!]) bad(`${m.slug}: "${line}" uses npm script "${words[2]}" that does not exist`);
        if (words[2] === 'gayflo') words.splice(0, 4, 'gayflo'); // npm run gayflo -- <args> is the same as gayflo <args>
      }
      if (words[0] === 'gayflo') {
        const cmd = words[1];
        if (cmd && !cmd.startsWith('-') && !commandNames.includes(cmd)) bad(`${m.slug}: "${line}" uses a gayflo command that does not exist`);
        for (const w of words.slice(2)) if (w.startsWith('--') && !flagsOf(cmd ?? '').has(w) && !globalFlags.has(w)) bad(`${m.slug}: "${line}" uses ${w}, which "gayflo ${cmd}" does not have`);
      }
      if (words[0] === 'npm' && words[1] === 'run' && words[2] === 'dev') for (const w of words.slice(4)) if (w.startsWith('--') && !['--lan', '--lan-host'].includes(w)) bad(`${m.slug}: "${line}" uses ${w}, which the dev script does not have`);
      // run the harmless ones, once each
      const safe = line === 'gayflo --version' ? ['node', 'packages/cli/bin/gayflo.mjs', '--version'] : line === 'npm run gayflo -- --version' ? ['node', 'packages/cli/bin/gayflo.mjs', '--version'] : line === 'node --version' ? ['node', '--version'] : null;
      if (safe && !ran.has(line)) {
        ran.add(line);
        try { const o = execFileSync(safe[0]!, safe.slice(1), { cwd: root, encoding: 'utf8' }).trim(); if (!/^v?\d+\.\d+\.\d+$/.test(o)) bad(`${m.slug}: "${line}" printed "${o}"`); } catch (e) { bad(`${m.slug}: "${line}" failed: ${(e as Error).message.split('\n')[0]}`); }
      }
    }
  }
}
for (const cmd of commandNames) {
  try { const o = execFileSync('node', ['packages/cli/bin/gayflo.mjs', cmd, '--help'], { cwd: root, encoding: 'utf8' }); if (!o.includes(`gayflo ${cmd}`)) bad(`gayflo ${cmd} --help does not mention the command`); ran.add(`gayflo ${cmd} --help`); } catch (e) { bad(`gayflo ${cmd} --help failed: ${(e as Error).message.split('\n')[0]}`); }
}

/* 4: claims table */
const table = readFileSync(join(root, 'docs/phase-4/claims.md'), 'utf8');
const rows = [...table.matchAll(/^\| ([A-Z]{2}-\d+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)].map((r) => ({ id: r[1]!, pages: r[2]!.split(',').map((x) => x.trim()), claim: r[3]!.trim(), evidence: r[4]!, status: r[5]!.trim().replace(/`/g, '') }));
const byId = new Map(rows.map((r) => [r.id, r]));
if (byId.size !== rows.length) bad('claims.md: an id appears twice');
const allowed = ['ran', 'unit', 'seen', 'read', 'NOT VERIFIED'];
for (const r of rows) {
  if (!allowed.includes(r.status)) bad(`claims.md: ${r.id} has status "${r.status}"`);
  if (r.status === 'NOT VERIFIED' && !/none/.test(r.evidence)) bad(`claims.md: ${r.id} is NOT VERIFIED but lists evidence`);
  if (r.status !== 'NOT VERIFIED') {
    const files = [...r.evidence.matchAll(/`([^`]+)`/g)].map((x) => x[1]!.replace(/ \(.*$/, '')).filter((x) => /[/.]/.test(x) && !x.startsWith('http'));
    if (!files.length) bad(`claims.md: ${r.id} has no evidence file`);
    for (const f of files) if (!existsSync(join(root, f))) bad(`claims.md: ${r.id} cites ${f}, which does not exist`);
  }
  for (const p of r.pages) if (!metas.some((m) => m.slug === p)) bad(`claims.md: ${r.id} names unknown page ${p}`);
}
const stats: Record<string, number> = {};
for (const m of metas) {
  for (const c of m.claims) {
    const r = byId.get(c);
    if (!r) { bad(`${m.slug}: claim ${c} is not in docs/phase-4/claims.md`); continue; }
    if (!r.pages.includes(m.slug)) bad(`${m.slug}: claim ${c} is listed in claims.md for ${r.pages.join(', ')}, not ${m.slug}`);
    stats[r.status] = (stats[r.status] ?? 0) + 1;
  }
  // a page may not claim a better result than its evidence
  const unverified = m.claims.filter((c) => byId.get(c)?.status === 'NOT VERIFIED');
  if (unverified.length && m.verified.result === 'pass') bad(`${m.slug}: stamped "pass" but ${unverified.join(', ')} are NOT VERIFIED`);
  if (unverified.length && m.verified.result === 'partial') bad(`${m.slug}: stamped "partial" but ${unverified.join(', ')} are NOT VERIFIED (use "not-run")`);
}
for (const r of rows) if (!metas.some((m) => m.claims.includes(r.id))) bad(`claims.md: ${r.id} is not used by any page`);

if (problems.length) { console.error(`verify:docs found ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
console.log(`verify:docs: ${metas.length} pages, ${links} links, ${blocks} code blocks, ${ran.size} commands run, ${rows.length} claims (${Object.entries(stats).map(([k, v]) => `${k} ${v}`).join(', ')})`);
