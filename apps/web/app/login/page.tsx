'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, api } from '@/lib/api';
import { Button, Field, Notice, Wordmark } from '@/components/ui';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.start(email.trim());
      setDevCode(r.devCode ?? null);
      setStep('code');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : 'Could not start sign-in. Check the email address.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.verify(email.trim(), code.trim());
      router.replace('/projects');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in.');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-full max-w-[28rem] flex-col justify-center gap-6 px-6 py-16">
      <Wordmark />
      <p className="text-ui text-ink-3">New here? <Link href="/docs/quickstart" className="underline underline-offset-4">Read the quickstart</Link>.</p>
      <h1 className="font-serif text-h1 text-ink">Sign in</h1>
      {step === 'email' ? (
        <form onSubmit={start} className="flex flex-col gap-4">
          <p className="text-body text-ink-2">Enter your email. You will be asked for a six-digit code. There is no password.</p>
          <Field id="email" label="Email" type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
          <Button variant="primary" size="lg" type="submit" disabled={busy || !email}>
            Continue
          </Button>
        </form>
      ) : (
        <form onSubmit={verify} className="flex flex-col gap-4">
          <p className="text-body text-ink-2">
            Code requested for <span className="font-mono text-ink">{email}</span>.
          </p>
          {devCode ? (
            <Notice>
              <p className="font-medium text-ink">Development mode: no email is sent.</p>
              <p>
                Your code is <span className="font-mono text-body font-medium text-ink">{devCode}</span>.{' '}
                <button type="button" className="cursor-pointer underline underline-offset-4" onClick={() => setCode(devCode)}>
                  Fill it in
                </button>
              </p>
            </Notice>
          ) : (
            <Notice>If that address is allowed to sign in, a code is on its way. It expires in 10 minutes.</Notice>
          )}
          <Field id="code" label="Six-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={error} />
          <Button variant="primary" size="lg" type="submit" disabled={busy || code.length !== 6}>
            Sign in
          </Button>
          <Button variant="quiet" onClick={() => { setStep('email'); setCode(''); setError(null); }}>
            Use a different email
          </Button>
        </form>
      )}
    </main>
  );
}
