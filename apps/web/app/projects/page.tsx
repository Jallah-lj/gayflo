'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, api, type ProjectRow, type TemplateRow } from '@/lib/api';
import { Button, Field, Notice, Wordmark, relTime } from '@/components/ui';

const NAME_RE = /^[a-z0-9][a-z0-9-]{1,38}$/;

function BuildCell({ b }: { b: ProjectRow['build'] }) {
  const map: Record<string, { label: string; tone: string }> = {
    ok: { label: 'Published', tone: 'text-ok' },
    error: { label: 'Failed', tone: 'text-signal' },
    timeout: { label: 'Timed out', tone: 'text-signal' },
    building: { label: 'Building', tone: 'text-warn' },
    queued: { label: 'Queued', tone: 'text-warn' },
    none: { label: 'Not built', tone: 'text-ink-3' },
  };
  const m = map[b.status] ?? { label: b.status, tone: 'text-ink-3' };
  return <span className={`font-medium ${m.tone}`}>{m.label}</span>;
}

export default function Projects() {
  const router = useRouter();
  const [me, setMe] = useState<{ email: string } | null>(null);
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('blank');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const refresh = useCallback(() => api.projects().then(setRows), []);

  useEffect(() => {
    api.me().then((u) => {
      if (!u) return router.replace('/login');
      setMe(u);
      void refresh();
      void api.templates().then(setTemplates);
    });
  }, [router, refresh]);

  // Builds finish after the list loads; refresh while anything is in flight.
  useEffect(() => {
    if (!rows?.some((r) => r.build.status === 'building' || r.build.status === 'queued')) return;
    const t = setTimeout(() => void refresh(), 1000);
    return () => clearTimeout(t);
  }, [rows, refresh]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!NAME_RE.test(name)) return setError('Use 2 to 39 lowercase letters, digits or dashes, starting with a letter or digit.');
    try {
      const p = await api.createProject(name, template);
      router.push(`/projects/${p.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the project.');
    }
  }

  async function signOut() {
    await api.logout();
    router.replace('/login');
  }

  if (!me || !rows) return <p className="p-6 text-ink-3">Loading…</p>;

  return (
    <div className="mx-auto max-w-[60rem] px-6 py-8">
      <header className="flex items-center justify-between gap-4 border-b pb-4">
        <Wordmark />
        <div className="flex items-center gap-4 text-ui text-ink-2">
          <Link href="/connect" className="underline underline-offset-4">Connect tools</Link>
          <Link href="/docs" className="underline underline-offset-4">Docs</Link>
          <span className="font-mono">{me.email}</span>
          <Button variant="quiet" onClick={signOut}>
            Sign out
          </Button>
        </div>
      </header>

      <div className="flex items-end justify-between gap-4 py-8">
        <h1 className="font-serif text-h1 text-ink">Projects</h1>
        {!creating && (
          <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
            New project
          </Button>
        )}
      </div>

      {creating && (
        <form onSubmit={create} className="mb-8 flex flex-col gap-6 border p-6" aria-label="New project">
          <Field id="name" label="Project name" hint="Lowercase letters, digits and dashes. This is also the name the command line will use." autoFocus value={name} onChange={(e) => setName(e.target.value.toLowerCase())} error={error} />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-ui font-medium">Start from</legend>
            {templates.map((t) => (
              <label key={t.id} className={`flex cursor-pointer items-start gap-3 border p-3 ${template === t.id ? 'border-ink' : ''}`}>
                <input type="radio" name="template" value={t.id} checked={template === t.id} onChange={() => setTemplate(t.id)} className="mt-1" />
                <span>
                  <span className="block font-medium text-ink">{t.title}</span>
                  <span className="block text-ui text-ink-2">{t.blurb}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <Button variant="primary" size="lg" type="submit">
              Create and open
            </Button>
            <Button size="lg" onClick={() => { setCreating(false); setError(null); }}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {rows.length === 0 ? (
        !creating && (
          <div className="border p-6">
            <p className="font-serif text-h2 text-ink">Nothing here yet.</p>
            <p className="mt-2 max-w-[40ch] text-body text-ink-2">Create a project to get an editor, a live preview and a link you can open on your phone.</p>
          </div>
        )
      ) : (
        <table className="w-full text-left text-ui">
          <caption className="sr-only">Your projects</caption>
          <thead>
            <tr className="border-b text-meta uppercase tracking-wide text-ink-3">
              <th scope="col" className="py-2 pr-4 font-medium">Name</th>
              <th scope="col" className="py-2 pr-4 font-medium">Last edit</th>
              <th scope="col" className="py-2 pr-4 font-medium">Build</th>
              <th scope="col" className="py-2 pr-4 font-medium">Sharing</th>
              <th scope="col" className="py-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-b">
                <td className="py-3 pr-4">
                  <Link href={`/projects/${p.id}`} className="font-mono text-body font-medium text-ink underline underline-offset-4">
                    {p.name}
                  </Link>
                </td>
                <td className="py-3 pr-4 text-ink-2">{relTime(p.updatedAt)}</td>
                <td className="py-3 pr-4"><BuildCell b={p.build} /></td>
                <td className="py-3 pr-4 text-ink-2">{p.activeShares ? `${p.activeShares} active link${p.activeShares > 1 ? 's' : ''}` : 'Not shared'}</td>
                <td className="py-3 text-right">
                  {confirmDelete === p.id ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="text-ink-2">Delete {p.name}?</span>
                      <Button variant="primary" onClick={async () => { await api.deleteProject(p.id); setConfirmDelete(null); void refresh(); }}>Delete</Button>
                      <Button onClick={() => setConfirmDelete(null)}>Keep</Button>
                    </span>
                  ) : (
                    <Button variant="quiet" aria-label={`Delete ${p.name}`} onClick={() => setConfirmDelete(p.id)}>Delete</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && !creating && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
