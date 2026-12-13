'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '@/components/ui';
import { api } from '@/lib/api';

/** No marketing page: the root sends you to the place your task starts. */
export default function Home() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.me().then((u) => router.replace(u ? '/projects' : '/login')).catch(() => setFailed(true));
  }, [router]);
  return (
    <main className="mx-auto max-w-[36rem] p-6">
      {failed ? <>
        <Notice tone="error">Could not reach Gayflo. Check your connection and try again.</Notice>
        <Button className="mt-4" onClick={() => window.location.reload()}>Try again</Button>
      </> : <p role="status" className="text-ink-3">Loading…</p>}
    </main>
  );
}
