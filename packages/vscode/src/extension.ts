import * as vscode from 'vscode';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ClientError, DEFAULT_SERVER, GayfloClient, findLink, planSync, pullProject, pushFiles, resolveCredentials, scanFolder, writeLink, type ProjectState } from '@gayflo/client';
import { looksLikeToken } from '@gayflo/core';
import { oneLine, projectPathFor, statusLabel } from './logic.ts';

const SECRET_KEY = 'gayflo.token';

/** Tests inject a fetch; in VS Code this stays undefined and the real one is used. */
export const testHooks: { fetch?: typeof fetch } = {};

export function activate(ctx: vscode.ExtensionContext): void {
  const out = vscode.window.createOutputChannel('Gayflo');
  const problems = vscode.languages.createDiagnosticCollection('gayflo');
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  bar.command = 'gayflo.showBuild';
  ctx.subscriptions.push(out, problems, bar);

  const cfg = () => vscode.workspace.getConfiguration('gayflo');
  const root = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
  const serverUrl = (): string => cfg().get<string>('server')?.trim() || resolveCredentials().server || DEFAULT_SERVER;

  async function client(): Promise<GayfloClient | null> {
    const stored = await ctx.secrets.get(SECRET_KEY);
    const fallback = resolveCredentials(); // GAYFLO_TOKEN, or the key saved by "gayflo login"
    const token = stored ?? fallback.token;
    if (!token) return null;
    return new GayfloClient({ server: cfg().get<string>('server')?.trim() || fallback.server, token, fetch: testHooks.fetch });
  }
  async function need(): Promise<GayfloClient | null> {
    const c = await client();
    if (!c) {
      const pick = await vscode.window.showWarningMessage('Gayflo needs an API key. Create one in Gayflo under Connect tools.', 'Save API key');
      if (pick) await vscode.commands.executeCommand('gayflo.setToken');
    }
    return c;
  }
  const fail = (e: unknown) => {
    const m = e instanceof ClientError ? e.message : `Unexpected error: ${(e as Error).message}`;
    out.appendLine(m);
    void vscode.window.showErrorMessage(`Gayflo: ${m}`);
  };
  const linked = () => { const r = root(); return r ? findLink(r) : null; };

  // ---- build status -> status bar and the Problems panel
  let last: ProjectState | null = null;
  async function refreshStatus(): Promise<void> {
    const l = linked();
    const c = await client();
    if (!l || !c) { bar.hide(); problems.clear(); return; }
    try {
      last = await c.state(l.link.projectId);
      const s = statusLabel(last.status, last.diagnostics);
      bar.text = s.text; bar.tooltip = s.tip; bar.show();
      problems.clear();
      const byFile = new Map<string, vscode.Diagnostic[]>();
      for (const d of last.diagnostics) {
        if (!d.file) continue;
        const line = Math.max(0, (d.line ?? 1) - 1);
        const col = Math.max(0, (d.col ?? 1) - 1);
        const diag = new vscode.Diagnostic(new vscode.Range(line, col, line, col + 1), oneLine(d.message), d.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
        diag.source = 'gayflo';
        byFile.set(d.file, [...(byFile.get(d.file) ?? []), diag]);
      }
      for (const [file, ds] of byFile) problems.set(vscode.Uri.file(join(l.dir, ...file.split('/'))), ds);
    } catch (e) {
      bar.text = 'Gayflo: offline'; bar.tooltip = e instanceof ClientError ? e.message : ''; bar.show();
    }
  }
  async function settle(): Promise<void> {
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 500));
      await refreshStatus();
      if (last && last.status !== 'building' && last.status !== 'queued') return;
    }
  }

  // ---- commands
  const reg = (id: string, fn: () => unknown) => ctx.subscriptions.push(vscode.commands.registerCommand(id, async () => { try { await fn(); } catch (e) { fail(e); } }));

  reg('gayflo.setToken', async () => {
    const v = await vscode.window.showInputBox({ title: 'Gayflo API key', prompt: 'Paste a key from Gayflo > Connect tools. It is stored in your system keychain.', password: true, ignoreFocusOut: true, validateInput: (s) => (s && !looksLikeToken(s.trim()) ? 'Gayflo keys start with gfl_ and are 36 characters long.' : undefined) });
    if (!v) return;
    const c = new GayfloClient({ server: serverUrl(), token: v.trim(), fetch: testHooks.fetch });
    const info = await c.whoami(); // checked before it is kept
    await ctx.secrets.store(SECRET_KEY, v.trim());
    void vscode.window.showInformationMessage(`Gayflo: signed in as ${info.user.email} with "${info.token.name}".`);
    await refreshStatus();
  });
  reg('gayflo.signOut', async () => { await ctx.secrets.delete(SECRET_KEY); bar.hide(); problems.clear(); void vscode.window.showInformationMessage('Gayflo: key removed from VS Code. It still works elsewhere until it expires or you revoke it in Gayflo.'); });

  reg('gayflo.linkProject', async () => {
    const r = root();
    if (!r) return void vscode.window.showWarningMessage('Open the folder you want to link first.');
    const c = await need();
    if (!c) return;
    const all = await c.projects();
    if (all.length === 0) return void vscode.window.showWarningMessage('This key cannot see any project.');
    const pick = await vscode.window.showQuickPick(all.map((p) => ({ label: p.name, description: `revision ${p.headRev}`, id: p.id })), { title: 'Link this folder to which project?' });
    if (!pick) return;
    writeLink(r, { projectId: pick.id, name: pick.label, server: c.server });
    void vscode.window.showInformationMessage(`Linked to "${pick.label}". Files upload when you save.`);
    await refreshStatus();
  });

  reg('gayflo.pullProject', async () => {
    const l = linked(); const c = await need();
    if (!l) return void vscode.window.showWarningMessage('Link this folder to a project first.');
    if (!c) return;
    const res = await pullProject(c, l.link.projectId, l.dir);
    void vscode.window.showInformationMessage(`Downloaded ${res.written.length} file(s)${res.kept.length ? `; kept ${res.kept.length} that already exist` : ''}.`);
  });

  reg('gayflo.pushAll', async () => {
    const l = linked(); const c = await need();
    if (!l) return void vscode.window.showWarningMessage('Link this folder to a project first.');
    if (!c) return;
    const { files } = scanFolder(l.dir);
    const remote = await c.files(l.link.projectId);
    const plan = planSync(files, remote);
    const rmap = new Set(remote.map((x) => x.path));
    const differs = plan.upload.filter((p) => rmap.has(p));
    if (differs.length > 0) {
      const ok = await vscode.window.showWarningMessage(`${differs.length} file(s) in Gayflo will be replaced by the versions in this folder: ${differs.slice(0, 5).join(', ')}${differs.length > 5 ? ', …' : ''}`, { modal: true }, 'Replace them');
      if (!ok) return;
    }
    const r = await pushFiles(c, l.link.projectId, l.dir, plan.upload);
    for (const f of r.failed) out.appendLine(`could not upload ${f.path}: ${f.message}`);
    void vscode.window.showInformationMessage(`Uploaded ${r.ok.length} file(s)${r.failed.length ? `, ${r.failed.length} failed (see the Gayflo output)` : ''}.`);
    void settle();
  });

  reg('gayflo.openPreview', async () => {
    const l = linked(); const c = await need();
    if (!l || !c) return;
    await vscode.env.openExternal(vscode.Uri.parse((await c.links(l.link.projectId)).editorUrl));
  });

  reg('gayflo.showBuild', async () => {
    await refreshStatus();
    if (!last) return;
    out.clear();
    out.appendLine(`Build ${last.status} (revision ${last.rev})`);
    for (const d of last.diagnostics.slice(0, 50)) out.appendLine(`  ${d.file ?? '(project)'}${d.line ? `:${d.line}` : ''} ${oneLine(d.message)}`);
    out.show(true);
  });

  reg('gayflo.showLogs', async () => {
    const l = linked(); const c = await need();
    if (!l || !c) return;
    out.clear();
    for (const kind of ['console', 'network'] as const) {
      const page = await c.logs(l.link.projectId, { kind, tail: 50 });
      out.appendLine(`--- ${kind} ---${page.collecting ? '' : '  (not collecting: open the project in the Gayflo workbench)'}`);
      for (const e of page.events) {
        const ev = e.event as Record<string, unknown>;
        out.appendLine(kind === 'console' ? `${e.at.slice(11, 19)} ${String(ev.level ?? 'log')} ${oneLine(String(ev.text ?? ''))}` : `${e.at.slice(11, 19)} ${String(ev.method ?? '')} ${String(ev.status ?? '---')} ${oneLine(String(ev.url ?? ''))}`);
      }
    }
    out.show(true);
  });

  // ---- upload on save
  ctx.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(async (doc) => {
      if (!cfg().get<boolean>('pushOnSave', true) || doc.uri.scheme !== 'file') return;
      const l = linked();
      if (!l) return;
      const size = existsSync(doc.uri.fsPath) ? Buffer.byteLength(doc.getText()) : 0;
      const p = projectPathFor(l.dir, doc.uri.fsPath, size);
      if (!p.ok) return;
      const c = await client();
      if (!c) return;
      try {
        await c.writeFile(l.link.projectId, p.path, doc.getText());
        out.appendLine(`uploaded ${p.path}`);
        void settle();
      } catch (e) {
        fail(e);
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void refreshStatus()),
  );

  // ---- the Gayflo tools for Copilot (MCP). The server is bundled with this extension; it uses the key stored above.
  const changed = new vscode.EventEmitter<void>();
  ctx.subscriptions.push(
    changed,
    ctx.secrets.onDidChange((e) => { if (e.key === SECRET_KEY) changed.fire(); }),
    vscode.lm.registerMcpServerDefinitionProvider('gayflo.mcp', {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions: async () => {
        const env: Record<string, string> = {};
        const stored = await ctx.secrets.get(SECRET_KEY);
        if (stored) env.GAYFLO_TOKEN = stored;
        const s = cfg().get<string>('server')?.trim();
        if (s) env.GAYFLO_API = s;
        return [new vscode.McpStdioServerDefinition('Gayflo', 'node', [ctx.asAbsolutePath('dist/mcp.mjs')], env, ctx.extension.packageJSON.version)];
      },
    }),
  );

  void refreshStatus();
  const timer = setInterval(() => { if (last && (last.status === 'building' || last.status === 'queued')) void refreshStatus(); }, 3000);
  ctx.subscriptions.push({ dispose: () => clearInterval(timer) });
}

export function deactivate(): void {}
