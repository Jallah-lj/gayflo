import Link from 'next/link';
import { loadMetas } from '@gayflo/docs';
import { Wordmark } from '@/components/ui';

export const metadata = { title: 'Gayflo documentation', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const pages = loadMetas();
  return (
    <div className="mx-auto max-w-[70rem] px-6 py-8">
      <header className="flex items-center justify-between gap-4 border-b pb-4">
        <Link href="/projects" aria-label="gayflo, all projects"><Wordmark /></Link>
        <nav className="flex items-center gap-4 text-ui text-ink-2" aria-label="Main">
          <Link href="/projects" className="underline underline-offset-4">Projects</Link>
          <Link href="/docs" className="underline underline-offset-4" aria-current="page">Docs</Link>
        </nav>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 py-8 md:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Documentation pages" className="md:sticky md:top-6 md:self-start">
          <ol className="flex flex-col gap-1 text-ui">
            {pages.filter((p) => p.slug !== 'index').map((p) => (
              <li key={p.slug}>
                <Link href={`/docs/${p.slug}`} className="block py-1 text-ink-2 underline-offset-4 hover:text-ink hover:underline">{p.title}</Link>
              </li>
            ))}
          </ol>
        </nav>
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
