import { notFound } from 'next/navigation';
import { loadMetas, loadPage } from '@gayflo/docs';
import { DocView } from '../DocView';

export default async function DocPageRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = slug === 'index' ? null : loadPage(slug);
  if (!page) notFound();
  const pages = loadMetas().filter((p) => p.slug !== 'index');
  const i = pages.findIndex((p) => p.slug === slug);
  return <DocView page={page} prev={pages[i - 1]} next={pages[i + 1]} />;
}
