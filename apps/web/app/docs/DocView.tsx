import Link from 'next/link';
import type { DocMeta, DocPage } from '@gayflo/docs';

const RESULT: Record<string, { label: string; tone: string }> = {
  pass: { label: 'Passed', tone: 'text-ok' },
  partial: { label: 'Partly checked', tone: 'text-warn' },
  'not-run': { label: 'Not run on a real device', tone: 'text-signal' },
};

export function DocView({ page, prev, next }: { page: DocPage; prev?: DocMeta; next?: DocMeta }) {
  const v = page.verified;
  const r = RESULT[v.result]!;
  const toc = page.headings.filter((h) => h.depth === 2);
  return (
    <article>
      <h1 className="font-serif text-h1 text-ink">{page.title}</h1>
      <p className="mt-2 max-w-[60ch] text-lead text-ink-2">{page.summary}</p>
      {toc.length > 2 && (
        <nav aria-label="On this page" className="mt-6 border-y py-3 text-ui">
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {toc.map((h) => <li key={h.id}><a href={`#${h.id}`} className="text-ink-2 underline underline-offset-4 hover:text-ink">{h.text}</a></li>)}
          </ul>
        </nav>
      )}
      <div className="doc mt-8" dangerouslySetInnerHTML={{ __html: page.html }} />
      <aside aria-label="Verified" className="mt-12 border p-4 text-ui" data-testid="verified">
        <p className="font-medium text-ink">Verified on version {v.version}, {v.date}</p>
        <p className="mt-1"><span className={`font-medium ${r.tone}`}>{r.label}.</span> By {v.by}.</p>
        <p className="mt-1 text-ink-2">{v.note}</p>
      </aside>
      {(prev || next) && (
        <nav aria-label="Previous and next page" className="mt-8 flex flex-col justify-between gap-4 border-t pt-4 text-ui sm:flex-row">
          {prev ? <Link href={`/docs/${prev.slug}`} className="underline underline-offset-4">&larr; {prev.title}</Link> : null}
          {next ? <Link href={`/docs/${next.slug}`} className="self-end text-right underline underline-offset-4">{next.title} &rarr;</Link> : <span />}
        </nav>
      )}
    </article>
  );
}
