'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef } from 'react';

export function DocsNav({ pages }: { pages: { slug: string; title: string }[] }) {
  const pathname = usePathname();
  const drawer = useRef<HTMLDetailsElement>(null);
  const links = (
    <ol className="flex flex-col gap-1 text-ui">
      {pages.map(({ slug, title }) => {
        const href = '/docs/' + slug;
        return (
          <li key={slug}>
            <Link href={href} aria-current={pathname === href ? 'page' : undefined}
              onClick={() => { if (drawer.current) drawer.current.open = false; }}
              className="flex min-h-[44px] items-center border-l-2 border-transparent px-3 py-1 text-ink-2 hover:bg-paper-2 aria-[current=page]:border-signal aria-[current=page]:bg-paper-2 aria-[current=page]:font-semibold aria-[current=page]:text-ink lg:min-h-8">
              {title}
            </Link>
          </li>
        );
      })}
    </ol>
  );

  return (
    <nav aria-label="Documentation pages" className="md:sticky md:top-6 md:max-h-[calc(100dvh-3rem)] md:self-start md:overflow-y-auto md:p-1">
      <details ref={drawer} className="border-b pb-1 md:hidden">
        <summary className="cursor-pointer py-3 text-ui font-semibold">Browse documentation</summary>
        {links}
      </details>
      <div className="hidden md:block">{links}</div>
    </nav>
  );
}
