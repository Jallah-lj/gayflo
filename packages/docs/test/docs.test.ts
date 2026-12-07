import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERATED_BEGIN, GENERATED_END, REQUIRED_KEYS, contentDir, loadMetas, loadPage, rawPage, renderMarkdown, slugify, splitFrontMatter } from '../src/index.ts';
import { cliReferenceMarkdown } from '../../cli/src/index.ts';
import { statusLabel } from '../../vscode/src/logic.ts';

const metas = loadMetas();
const pages = metas.map((m) => loadPage(m.slug)!);

describe('the docs pages (RF-24, RF-25)', () => {
  it('has every page the requirement names', () => {
    expect(metas.map((m) => m.slug)).toEqual(['index', 'quickstart', 'iphone', 'android', 'ai-assistants', 'vscode', 'cli', 'limits', 'troubleshooting']);
  });
  it('every page has all the front matter keys, a title and a stamp (RF-25)', () => {
    for (const f of readdirSync(contentDir()).filter((x) => x.endsWith('.md'))) {
      const { data } = splitFrontMatter(readFileSync(join(contentDir(), f), 'utf8'));
      for (const k of REQUIRED_KEYS) expect(data[k], `${f} ${k}`).toBeTruthy();
    }
    for (const m of metas) {
      expect(m.verified.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(m.verified.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(['pass', 'partial', 'not-run']).toContain(m.verified.result);
    }
  });
  it('a page never says "passed" without a person other than the author', () => {
    for (const m of metas) if (m.verified.result === 'pass') expect(m.verified.by, m.slug).not.toMatch(/author/i);
  });
  it('orders are unique and slugs are plain', () => {
    expect(new Set(metas.map((m) => m.order)).size).toBe(metas.length);
    for (const m of metas) expect(m.slug).toMatch(/^[a-z0-9-]+$/);
  });
  it('every claim id is used on exactly one page', () => {
    const seen = new Map<string, string>();
    for (const m of metas) for (const c of m.claims) {
      if (c === 'IX-1' || /^PH-/.test(c)) continue; // PH-* are shared by the iPhone and Android pages on purpose
      expect(seen.get(c), `${c} is on ${seen.get(c)} and ${m.slug}`).toBeUndefined();
      seen.set(c, m.slug);
    }
  });
  it('every internal link points at a page and a heading that exist', () => {
    const slugs = new Set(metas.map((m) => m.slug));
    for (const p of pages) {
      const base = p.markdown.replace(/```[\s\S]*?```/g, '');
      for (const m of base.matchAll(/\]\((\/docs[^)\s]*|#[^)\s]*)\)/g)) {
        const [path, hash] = m[1]!.split('#');
        const slug = path === '' ? p.slug : path === '/docs' ? 'index' : path!.replace(/^\/docs\//, '');
        expect(slugs.has(slug), `${p.slug} links to missing page ${m[1]}`).toBe(true);
        if (hash) expect(loadPage(slug)!.html, `${p.slug} links to missing heading ${m[1]}`).toContain(`id="${hash}"`);
      }
    }
  });
  it('the heading other pages and the web app depend on exists', () => {
    expect(loadPage('troubleshooting')!.html).toContain('id="the-phone-cannot-open-the-link"');
  });
  it('page text has no leftover to-do markers or emoji', () => {
    for (const p of pages) {
      expect(p.markdown, p.slug).not.toMatch(/\b(TODO|TBD|FIXME|lorem)\b/i);
      expect(p.markdown, p.slug).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});

describe('the Markdown renderer is safe', () => {
  it('shows raw HTML as text and never runs it', () => {
    const { html } = renderMarkdown('hello <script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n');
    expect(html).not.toMatch(/<script|<img/);
    expect(html).toContain('&lt;script&gt;');
  });
  it('refuses javascript: and data: links and marks external ones', () => {
    const { html } = renderMarkdown('[a](javascript:alert(1)) [b](data:text/html,x) [c](https://example.com) [d](/docs/cli)');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text');
    expect(html).toContain('rel="noreferrer noopener"');
    expect(html).toContain('href="/docs/cli"');
  });
  it('escapes code, and numbers repeated headings', () => {
    const { html, headings } = renderMarkdown('## Same\n\n## Same\n\n```bash\necho "<b>" && x\n```\n');
    expect(html).toContain('echo "&lt;b&gt;" &amp;&amp; x');
    expect(headings.map((h) => h.id)).toEqual(['same', 'same-1']);
  });
  it('slugifies the way the links in the pages expect', () => {
    expect(slugify('1. Start LAN mode on the computer')).toBe('1-start-lan-mode-on-the-computer');
    expect(slugify('What your code may import')).toBe('what-your-code-may-import');
  });
  it('loadPage refuses a path-like slug', () => {
    expect(loadPage('../../package')).toBeNull();
    expect(loadPage('nope')).toBeNull();
  });
});

describe('the CLI reference is generated (RF-26)', () => {
  it('the page holds exactly what the program produces: this is the diff test', () => {
    const { body } = rawPage('cli');
    const a = body.indexOf(GENERATED_BEGIN);
    const b = body.indexOf(GENERATED_END);
    expect(a).toBeGreaterThan(0);
    expect(body.slice(a + GENERATED_BEGIN.length, b)).toBe('\n\n' + cliReferenceMarkdown() + '\n');
  });
  it('covers every command in the help', () => {
    const md = cliReferenceMarkdown();
    for (const c of ['login', 'init', 'link', 'dev', 'logs', 'open', 'mcp', 'token', 'logout']) expect(md).toContain(`## gayflo ${c}`);
  });
  it('the marker lines are invisible in the rendered page', () => {
    const html = loadPage('cli')!.html;
    expect(html).not.toContain('generated:begin');
  });
  it('content folder exists where the app looks for it', () => {
    expect(existsSync(join(contentDir(), 'cli.md'))).toBe(true);
  });
});

describe('the VS Code page quotes what the extension really shows', () => {
  const manifest = JSON.parse(readFileSync(join(contentDir(), '../../vscode/manifest.json'), 'utf8')) as { contributes: { commands: { title: string }[]; configuration: { properties: Record<string, { default: unknown }> } } };
  const shown = new Set([
    ...manifest.contributes.commands.map((c) => c.title),
    ...['ok', 'building', 'none', 'timeout'].map((st) => statusLabel(st, []).text),
    statusLabel('error', [{ severity: 'error' } as never]).text,
  ]);
  it('every **Gayflo: ...** name on the page exists as a command title or a status bar text', () => {
    const names = [...rawPage('vscode').body.matchAll(/\*\*(Gayflo: [^*]+)\*\*/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(5);
    for (const n of names) expect(shown.has(n), n).toBe(true);
  });
  it('the settings table matches the extension defaults', () => {
    const props = manifest.contributes.configuration.properties;
    expect(props['gayflo.pushOnSave']!.default).toBe(true);
    expect(props['gayflo.server']!.default).toBe('');
  });
});
