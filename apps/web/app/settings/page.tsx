'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FILE_LIMITS } from '@gayflo/core';
import { api, type ProjectRow } from '@/lib/api';
import { PageHeader } from '@/components/PageHeader';
import { Button, Notice } from '@/components/ui';

function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Settings() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await api.me();
      if (!me) return router.replace('/login');
      setEmail(me.email);
      setProjects(await api.projects());
      setError(null);
    } catch {
      setError('Could not load account settings. Check your connection and try again.');
    }
  }, [router]);
  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => ({
    bytes: (projects ?? []).reduce((sum, p) => sum + (p.bytesTotal ?? 0), 0),
    shares: (projects ?? []).reduce((sum, p) => sum + p.activeShares, 0),
  }), [projects]);

  async function signOut() {
    await api.logout();
    router.replace('/login');
  }

  if (!email || !projects) return (
    <main className="mx-auto flex min-h-[12rem] max-w-[36rem] flex-col items-start justify-center gap-3 px-6 py-12">
      {error ? <><Notice tone="error">{error}</Notice><Button onClick={() => void load()}>Try again</Button></> : <p role="status" className="text-ink-3">Loading account settings…</p>}
    </main>
  );

  return (
    <div className="mx-auto max-w-[60rem] px-4 py-3 sm:px-6 sm:py-8">
      <PageHeader email={email}>
        <Link href="/projects">Projects</Link>
        <Link href="/connect">Connect tools</Link>
        <Link href="/docs">Docs</Link>
      </PageHeader>
      <main className="[overflow-wrap:anywhere]">
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice><Button className="mt-2" onClick={() => void load()}>Try again</Button></div>}
        <div className="py-6 sm:py-8">
          <h1 className="font-serif text-h1 text-ink">Account settings</h1>
          <p className="mt-2 max-w-[60ch] text-body text-ink-2">A local overview of this Gayflo workspace while you are testing it on your computer.</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="account-heading" className="border p-4 sm:p-6">
            <h2 id="account-heading" className="font-serif text-h2 text-ink">Account</h2>
            <dl className="mt-4 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-3 text-ui">
              <dt className="text-ink-3">Email</dt><dd className="font-mono text-ink">{email}</dd>
              <dt className="text-ink-3">Sign-in</dt><dd className="text-ink-2">Development code shown locally</dd>
              <dt className="text-ink-3">Workspace</dt><dd className="text-ink-2">This computer only</dd>
            </dl>
            <p className="mt-4 border-t pt-3 text-meta text-ink-3">Email delivery, password reset and account deletion are not enabled in this local preview.</p>
            <Button className="mt-4" onClick={() => void signOut()}>Sign out</Button>
          </section>

          <section aria-labelledby="workspace-heading" className="border p-4 sm:p-6">
            <h2 id="workspace-heading" className="font-serif text-h2 text-ink">Workspace</h2>
            <dl className="mt-4 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-3 text-ui">
              <dt className="text-ink-3">Projects</dt><dd className="text-ink">{projects.length}</dd>
              <dt className="text-ink-3">Source files</dt><dd className="text-ink">{bytes(totals.bytes)} of 20 MB per project</dd>
              <dt className="text-ink-3">Share links</dt><dd className="text-ink">{totals.shares} active</dd>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
              <Link href="/projects" className="text-ui text-ink underline underline-offset-4">Manage projects</Link>
              <Link href="/connect" className="text-ui text-ink underline underline-offset-4">Manage tool keys</Link>
            </div>
          </section>
        </div>

        <section aria-labelledby="status-heading" className="mt-4 border p-4 sm:p-6">
          <h2 id="status-heading" className="font-serif text-h2 text-ink">Local testing status</h2>
          <ul className="mt-4 divide-y border-y text-ui">
            <li className="flex flex-wrap justify-between gap-3 py-3"><span>Browser preview and live reload</span><span className="font-medium text-ok">Ready</span></li>
            <li className="flex flex-wrap justify-between gap-3 py-3"><span>Project import and export</span><span className="font-medium text-ok">Ready</span></li>
            <li className="flex flex-wrap justify-between gap-3 py-3"><span>Real iPhone and Android verification</span><span className="font-medium text-warn">Not run</span></li>
            <li className="flex flex-wrap justify-between gap-3 py-3"><span>PNG, JPEG and SVG assets</span><span className="font-medium text-ok">Ready</span></li>
            <li className="flex flex-wrap justify-between gap-3 py-3"><span>Extra npm dependencies and native assets</span><span className="font-medium text-ink-3">Not available yet</span></li>
            <li className="flex flex-wrap justify-between gap-3 py-3"><span>Native app builds and store release</span><span className="font-medium text-ink-3">Not part of local preview</span></li>
          </ul>
          <p className="mt-4 text-meta text-ink-3">File limits: {FILE_LIMITS.maxFiles} files, {bytes(FILE_LIMITS.maxFileBytes)} per file, {bytes(FILE_LIMITS.maxProjectBytes)} per project. See <Link href="/docs/limits" className="underline underline-offset-4">Limits</Link> for supported imports and assets.</p>
        </section>
      </main>
    </div>
  );
}
