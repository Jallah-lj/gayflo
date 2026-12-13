'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SCOPES, SCOPE_INFO, SCOPE_PRESETS, TOKEN, type Scope } from '@gayflo/core';
import { ApiError, api, type ActivityRow, type ProjectRow, type TokenRow } from '@/lib/api';
import { PageHeader } from '@/components/PageHeader';
import { Button, Field, Notice, ProofMark, Select, relTime } from '@/components/ui';

type PresetId = keyof typeof SCOPE_PRESETS | 'custom';
const EXPIRY = [{ days: 1, label: '1 day' }, { days: 7, label: '7 days (recommended)' }, { days: 30, label: '30 days' }, { days: TOKEN.maxDays, label: `${TOKEN.maxDays} days` }];

const statusTone = (s: TokenRow['status']) => (s === 'active' ? 'text-ok' : 'text-ink-3');
const PRESET_HELP: Record<Exclude<PresetId, 'custom'>, string> = {
  reviewer: 'Read project files and app logs. This key cannot edit files or publish links.',
  editor: 'Read and edit files, rebuild previews, and read app logs. Share links stay off.',
  'editor-sharing': 'Everything in Editor, plus permission to create public share links.',
};

export default function Connect() {
  const router = useRouter();
  const [me, setMe] = useState<{ email: string } | null>(null);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [activity, setActivity] = useState<ActivityRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<{ value: string; name: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [t, a] = await Promise.all([api.tokens(), api.activity({ limit: 50 })]);
      setTokens(t);
      setActivity(a);
      setLoadError(null);
    } catch {
      setLoadError('Could not refresh keys and activity. Check your connection and try again.');
    }
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const user = await api.me();
      if (!user) return router.replace('/login');
      setMe(user);
      setProjects(await api.projects());
      await refresh();
    } catch {
      setLoadError('Could not load your account and projects. Check your connection and try again.');
    }
  }, [router, refresh]);
  useEffect(() => { void load(); }, [load]);

  if (!me || !tokens) return (
    <main className="mx-auto flex min-h-[12rem] max-w-[36rem] flex-col items-start justify-center gap-3 px-6 py-12">
      {loadError ? (
        <>
          <Notice tone="error">{loadError}</Notice>
          <Button onClick={() => void load()}>Try again</Button>
        </>
      ) : <p role="status" className="text-ink-3">Loading Connect tools…</p>}
    </main>
  );
  const active = tokens.filter((t) => t.status === 'active');

  return (
    <div className="mx-auto max-w-[60rem] px-4 py-3 sm:px-6 sm:py-8">
      <PageHeader email={me.email}>
        <Link href="/projects">Projects</Link>
        <Link href="/settings">Settings</Link>
        <Link href="/docs">Docs</Link>
        <Link href="/docs/ai-assistants">Help</Link>
      </PageHeader>
      <main className="[overflow-wrap:anywhere]">
        {loadError && (
          <div className="mt-4">
            <Notice tone="error">{loadError}</Notice>
            <Button className="mt-2" onClick={() => void refresh()}>Try again</Button>
          </div>
        )}

        <div className="py-6 sm:py-8">
          <h1 className="font-serif text-h1 text-ink">Connect tools</h1>
          <p className="mt-2 max-w-[60ch] text-body text-ink-2">
            Give an AI assistant, the command line or VS Code its own key to your projects. Each key can only do what you tick, only on the projects you pick, and you can switch it off at any time.
          </p>
        </div>

        {secret && <SecretReveal secret={secret} onDone={() => setSecret(null)} />}

        <section aria-labelledby="tokens-h" className="mb-12">
          <div className="flex items-end justify-between gap-4 pb-4">
            <h2 id="tokens-h" className="font-serif text-h2 text-ink">Keys</h2>
            {!creating && !secret && <Button variant="primary" size="lg" onClick={() => setCreating(true)}>New key</Button>}
          </div>

          {creating && (
            <TokenForm
              projects={projects}
              onCancel={() => setCreating(false)}
              onCreated={(value, name) => { setCreating(false); setSecret({ value, name }); void refresh(); }}
            />
          )}

          {tokens.length === 0 ? (
            !creating && <div className="border p-6"><p className="font-serif text-h2 text-ink">No keys yet.</p><p className="mt-2 max-w-[48ch] text-body text-ink-2">Create one to let a tool work on a project. You will see the key once; copy it somewhere safe or paste it into the tool straight away.</p></div>
          ) : (
            <>
              <section className="grid grid-cols-1 gap-3 md:hidden" aria-label="Your API keys">
                {tokens.map((t) => <TokenCard key={t.id} t={t} onRevoked={refresh} />)}
              </section>
              <table className="hidden w-full text-left text-ui md:table">
                <caption className="sr-only">Your API keys</caption>
                <thead>
                  <tr className="border-b text-meta uppercase tracking-wide text-ink-3">
                    <th scope="col" className="py-2 pr-4 font-medium">Name</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Can do</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Projects</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                    <th scope="col" className="py-2"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {tokens.map((t) => <TokenLine key={t.id} t={t} onRevoked={refresh} />)}
                </tbody>
              </table>
            </>
          )}
          {active.length > 0 && <p className="mt-2 text-meta text-ink-3">{active.length} of {TOKEN.maxActivePerUser} active keys.</p>}
        </section>

        <Setup />

        <section aria-labelledby="activity-h" className="mb-12">
          <div className="flex flex-col items-start justify-between gap-4 pb-4 sm:flex-row sm:items-end">
            <div>
              <h2 id="activity-h" className="font-serif text-h2 text-ink">What your tools did</h2>
              <p className="mt-1 text-ui text-ink-2">Every change a key makes is listed here. Undo restores the file as it was, unless someone has edited it since.</p>
            </div>
            <Button onClick={() => void refresh()}>Refresh</Button>
          </div>
          <ActivityList rows={activity ?? []} onChanged={refresh} />
        </section>
      </main>
    </div>
  );
}

function TokenLine({ t, onRevoked }: { t: TokenRow; onRevoked(): void }) {
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const can = t.scopes.map((s) => SCOPE_INFO[s as Scope]?.title ?? s);
  return (
    <tr className="border-b align-top">
      <td className="py-3 pr-4">
        <span className="block font-medium text-ink">{t.name}</span>
        <span className="block font-mono text-meta text-ink-3">{t.prefix}…</span>
      </td>
      <td className="py-3 pr-4 text-ink-2">{can.join(', ')}</td>
      <td className="py-3 pr-4 text-ink-2">{t.allProjects ? 'All projects' : t.projects.length ? t.projects.map((p) => p.name).join(', ') : 'None left'}</td>
      <td className="py-3 pr-4">
        <span className={`font-medium ${statusTone(t.status)}`}>{t.status === 'active' ? `Active until ${new Date(t.expiresAt).toLocaleDateString('en-GB')}` : t.status === 'expired' ? 'Expired' : 'Revoked'}</span>
        <span className="block text-meta text-ink-3">{t.lastUsedAt ? `Last used ${relTime(t.lastUsedAt)}` : 'Never used'}</span>
      </td>
      <td className="py-3 text-right">
        {t.status !== 'active' ? null : confirm ? (
          <span className="inline-flex items-center gap-2">
            <span className="text-ink-2">Switch off {t.name}?</span>
            <Button variant="primary" onClick={async () => { try { await api.revokeToken(t.id); onRevoked(); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not revoke.'); } }}>Revoke</Button>
            <Button onClick={() => setConfirm(false)}>Keep</Button>
          </span>
        ) : (
          <Button variant="quiet" aria-label={`Revoke ${t.name}`} onClick={() => setConfirm(true)}>Revoke</Button>
        )}
        {err && <p role="alert" className="text-meta font-medium text-signal">{err}</p>}
      </td>
    </tr>
  );
}

function TokenCard({ t, onRevoked }: { t: TokenRow; onRevoked(): void }) {
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const can = t.scopes.map((s) => SCOPE_INFO[s as Scope]?.title ?? s);
  const status = t.status === 'active' ? 'Active until ' + new Date(t.expiresAt).toLocaleDateString('en-GB') : t.status === 'expired' ? 'Expired' : 'Revoked';
  return (
    <article className="border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-medium text-ink">{t.name}</h3>
          <p className="font-mono text-meta text-ink-3">{t.prefix}…</p>
        </div>
        {t.status === 'active' && (confirm ? (
          <span className="flex shrink-0 gap-1">
            <Button variant="primary" onClick={async () => { try { await api.revokeToken(t.id); onRevoked(); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not revoke.'); } }}>Revoke</Button>
            <Button onClick={() => setConfirm(false)}>Keep</Button>
          </span>
        ) : <Button variant="quiet" aria-label={'Revoke ' + t.name} onClick={() => setConfirm(true)}>Revoke</Button>)}
      </div>
      <dl className="mt-3 grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-t pt-3 text-ui">
        <dt className="text-ink-3">Can do</dt><dd className="break-words text-ink-2">{can.join(', ')}</dd>
        <dt className="text-ink-3">Projects</dt><dd className="break-words text-ink-2">{t.allProjects ? 'All projects' : t.projects.length ? t.projects.map((p) => p.name).join(', ') : 'None left'}</dd>
        <dt className="text-ink-3">Status</dt><dd><span className={'font-medium ' + statusTone(t.status)}>{status}</span><span className="block text-meta text-ink-3">{t.lastUsedAt ? 'Last used ' + relTime(t.lastUsedAt) : 'Never used'}</span></dd>
      </dl>
      {confirm && <p className="mt-2 text-ui text-ink-2">Switch off {t.name}?</p>}
      {err && <p role="alert" className="mt-2 text-meta font-medium text-signal">{err}</p>}
    </article>
  );
}

function TokenForm({ projects, onCancel, onCreated }: { projects: ProjectRow[]; onCancel(): void; onCreated(secret: string, name: string): void }) {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<PresetId>('editor');
  const [scopes, setScopes] = useState<Set<Scope>>(new Set<Scope>(SCOPE_PRESETS.editor.scopes));
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set(projects.length === 1 ? [projects[0]!.id] : []));
  const [days, setDays] = useState<number>(TOKEN.defaultDays);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function choosePreset(p: PresetId) {
    setPreset(p);
    if (p !== 'custom') setScopes(new Set<Scope>(SCOPE_PRESETS[p].scopes));
  }
  function toggleScope(s: Scope) {
    const n = new Set(scopes);
    if (n.has(s)) n.delete(s); else n.add(s);
    setScopes(n);
    setPreset('custom');
  }

  function handlePresetKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    const currentIndex = buttons.findIndex((button) => button === document.activeElement);
    if (currentIndex < 0 || buttons.length === 0) return;

    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % buttons.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = buttons.length - 1;
    else return;

    event.preventDefault();
    buttons[nextIndex]?.focus();
    buttons[nextIndex]?.click();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Give the key a name so you can recognise it later, for example "Claude Code on my laptop".');
    if (scopes.size === 0) return setError('Tick at least one thing this key may do.');
    if (!all && picked.size === 0) return setError('Choose which projects this key can use, or choose all projects.');
    setBusy(true);
    try {
      const r = await api.createToken({ name: name.trim(), scopes: SCOPES.filter((s) => scopes.has(s)), projectIds: all ? [] : [...picked], allProjects: all, expiresInDays: days });
      onCreated(r.secret, r.token.name);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the key.');
      setBusy(false);
    }
  }

  const sharing = scopes.has('share:manage');
  return (
    <form onSubmit={submit} className="mb-8 flex flex-col gap-6 border p-4 sm:p-6" aria-label="New key">
      <Field id="token-name" label="Name" hint="What will use this key? Only you see this." autoFocus maxLength={TOKEN.nameMax} value={name} onChange={(e) => setName(e.target.value)} />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-ui font-medium">What it may do</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Starting point" onKeyDown={handlePresetKeyDown}>
          {(Object.keys(SCOPE_PRESETS) as (keyof typeof SCOPE_PRESETS)[]).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={preset === id} tabIndex={preset === id || (preset === 'custom' && id === Object.keys(SCOPE_PRESETS)[0]) ? 0 : -1} onClick={() => choosePreset(id)} className={`h-8 cursor-pointer rounded-input border px-3 text-ui font-medium ${preset === id ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-2'}`}>
              {SCOPE_PRESETS[id].title}
            </button>
          ))}
          <span className={`inline-flex h-8 items-center px-1 text-ui ${preset === 'custom' ? 'font-medium text-ink' : 'text-ink-3'}`}>{preset === 'custom' ? 'Custom' : ''}</span>
        </div>
        {preset !== 'custom' && <p className="text-ui text-ink-2" role="status">{PRESET_HELP[preset]} Adjust individual permissions below if needed.</p>}
        {SCOPES.map((s) => (
          <label key={s} className={`flex cursor-pointer items-start gap-3 border p-3 ${scopes.has(s) ? 'border-ink' : ''}`}>
            <input type="checkbox" checked={scopes.has(s)} onChange={() => toggleScope(s)} className="mt-1" />
            <span>
              <span className="block font-medium text-ink">{SCOPE_INFO[s].title}</span>
              <span className="block text-ui text-ink-2">{SCOPE_INFO[s].allows}</span>
            </span>
          </label>
        ))}
        <p className="text-meta text-ink-3">A key can never create or delete projects, manage keys, set share passwords or change your account. Those stay with you.</p>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-ui font-medium">Which projects</legend>
        <div className={`border p-3 ${!all ? 'border-ink' : ''}`}>
          <label className="flex cursor-pointer items-center gap-3 font-medium text-ink">
            <input type="radio" name="scope-projects" checked={!all} onChange={() => setAll(false)} />
            Only these
          </label>
          {!all && (
            <span className="mt-2 flex flex-col gap-1 sm:pl-6">
              {projects.length === 0 && <span className="text-ui text-ink-2">You have no projects yet. Create one first.</span>}
              {projects.map((p) => (
                <label key={p.id} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-ui lg:min-h-8">
                  <input type="checkbox" checked={picked.has(p.id)} onChange={() => { const n = new Set(picked); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); setPicked(n); }} />
                  <span className="font-mono">{p.name}</span>
                </label>
              ))}
            </span>
          )}
        </div>
        <label className={`flex cursor-pointer items-start gap-3 border p-3 ${all ? 'border-ink' : ''}`}>
          <input type="radio" name="scope-projects" checked={all} onChange={() => setAll(true)} className="mt-1" />
          <span>
            <span className="block font-medium text-ink">All my projects</span>
            <span className="block text-ui text-ink-2">Including ones you create later. Choose this only for a tool you trust with everything.</span>
          </span>
        </label>
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor="token-expiry" className="text-ui font-medium text-ink">Switches itself off after</label>
        <Select id="token-expiry" value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-12 text-body">
          {EXPIRY.map((x) => <option key={x.days} value={x.days}>{x.label}</option>)}
        </Select>
      </div>

      {sharing && <Notice>With share links on, a tool can make a public link to your app. Links it makes last 24 hours by default and 7 days at most, never have a password, and anyone holding one can open the app.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="lg" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create key'}</Button>
        <Button size="lg" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function SecretReveal({ secret, onDone }: { secret: { value: string; name: string }; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(secret.value); setCopied(true); setCopyFailed(false); } catch { setCopyFailed(true); }
  }
  return (
    <section aria-labelledby="secret-h" className="mb-12 border border-ink p-6" data-testid="secret-reveal">
      <h2 id="secret-h" className="font-serif text-h2 text-ink">Your key “{secret.name}”</h2>
      <p className="mt-2 text-body text-ink-2">This is the only time the key is shown. Gayflo keeps only a fingerprint, so a lost key cannot be recovered: make a new one instead.</p>
      <div className="mt-4 flex items-center gap-2">
        <input readOnly autoFocus aria-label="Your new key" value={secret.value} onFocus={(e) => e.currentTarget.select()} className="h-12 min-w-0 flex-1 rounded-input border border-ink bg-transparent px-3 font-mono text-body text-ink" />
        <Button size="lg" onClick={copy}>{copied ? <>Copied <ProofMark /></> : 'Copy'}</Button>
      </div>
      {copyFailed && <p role="alert" className="mt-2 text-ui font-medium text-signal">Your browser blocked copying. Select the key above and copy it yourself.</p>}
      <p className="mt-4 text-ui text-ink-2">Next, in a terminal on your computer, run <code className="font-mono text-ink">gayflo login</code> and paste it when asked. It is not echoed, and never goes in a command line.</p>
      <div className="mt-4"><Button variant="primary" size="lg" onClick={onDone}>I have saved it</Button></div>
    </section>
  );
}

function Setup() {
  return (
    <section aria-labelledby="setup-h" className="mb-12">
      <h2 id="setup-h" className="pb-4 font-serif text-h2 text-ink">Use a key</h2>
      <ol className="flex flex-col gap-4 text-ui text-ink-2">
        <li><span className="font-medium text-ink">Install the command line once.</span> In your Gayflo folder: <code className="font-mono text-ink">npm link --workspace @gayflo/cli</code></li>
        <li><span className="font-medium text-ink">Log in.</span> <code className="font-mono text-ink">gayflo login</code>, then paste the key.</li>
        <li><span className="font-medium text-ink">Work on a project from your computer.</span> In an empty folder: <code className="font-mono text-ink">gayflo init your-project</code>, then <code className="font-mono text-ink">gayflo dev</code>. Saves upload and the build result prints in the terminal.</li>
        <li><span className="font-medium text-ink">Connect an AI tool.</span> <code className="font-mono text-ink">gayflo mcp</code> prints the setting to paste into Claude Code, Cursor, VS Code, Codex or Gemini CLI. It holds no key; the tool uses your saved login.</li>
      </ol>
      <p className="mt-4 text-meta text-ink-3">Logs reach tools only while a key with “Read console and network logs” exists and this project is open in the workbench.</p>
    </section>
  );
}

function ActivityList({ rows, onChanged }: { rows: ActivityRow[]; onChanged(): void }) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const empty = useMemo(() => rows.length === 0, [rows]);
  if (empty) return <div className="border p-6"><p className="text-body text-ink-2">Nothing yet. When a key reads, edits or rebuilds a project, it shows up here.</p></div>;

  async function revert(r: ActivityRow) {
    try {
      await api.revertChange(r.projectId!, r.changeId!);
      setDone((d) => new Set(d).add(r.id));
      setConfirm(null);
      onChanged();
    } catch (e) {
      setErrors((x) => ({ ...x, [r.id]: e instanceof ApiError ? (e.code === 'changed_since' ? 'Not undone: this file was edited again after the tool changed it, and undoing would lose that edit.' : e.message) : 'Could not undo.' }));
      setConfirm(null);
    }
  }

  return (
    <ul className="border-t">
      {rows.map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-4 border-b py-3" data-testid="activity-row">
          <div className="min-w-0">
            <p className="text-body text-ink"><span className="break-words">{r.summary}</span></p>
            <p className="text-meta text-ink-3">
              {r.tokenName ?? 'You'}{r.projectName ? ` · ${r.projectName}` : ''} · {relTime(r.at)}{r.reverted || done.has(r.id) ? ' · undone' : ''}
            </p>
            {errors[r.id] && <p role="alert" className="mt-1 text-ui font-medium text-signal">{errors[r.id]}</p>}
          </div>
          {r.revertable && !done.has(r.id) && (
            confirm === r.id ? (
              <span className="inline-flex shrink-0 items-center gap-2">
                <Button variant="primary" onClick={() => void revert(r)}>Undo</Button>
                <Button onClick={() => setConfirm(null)}>Keep</Button>
              </span>
            ) : (
              <Button variant="quiet" className="shrink-0" aria-label={`Undo: ${r.summary}`} onClick={() => setConfirm(r.id)}>Undo</Button>
            )
          )}
        </li>
      ))}
    </ul>
  );
}
