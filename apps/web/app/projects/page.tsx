'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { strFromU8, unzipSync } from 'fflate';
import { FILE_LIMITS } from '@gayflo/core';
import { ApiError, api, type ProjectRow, type TemplateRow } from '@/lib/api';
import { PageHeader } from '@/components/PageHeader';
import { Button, Field, Notice, Select, relTime } from '@/components/ui';

const NAME_RE = /^[a-z0-9][a-z0-9-]{1,38}$/;
const IMPORT_EXTENSIONS: ReadonlySet<string> = new Set<string>(FILE_LIMITS.allowedExtensions);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg']);
type DirectoryInput = HTMLInputElement & { webkitdirectory?: boolean };

function projectSlug(value: string) {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 39);
  return NAME_RE.test(slug) ? slug : 'imported-project';
}

/**
 * Some downloaded project bundles append .txt to source files so they can be
 * previewed safely (for example, style.css.txt). Restore the real source
 * extension before sending the file to the project API.
 */
function normalizeImportedPath(path: string) {
  return path.replace(/\.(css|scss|sass|less)\.txt$/i, '.$1');
}

async function fileContent(file: File): Promise<string> {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (ext === '.svg') return file.text();
  if (IMAGE_EXTENSIONS.has(ext)) return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
  return file.text();
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

function archiveContent(path: string, bytes: Uint8Array) {
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
  if (ext === '.svg') return strFromU8(bytes);
  if (ext === '.png') return `data:image/png;base64,${bytesToBase64(bytes)}`;
  if (ext === '.jpg' || ext === '.jpeg') return `data:image/jpeg;base64,${bytesToBase64(bytes)}`;
  return strFromU8(bytes);
}

async function zipProject(file: File) {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const names = Object.keys(entries).filter((name) => !name.endsWith('/') && !name.startsWith('__MACOSX/') && !name.startsWith('node_modules/') && !name.includes('/node_modules/') && !name.startsWith('.git/') && !name.includes('/.git/'));
  if (!names.length) throw new Error('The ZIP does not contain any project files.');
  const roots = new Set(names.map((name) => name.split('/')[0]!));
  const root = roots.size === 1 ? [...roots][0]! : '';
  const files: { path: string; content: string }[] = [];
  const seen = new Set<string>();
  for (const fullName of names) {
    const path = normalizeImportedPath(root && fullName.startsWith(`${root}/`) ? fullName.slice(root.length + 1) : fullName);
    if (!path || path === '.DS_Store') continue;
    const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
    if (!IMPORT_EXTENSIONS.has(ext)) throw new Error(`${path}: this file type is not supported. Remove it or use CSS, PNG, JPEG, SVG, TypeScript, JSON or text files.`);
    const key = path.toLowerCase();
    if (seen.has(key)) throw new Error(`The ZIP contains more than one file named ${path} after normalizing exported filenames.`);
    seen.add(key);
    files.push({ path, content: archiveContent(path, entries[fullName]!) });
  }
  return { name: root || file.name.replace(/\.zip$/i, ''), files };
}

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

function RenameDialog({ project, error, busy, onClose, onSubmit }: { project: ProjectRow; error: string | null; busy: boolean; onClose(): void; onSubmit(name: string): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [value, setValue] = useState(project.name);
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    const panel = dialog.current!;
    panel.showModal();
    return () => { panel.close(); opener.current?.focus(); };
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="rename-project-title" onCancel={onClose} className="fixed left-1/2 top-1/2 m-0 w-[min(92vw,28rem)] -translate-x-1/2 -translate-y-1/2 border bg-paper p-0 text-ink backdrop:bg-ink/40">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); onSubmit(value); }} className="flex flex-col gap-4 p-4 sm:p-6">
        <div><h2 id="rename-project-title" className="font-serif text-h2 text-ink">Rename project</h2><p className="mt-1 text-ui text-ink-2">The project link and command-line name will change.</p></div>
        <Field id="rename-project-name" label="Project name" hint="Use 2 to 39 lowercase letters, digits or dashes." error={error} autoFocus value={value} onChange={(e) => setValue(e.target.value.toLowerCase())} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !NAME_RE.test(value)}>{busy ? 'Renaming…' : 'Rename project'}</Button></div>
      </form>
    </dialog>
  );
}

function DeleteDialog({ project, error, busy, onClose, onConfirm }: { project: ProjectRow; error: string | null; busy: boolean; onClose(): void; onConfirm(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    const panel = dialog.current!;
    panel.showModal();
    return () => { panel.close(); opener.current?.focus(); };
  }, []);
  const matches = value === project.name;
  return (
    <dialog ref={dialog} aria-labelledby="delete-project-title" onCancel={onClose} className="fixed left-1/2 top-1/2 m-0 w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 border border-signal bg-paper p-0 text-ink backdrop:bg-ink/40">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (matches) onConfirm(); }} className="flex flex-col gap-4 p-4 sm:p-6">
        <div><h2 id="delete-project-title" className="font-serif text-h2 text-ink">Delete {project.name}?</h2><p className="mt-1 text-ui text-ink-2">This revokes its share links and removes its files. This cannot be undone.</p></div>
        <Field id="delete-project-confirm" label={`Type ${project.name} to confirm`} error={error} autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" disabled={busy} onClick={onClose}>Keep project</Button><Button variant="primary" type="submit" disabled={busy || !matches}>{busy ? 'Deleting…' : 'Delete project'}</Button></div>
      </form>
    </dialog>
  );
}

export default function Projects() {
  const router = useRouter();
  const [me, setMe] = useState<{ email: string } | null>(null);
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('blank');
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectRow | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState(false);
  const [importing, setImporting] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const folderImportInput = useRef<DirectoryInput>(null);

  useEffect(() => {
    if (folderImportInput.current) folderImportInput.current.webkitdirectory = true;
  }, []);

  const refresh = useCallback(async () => {
    try {
      setRows(await api.projects());
      setLoadError(null);
    } catch {
      setLoadError('Could not load your projects. Check your connection and try again.');
    }
  }, []);
  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...(rows ?? [])]
      .filter((p) => p.name.toLowerCase().includes(q))
      .sort((a, b) => sortBy === 'name' ? a.name.localeCompare(b.name) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }, [rows, query, sortBy]);

  const loadTemplates = useCallback(async () => {
    setTemplateError(false);
    try { setTemplates(await api.templates()); }
    catch { setTemplateError(true); }
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const user = await api.me();
      if (!user) return router.replace('/login');
      setMe(user);
      await Promise.all([refresh(), loadTemplates()]);
    } catch {
      setLoadError('Could not load your account. Check your connection and try again.');
    }
  }, [router, refresh, loadTemplates]);
  useEffect(() => { void load(); }, [load]);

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
    setSubmitting(true);
    try {
      const p = await api.createProject(name, template);
      router.push(`/projects/${p.id}`);
    } catch (err) {
      setSubmitting(false);
      setError(err instanceof ApiError ? err.message : 'Could not create the project.');
    }
  }

  async function signOut() {
    await api.logout();
    router.replace('/login');
  }

  async function deleteProject() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.deleteProject(deleteTarget.id);
      setRows((current) => current?.filter((project) => project.id !== deleteTarget.id) ?? null);
      setDeleteTarget(null);
      setDeleteError(null);
      setError(null);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete the project. Try again.');
    } finally { setDeleteBusy(false); }
  }

  async function renameProject(name: string) {
    if (!renameTarget) return;
    if (!NAME_RE.test(name)) return setRenameError('Use 2 to 39 lowercase letters, digits or dashes.');
    setRenameBusy(true);
    setRenameError(null);
    try {
      const updated = await api.renameProject(renameTarget.id, name);
      setRows((current) => current?.map((project) => project.id === updated.id ? { ...project, ...updated } : project) ?? null);
      setRenameTarget(null);
    } catch (err) {
      setRenameError(err instanceof ApiError ? err.message : 'Could not rename the project. Try again.');
    } finally { setRenameBusy(false); }
  }

  function openDelete(project: ProjectRow) {
    setDeleteError(null);
    setDeleteTarget(project);
  }

  function openRename(project: ProjectRow) {
    setRenameError(null);
    setRenameTarget(project);
  }

  function closeDelete() {
    if (deleteBusy) return;
    setDeleteTarget(null);
    setDeleteError(null);
  }

  function closeRename() {
    if (renameBusy) return;
    setRenameTarget(null);
    setRenameError(null);
  }

  async function exportProject(id: string, projectName: string) {
    try {
      const archive = await api.exportProject(id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${projectName}-gayflo.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not export the project. Try again.');
    }
  }

  async function importFiles(name: string, template: string, files: { path: string; content: string }[]) {
    if (!files.length) throw new Error('The imported project does not contain any supported files.');
    const project = await api.importProject({ name: projectSlug(name), template, files });
    router.push(`/projects/${project.id}`);
  }

  async function importArchive(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    setError(null);
    try {
      if (file.name.toLowerCase().endsWith('.zip')) {
        const unpacked = await zipProject(file);
        await importFiles(unpacked.name, 'blank', unpacked.files);
        return;
      }
      const raw = JSON.parse(await file.text()) as { format?: unknown; version?: unknown; name?: unknown; template?: unknown; files?: unknown };
      if (raw.format !== 'gayflo-project' || raw.version !== 1 || typeof raw.name !== 'string' || !Array.isArray(raw.files)) {
        throw new Error('Choose a Gayflo project archive created by Export.');
      }
      const files = raw.files.filter((item): item is { path: string; content: string } =>
        !!item && typeof item === 'object' && typeof (item as { path?: unknown }).path === 'string' && typeof (item as { content?: unknown }).content === 'string');
      if (files.length !== raw.files.length || files.length === 0) throw new Error('The archive contains an invalid file entry.');
      const template = raw.template === 'tabs' || raw.template === 'list-detail' || raw.template === 'blank' ? raw.template : 'blank';
      await importFiles(raw.name, template, files);
    } catch (err) {
      const message = err instanceof SyntaxError
        ? 'That file is not a Gayflo JSON or ZIP project. For a JPEG or PNG, use Upload asset inside a project.'
        : err instanceof ApiError || err instanceof Error ? err.message : 'Could not import the project.';
      setError(message);
    } finally { setImporting(false); }
  }

  async function importFolder(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = [...(event.target.files ?? [])];
    event.target.value = '';
    if (!selected.length) return;
    setImporting(true);
    setError(null);
    try {
      if (selected.length === 1 && selected[0]!.name.toLowerCase().endsWith('.zip')) {
        const unpacked = await zipProject(selected[0]!);
        await importFiles(unpacked.name, 'blank', unpacked.files);
        return;
      }
      const relative = (file: File) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const first = relative(selected[0]!);
      const root = first.includes('/') ? first.split('/')[0]! : 'imported-project';
      const files: { path: string; content: string }[] = [];
      const seen = new Set<string>();
      for (const file of selected) {
        const full = relative(file);
        const parts = full.split('/');
        const path = normalizeImportedPath(parts[0] === root ? parts.slice(1).join('/') : full);
        if (!path || path.startsWith('node_modules/') || path.startsWith('.git/') || path.startsWith('__MACOSX/') || path === '.DS_Store') continue;
        const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
        if (!IMPORT_EXTENSIONS.has(ext)) throw new Error(`${path}: this file type is not supported. Remove it or use CSS, PNG, JPEG, SVG, TypeScript, JSON or text files.`);
        const key = path.toLowerCase();
        if (seen.has(key)) throw new Error(`The folder contains more than one file named ${path} after normalizing exported filenames.`);
        seen.add(key);
        files.push({ path, content: await fileContent(file) });
      }
      await importFiles(root, 'blank', files);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not import the folder.');
    } finally { setImporting(false); }
  }

  if (!me || !rows) return (
    <main className="mx-auto flex min-h-[12rem] max-w-[36rem] flex-col items-start justify-center gap-3 px-6 py-12">
      {loadError ? (
        <>
          <Notice tone="error">{loadError}</Notice>
          <Button onClick={() => void load()}>Try again</Button>
        </>
      ) : <p role="status" className="text-ink-3">Loading projects…</p>}
    </main>
  );

  return (
    <div className="mx-auto max-w-[60rem] px-4 py-3 sm:px-6 sm:py-8">
      <PageHeader email={me.email}>
        <Link href="/connect">Connect tools</Link>
        <Link href="/settings">Settings</Link>
        <Link href="/docs">Docs</Link>
        <Button variant="quiet" className="px-1!" onClick={signOut}>Sign out</Button>
      </PageHeader>
      <main>
        {loadError && <div className="mt-4"><Notice tone="error">{loadError}</Notice><Button className="mt-2" onClick={() => void refresh()}>Try again</Button></div>}
        {templateError && <div className="mt-4"><Notice tone="error">Could not load project templates.</Notice><Button className="mt-2" onClick={() => void loadTemplates()}>Try again</Button></div>}

        <div className="flex flex-wrap items-center justify-between gap-4 py-6 sm:py-8">
          <h1 className="font-serif text-h1 text-ink">Projects</h1>
          {!creating && <div className="flex flex-wrap gap-2">
            <input ref={importInput} type="file" accept="application/json,.json,.zip,application/zip" className="sr-only" aria-label="Import project archive or ZIP" onChange={(e) => void importArchive(e)} />
            <input ref={folderImportInput} type="file" multiple accept=".tsx,.ts,.jsx,.js,.json,.md,.txt,.css,.svg,.png,.jpg,.jpeg" className="sr-only" aria-label="Import project folder" onChange={(e) => void importFolder(e)} />
            <Button size="lg" disabled={importing} onClick={() => importInput.current?.click()}>{importing ? 'Importing…' : 'Import archive'}</Button>
            <Button size="lg" disabled={importing} onClick={() => folderImportInput.current?.click()}>Import folder</Button>
            <Button variant="primary" size="lg" disabled={!templates.length || importing} onClick={() => { setCreating(true); setError(null); }}>
              New project
            </Button>
          </div>}
        </div>

        {creating && (
          <form onSubmit={create} className="mb-8 flex flex-col gap-6 border p-4 sm:p-6" aria-label="New project">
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
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="lg" type="submit" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create and open'}
              </Button>
              <Button size="lg" disabled={submitting} onClick={() => { setCreating(false); setError(null); }}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {!creating && rows.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-3" role="search">
            <label className="sr-only" htmlFor="project-search">Search projects</label>
            <input id="project-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects"
              className="h-12 min-w-0 flex-[1_1_16rem] rounded-input border border-ink/50 bg-transparent px-3 text-ui text-ink placeholder:text-ink-3 focus-visible:border-signal" />
            <label className="sr-only" htmlFor="project-sort">Sort projects</label>
            <Select id="project-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'recent' | 'name')} className="h-12">
              <option value="recent">Recently edited</option>
              <option value="name">Name A–Z</option>
            </Select>
            <span className="text-meta text-ink-3" aria-live="polite">{visibleRows.length} of {rows.length}</span>
          </div>
        )}

        {!creating && rows.length === 0 && (
          <div className="border p-6">
            <p className="font-serif text-h2 text-ink">Nothing here yet.</p>
            <p className="mt-2 max-w-[40ch] text-body text-ink-2">Choose a starter app, edit its code and see your changes in a live preview.</p>
          </div>
        )}
        {!creating && rows.length > 0 && visibleRows.length === 0 && (
          <div className="border p-6" role="status">
            <p className="font-medium text-ink [overflow-wrap:anywhere]">No projects match “{query}”.</p>
            <button type="button" className="mt-2 cursor-pointer text-ui text-ink-2 underline underline-offset-4" onClick={() => setQuery('')}>Clear search</button>
          </div>
        )}
        {!creating && visibleRows.length > 0 && (
          <>
            <section className="grid gap-3 md:hidden" aria-label="Your projects">
              {visibleRows.map((p) => (
                <article key={p.id} className="border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={'/projects/' + p.id} className="break-all font-mono text-body font-medium text-ink underline underline-offset-4">{p.name}</Link>
                      <p className="mt-1 text-ui text-ink-2">Edited {relTime(p.updatedAt)}</p>
                    </div>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <Button variant="quiet" onClick={() => openRename(p)}>Rename</Button>
                      <Button variant="quiet" onClick={() => void exportProject(p.id, p.name)}>Export</Button>
                      <Button variant="quiet" aria-label={'Delete ' + p.name} onClick={() => openDelete(p)}>Delete</Button>
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 border-t pt-3 text-ui">
                    <dt className="text-ink-3">Build</dt><dd><BuildCell b={p.build} /></dd>
                    <dt className="text-ink-3">Sharing</dt><dd className="text-ink-2">{p.activeShares ? p.activeShares + ' active link' + (p.activeShares > 1 ? 's' : '') : 'Not shared'}</dd>
                  </dl>
                </article>
              ))}
            </section>
            <table className="hidden w-full [overflow-wrap:anywhere] text-left text-ui md:table">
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
                {visibleRows.map((p) => (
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
                      <span className="inline-flex items-center gap-2">
                        <Button variant="quiet" onClick={() => openRename(p)}>Rename</Button>
                        <Button variant="quiet" onClick={() => void exportProject(p.id, p.name)}>Export</Button>
                        <Button variant="quiet" aria-label={`Delete ${p.name}`} onClick={() => openDelete(p)}>Delete</Button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {error && !creating && <Notice tone="error">{error}</Notice>}
      </main>
      {renameTarget && <RenameDialog key={renameTarget.id} project={renameTarget} error={renameError} busy={renameBusy} onClose={closeRename} onSubmit={(next) => void renameProject(next)} />}
      {deleteTarget && <DeleteDialog key={deleteTarget.id} project={deleteTarget} error={deleteError} busy={deleteBusy} onClose={closeDelete} onConfirm={() => void deleteProject()} />}
    </div>
  );
}
