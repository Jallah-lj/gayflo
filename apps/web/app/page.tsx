'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

/** No marketing page: the root sends you to the place your task starts. */
export default function Home() {
  const router = useRouter();
  useEffect(() => {
    api.me().then((u) => router.replace(u ? '/projects' : '/login'));
  }, [router]);
  return <p className="p-6 text-ink-3">Loading…</p>;
}
