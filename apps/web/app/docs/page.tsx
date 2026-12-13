import { loadMetas, loadPage } from '@gayflo/docs';
import { DocView } from './DocView';

export default function DocsIndex() {
  const page = loadPage('index')!;
  const pages = loadMetas().filter((p) => p.slug !== 'index');
  return <DocView page={page} next={pages[0]} />;
}
