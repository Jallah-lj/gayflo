import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from './ui';

export function PageHeader({ email, children }: { email?: string; children: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b pb-3 text-ui text-ink-2 sm:pb-4">
      <Link href="/projects" aria-label="gayflo, all projects"><Wordmark /></Link>
      <nav aria-label="Main" className="ml-auto flex items-center gap-3 whitespace-nowrap sm:gap-4 [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-ink">
        {children}
      </nav>
      {email && <span className="min-w-0 basis-full font-mono text-meta text-ink-3 [overflow-wrap:anywhere] md:basis-auto md:truncate" title={email}>{email}</span>}
    </header>
  );
}
