import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked, type Tokens } from 'marked';

export type VerifiedResult = 'pass' | 'partial' | 'not-run';
export interface Verified {
  version: string;
  date: string;
  by: string;
  result: VerifiedResult;
  note: string;
}
export interface Heading { id: string; text: string; depth: number }
export interface DocMeta {
  slug: string;
  title: string;
  summary: string;
  order: number;
  claims: string[];
  verified: Verified;
  /** true when the body between the markers is produced by a generator (see scripts/gen-cli-ref.mts) */
  generated: boolean;
}
export interface DocPage extends DocMeta { markdown: string; html: string; headings: Heading[] }

/** A Markdown link-reference definition: invisible in the rendered page, so nobody has to see the marker. */
export const GENERATED_BEGIN = '[//]: # (generated:begin)';
export const GENERATED_END = '[//]: # (generated:end)';

export const REQUIRED_KEYS = ['title', 'summary', 'order', 'claims', 'verified_version', 'verified_date', 'verified_by', 'verified_result', 'verified_note'] as const;

/** Where the pages live. `next dev` runs from apps/web, tests and scripts from the repo root. */
export function contentDir(): string {
  const env = process.env.GAYFLO_DOCS_DIR;
  if (env) return env;
  const here = process.cwd();
  for (const c of [join(here, 'packages/docs/content'), resolve(here, '../../packages/docs/content'), resolve(dirname(fileURLToPath(import.meta.url)), '../content')]) {
    if (existsSync(c)) return c;
  }
  throw new Error('Cannot find the docs content folder (packages/docs/content).');
}

export function splitFrontMatter(raw: string): { data: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  if (!m) throw new Error('missing front matter');
  const data: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const i = line.indexOf(':');
    if (i < 1) throw new Error(`bad front matter line: ${line}`);
    data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { data, body: raw.slice(m[0].length).replace(/\r\n/g, '\n') };
}

export function slugify(text: string): string {
  return text.toLowerCase().replace(/&[a-z]+;/g, '').replace(/[`*_~]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function parseMeta(slug: string, data: Record<string, string>, body: string): DocMeta {
  for (const k of REQUIRED_KEYS) if (!(k in data)) throw new Error(`${slug}: front matter is missing "${k}"`);
  const result = data.verified_result as VerifiedResult;
  if (!['pass', 'partial', 'not-run'].includes(result)) throw new Error(`${slug}: verified_result must be pass, partial or not-run`);
  const order = Number(data.order);
  if (!Number.isInteger(order)) throw new Error(`${slug}: order must be a whole number`);
  return {
    slug, title: data.title!, summary: data.summary!, order,
    claims: data.claims!.split(',').map((s) => s.trim()).filter(Boolean),
    verified: { version: data.verified_version!, date: data.verified_date!, by: data.verified_by!, result, note: data.verified_note! },
    generated: body.includes(GENERATED_BEGIN),
  };
}

/** Our pages contain no raw HTML; anything that looks like it is shown as text, never run. */
function makeMarked(headings: Heading[]): Marked {
  const used = new Map<string, number>();
  const m = new Marked({ gfm: true, breaks: false });
  m.use({
    renderer: {
      heading(this: any, { tokens, depth, text }: Tokens.Heading) {
        const base = slugify(text) || 'section';
        const n = used.get(base) ?? 0;
        used.set(base, n + 1);
        const id = n ? `${base}-${n}` : base;
        if (depth === 2 || depth === 3) headings.push({ id, text: text.replace(/[`*_]/g, ''), depth });
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      html({ text }: Tokens.HTML | Tokens.Tag) {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      },
      link(this: any, { href, title, tokens }: Tokens.Link) {
        const external = /^https?:\/\//.test(href);
        const t = title ? ` title="${title.replace(/"/g, '&quot;')}"` : '';
        const safe = /^(https?:|\/|#|mailto:)/.test(href) ? href : '#';
        return `<a href="${safe.replace(/"/g, '&quot;')}"${t}${external ? ' rel="noreferrer noopener"' : ''}>${this.parser.parseInline(tokens)}</a>`;
      },
      code({ text, lang }: Tokens.Code) {
        const l = (lang ?? '').split(/\s+/)[0] ?? '';
        const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const label = l ? `<span class="doc-code-lang">${l}</span>` : '';
        return `<div class="doc-code">${label}<pre tabindex="0"><code>${esc}</code></pre></div>\n`;
      },
    },
  });
  return m;
}

export function renderMarkdown(body: string): { html: string; headings: Heading[] } {
  const headings: Heading[] = [];
  const html = makeMarked(headings).parse(body, { async: false }) as string;
  // Tables scroll horizontally on narrow screens. Give keyboard users a way to reach them.
  return { html: html.replaceAll('<table>', '<table tabindex="0">'), headings };
}

export function loadMetas(dir = contentDir()): DocMeta[] {
  const metas = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const slug = f.replace(/\.md$/, '');
    const { data, body } = splitFrontMatter(readFileSync(join(dir, f), 'utf8'));
    return parseMeta(slug, data, body);
  });
  return metas.sort((a, b) => a.order - b.order);
}

export function loadPage(slug: string, dir = contentDir()): DocPage | null {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const file = join(dir, `${slug}.md`);
  if (!existsSync(file)) return null;
  const { data, body } = splitFrontMatter(readFileSync(file, 'utf8'));
  const meta = parseMeta(slug, data, body);
  const { html, headings } = renderMarkdown(body);
  return { ...meta, markdown: body, html, headings };
}

export function rawPage(slug: string, dir = contentDir()): { data: Record<string, string>; body: string } {
  return splitFrontMatter(readFileSync(join(dir, `${slug}.md`), 'utf8'));
}
