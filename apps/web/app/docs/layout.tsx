import Link from 'next/link';
import { loadMetas } from '@gayflo/docs';
import { PageHeader } from '@/components/PageHeader';
import { DocsNav } from './DocsNav';

export const metadata = { title: 'Gayflo documentation', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const pages = loadMetas();
  return (
    <div className="mx-auto max-w-[70rem] px-4 py-3 sm:px-6 sm:py-8">
      <PageHeader>
        <Link href="/projects">Projects</Link>
        <Link href="/docs">Docs</Link>
      </PageHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 pb-8 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-8 md:pt-8">
        <DocsNav pages={pages.filter((p) => p.slug !== 'index').map(({ slug, title }) => ({ slug, title }))} />
        <main id="main" className="min-w-0 [overflow-wrap:anywhere]">{children}</main>
      </div>
    </div>
  );
}
