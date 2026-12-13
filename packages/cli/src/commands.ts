import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { looksLikeToken } from '@gayflo/core';
import {
  ClientError, GayfloClient, clearStored, configPath, findLink, planSync, pullProject, pushFiles, readStored, redactTokens, resolveCredentials, scanFolder,
  watchFolder, writeLink, writeStored, type Credentials, type ProjectSummary,
} from '@gayflo/client';
import { flagOn, flagStr, type Parsed } from './args.ts';
import { CliError, type Io } from './io.ts';

export const VERSION = '0.1.0';

export const HELP = `gayflo ${VERSION}: build and preview React Native apps from your terminal

Usage: gayflo <command> [options]

  login                 Save an API token (create one in Gayflo under Connect tools)
  init <project>        Link this folder to a project and download its files
  link [project]        Link this folder to a project without moving any files
  dev                   Keep this folder and the project in sync while you edit
  logs                  Print the console (or --kind network) logs from the running app
  open                  Open the project in your browser
  mcp                   Print the setting that connects an AI tool (Claude Code, Cursor, VS Code, Codex, Gemini CLI)
  token                 Show what the saved token may do ("token revoke" switches it off)
  logout                Forget the saved token on this computer

Options:
  --json                Machine-readable output (one JSON document)
  --server <url>        Gayflo server (default http://127.0.0.1:4000, or GAYFLO_API)
  -h, --help            Help for a command
  -v, --version

The token comes from GAYFLO_TOKEN if set, otherwise from "gayflo login".
Exit codes: 0 done, 1 failed, 2 wrong usage.
Run "gayflo <command> --help" for the options of one command.
`;

export const COMMAND_HELP: Record<string, string> = {
  login: `gayflo login [--token-stdin] [--server <url>]

Saves a token so the other commands can use it. Create the key in Gayflo (Connect tools > New key), then either:
  gayflo login                 paste it when asked (nothing is shown as you type)
  echo $TOKEN | gayflo login --token-stdin
Avoid --token <value>: it ends up in your shell history. The token is checked with the server before it is saved.
The file is %APPDATA%\\gayflo\\config.json on Windows and ~/.config/gayflo/config.json elsewhere.`,
  init: `gayflo init <project> [--force] [--dir <folder>]

Links the folder (default: the current one) to the project and downloads its files. Existing files are kept unless --force.
A token cannot create projects: create the project in Gayflo first.`,
  link: `gayflo link [project]

Writes .gayflo/project.json (no secret in it) so this folder is tied to a project. With no name, links the only project the token can see.`,
  dev: `gayflo dev [--push | --pull] [--share] [--no-watch]

Uploads changes as you save and prints the build result after each one.
  At start, files that differ between this folder and the project are listed. Nothing is overwritten until you choose:
  --push   this folder wins    --pull   the project wins
  --share  also print a public 24-hour preview link (needs the share:manage scope)
Files you delete locally are not deleted in Gayflo.`,
  logs: `gayflo logs [--kind console|network] [--tail <n>] [--follow]

Prints what the running app logged. Logs arrive only while the project is open in the Gayflo workbench, and only while a token with logs:read exists.`,
  open: `gayflo open [--print]

Opens the project in your browser (you need to be signed in to Gayflo there). --print only shows the address.`,
  mcp: `gayflo mcp [--client <name>]

Prints what to paste into your AI tool so it can use this Gayflo account through the saved login. No token is written into it.
  (default)       the portable "mcpServers" JSON: Claude Code (.mcp.json), Cursor (.cursor/mcp.json), Gemini CLI (settings.json)
  --client vscode         the same for VS Code Copilot (.mcp.json, or ~/.copilot/mcp-config.json), with the fields it expects
  --client claude-code    the "claude mcp add" command
  --client codex          the block for ~/.codex/config.toml
Run "gayflo login" first. The tool only gets what the token's scopes allow.`,
  token: `gayflo token [revoke]

Shows the name, scopes, projects and expiry of the saved token. "token revoke" switches this token off for good.`,
  logout: `gayflo logout [--revoke]

Removes the saved token from this computer. With --revoke the token is also switched off on the server.`,
};

function creds(io: Io, p: Parsed): Credentials {
  const c = resolveCredentials(io.env);
  const server = flagStr(p, 'server')?.replace(/\/+$/, '');
  return server ? { ...c, server } : c;
}

function needClient(io: Io, p: Parsed): { client: GayfloClient; cred: Credentials } {
  const cred = creds(io, p);
  if (!cred.token) throw new CliError('Not logged in. Run "gayflo login", or set GAYFLO_TOKEN.');
  return { client: new GayfloClient({ server: cred.server, token: cred.token, fetch: io.fetch }), cred };
}

export function emit(io: Io, p: Parsed, data: unknown, text: string): void {
  io.out(flagOn(p, 'json') ? JSON.stringify(data, null, 2) + '\n' : text.endsWith('\n') ? text : text + '\n');
}

async function linkedProject(io: Io, client: GayfloClient, cred: Credentials, p: Parsed): Promise<{ project: ProjectSummary; dir: string | null }> {
  const explicit = flagStr(p, 'project');
  if (explicit) return { project: await client.resolveProject(explicit), dir: null };
  const found = findLink(io.cwd);
  if (!found) throw new CliError('This folder is not linked to a project. Run "gayflo link <project>" first (or pass --project <name>).');
  if (found.link.server && found.link.server.replace(/\/+$/, '') !== cred.server) {
    throw new CliError(`This folder is linked to ${found.link.server}, but you are using ${cred.server}. Pass --server ${found.link.server} or run "gayflo link" again.`);
  }
  return { project: await client.resolveProject(found.link.projectId), dir: found.dir };
}

// ---------------------------------------------------------------- login / logout / token

export async function login(io: Io, p: Parsed): Promise<number> {
  let token = flagStr(p, 'token')?.trim() ?? '';
  if (!token && flagOn(p, 'token-stdin')) token = (await io.readStdin()).trim();
  if (!token) {
    const got = await io.promptSecret('Paste your Gayflo token (nothing is shown as you type): ');
    if (got === null) throw new CliError('No terminal to ask in. Use: echo $TOKEN | gayflo login --token-stdin');
    token = got.trim();
  }
  if (!looksLikeToken(token)) throw new CliError('That does not look like a Gayflo token. Tokens start with "gfl_" and are 36 characters long.');
  const server = (flagStr(p, 'server') ?? io.env.GAYFLO_API ?? readStored(configPath(io.env))?.server ?? resolveCredentials({}, '/nonexistent').server).replace(/\/+$/, '');
  const info = await new GayfloClient({ server, token, fetch: io.fetch }).whoami();
  writeStored({ server, token }, configPath(io.env));
  emit(io, p, { ok: true, server, user: info.user.email, token: { name: info.token.name, scopes: info.token.scopes, expiresAt: info.token.expiresAt } },
    `Logged in as ${info.user.email} with token "${info.token.name}" (${info.token.scopes.join(', ')}).\nExpires ${info.token.expiresAt.slice(0, 10)}. Saved to ${configPath(io.env)}.`);
  return 0;
}

export async function logout(io: Io, p: Parsed): Promise<number> {
  let revoked = false;
  if (flagOn(p, 'revoke')) {
    const { client } = needClient(io, p);
    await client.selfRevoke();
    revoked = true;
  }
  const removed = clearStored(configPath(io.env));
  emit(io, p, { ok: true, removed, revoked }, `${removed ? 'Removed the saved token.' : 'There was no saved token.'}${revoked ? ' The token is also revoked on the server.' : ' It still works elsewhere until it expires or you revoke it in Gayflo.'}`);
  return 0;
}

export async function token(io: Io, p: Parsed): Promise<number> {
  const { client, cred } = needClient(io, p);
  if (p.positionals[0] === 'revoke') {
    await client.selfRevoke();
    emit(io, p, { ok: true, revoked: true }, 'This token is revoked. It will not work again.');
    return 0;
  }
  if (p.positionals[0]) throw new CliError(`Unknown option "${p.positionals[0]}". Try "gayflo token" or "gayflo token revoke".`, 2);
  const i = await client.whoami();
  const projects = i.token.allProjects ? 'all of your projects' : i.token.projects.map((x) => x.name).join(', ');
  emit(io, p, { server: cred.server, source: cred.source, ...i },
    [`Token "${i.token.name}" (${i.token.prefix}…) for ${i.user.email}`, `  from      ${cred.source === 'environment' ? 'GAYFLO_TOKEN' : 'gayflo login'}`, `  server    ${cred.server}`, `  scopes    ${i.token.scopes.join(', ')}`, `  projects  ${projects}`, `  expires   ${i.token.expiresAt.slice(0, 10)}`].join('\n'));
  return 0;
}

// ---------------------------------------------------------------- mcp

/** Where the stdio launcher lives. It sits next to this package in the repo. */
export const MCP_LAUNCHER = fileURLToPath(new URL('../../mcp/bin/gayflo-mcp.mjs', import.meta.url));

const tomlStr = (v: string) => `'${v.replace(/'/g, "''")}'`; // literal string: backslashes in Windows paths stay as they are

export function mcpSnippet(client: string, api: string | null, launcher: string = MCP_LAUNCHER): string {
  const env = api ? { GAYFLO_API: api } : null;
  if (client === 'claude-code') {
    const e = env ? ` --env GAYFLO_API=${JSON.stringify(api)}` : '';
    return `claude mcp add --transport stdio${e} gayflo -- node ${JSON.stringify(launcher)}`;
  }
  if (client === 'codex') {
    return [`[mcp_servers.gayflo]`, `command = 'node'`, `args = [${tomlStr(launcher)}]`, ...(env ? [`[mcp_servers.gayflo.env]`, `GAYFLO_API = ${tomlStr(api!)}`] : [])].join('\n');
  }
  if (client === 'vscode') return JSON.stringify({ mcpServers: { gayflo: { type: 'stdio', command: 'node', args: [launcher], ...(env ? { env } : {}), tools: ['*'] } } }, null, 2);
  if (client === 'json') return JSON.stringify({ mcpServers: { gayflo: { command: 'node', args: [launcher], ...(env ? { env } : {}) } } }, null, 2);
  throw new CliError(`Unknown client "${client}". Use: json (default), vscode, claude-code or codex.`, 2);
}

export async function mcp(io: Io, p: Parsed): Promise<number> {
  const cred = creds(io, p);
  const client = flagStr(p, 'client') ?? 'json';
  // A non-default server address has to travel with the setting; the default does not.
  const api = cred.server === 'http://127.0.0.1:4000' ? null : cred.server;
  const text = mcpSnippet(client, api);
  if (flagOn(p, 'json')) io.out(JSON.stringify({ client, launcher: MCP_LAUNCHER, snippet: text }, null, 2) + '\n');
  else {
    io.out(text + '\n');
    if (!cred.token) io.err('Note: you are not logged in yet. Run "gayflo login" first, or the tool will not be able to start.\n');
  }
  return 0;
}

// ---------------------------------------------------------------- init / link / open

export async function link(io: Io, p: Parsed): Promise<number> {
  const { client, cred } = needClient(io, p);
  const name = p.positionals[0];
  let project: ProjectSummary;
  if (name) project = await client.resolveProject(name);
  else {
    const all = await client.projects();
    if (all.length !== 1) throw new CliError(all.length === 0 ? 'This token cannot see any project.' : `Say which project: gayflo link <name>. Available: ${all.map((x) => x.name).join(', ')}.`, 2);
    project = all[0]!;
  }
  const dir = resolve(io.cwd, flagStr(p, 'dir') ?? '.');
  const file = writeLink(dir, { projectId: project.id, name: project.name, server: cred.server });
  emit(io, p, { ok: true, project: { id: project.id, name: project.name }, file }, `Linked ${dir} to "${project.name}".\nNext: gayflo dev`);
  return 0;
}

export async function init(io: Io, p: Parsed): Promise<number> {
  const { client, cred } = needClient(io, p);
  const name = p.positionals[0];
  if (!name) throw new CliError('Say which project: gayflo init <project>. A token cannot create projects, so create it in Gayflo first.', 2);
  const project = await client.resolveProject(name);
  const dir = resolve(io.cwd, flagStr(p, 'dir') ?? '.');
  mkdirSync(dir, { recursive: true });
  const { written, kept } = await pullProject(client, project.id, dir, { overwrite: flagOn(p, 'force') });
  writeLink(dir, { projectId: project.id, name: project.name, server: cred.server });
  emit(io, p, { ok: true, project: { id: project.id, name: project.name }, dir, written, kept },
    `Linked ${dir} to "${project.name}". Downloaded ${written.length} file${written.length === 1 ? '' : 's'}${kept.length ? `; kept ${kept.length} existing (use --force to replace)` : ''}.\nNext: gayflo dev`);
  return 0;
}

export async function open(io: Io, p: Parsed): Promise<number> {
  const { client, cred } = needClient(io, p);
  const { project } = await linkedProject(io, client, cred, p);
  const { editorUrl } = await client.links(project.id);
  const launched = flagOn(p, 'print') ? false : await io.openUrl(editorUrl);
  emit(io, p, { url: editorUrl, opened: launched }, launched ? `Opened ${editorUrl}` : `${editorUrl}\n(Open it in a browser where you are signed in to Gayflo.)`);
  return 0;
}

// ---------------------------------------------------------------- logs

export async function logs(io: Io, p: Parsed): Promise<number> {
  const { client, cred } = needClient(io, p);
  const { project } = await linkedProject(io, client, cred, p);
  const kind = (flagStr(p, 'kind') ?? 'console') as 'console' | 'network';
  if (kind !== 'console' && kind !== 'network') throw new CliError('--kind must be console or network.', 2);
  const tailRaw = flagStr(p, 'tail');
  const tail = tailRaw === undefined ? 50 : Number(tailRaw);
  if (!Number.isInteger(tail) || tail < 1 || tail > 200) throw new CliError('--tail must be a whole number from 1 to 200.', 2);
  const render = (e: { at: string; event: Record<string, unknown> }): string => {
    const t = e.at.slice(11, 19);
    const ev = e.event as Record<string, any>;
    if (kind === 'console') return `${t} ${String(ev.level ?? 'log').padEnd(5)} ${oneLine(String(ev.text ?? ''))}`;
    return `${t} ${String(ev.method ?? '').toUpperCase().padEnd(6)} ${ev.status ?? '---'} ${ev.durationMs ?? '?'}ms ${oneLine(String(ev.url ?? ''))}${ev.error ? ` (${oneLine(String(ev.error))})` : ''}`;
  };
  const page = await client.logs(project.id, { kind, tail });
  if (flagOn(p, 'json') && !flagOn(p, 'follow')) { emit(io, p, page, ''); return 0; }
  if (!page.collecting) io.err('Not collecting: open the project in the Gayflo workbench to start receiving logs.\n');
  for (const e of page.events) io.out(render(e) + '\n');
  if (page.events.length === 0 && page.collecting) io.err('No entries yet.\n');
  if (!flagOn(p, 'follow')) return 0;
  let after = page.next;
  while (!io.signal.aborted) {
    await sleep(1500, io.signal);
    if (io.signal.aborted) break;
    const more = await client.logs(project.id, { kind, after, limit: 200 });
    for (const e of more.events) io.out(flagOn(p, 'json') ? JSON.stringify(e) + '\n' : render(e) + '\n');
    after = more.next;
  }
  return 0;
}

/** One line, control characters removed, so a log line cannot move the cursor or recolour the terminal (T-30). */
export function oneLine(s: string, max = 400): string {
  // eslint-disable-next-line no-control-regex
  const clean = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max) + '…' : clean;
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => { const t = setTimeout(r, ms); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });

// ---------------------------------------------------------------- dev

export async function dev(io: Io, p: Parsed): Promise<number> {
  const { client, cred } = needClient(io, p);
  const { project, dir } = await linkedProject(io, client, cred, p);
  const root = dir ?? resolve(io.cwd);
  const json = flagOn(p, 'json');
  const say = (s: string) => { if (!json) io.out(s + '\n'); };
  const ev = (o: Record<string, unknown>) => { if (json) io.out(JSON.stringify(o) + '\n'); };

  const { files, skipped } = scanFolder(root);
  const remote = await client.files(project.id);
  const plan = planSync(files, remote);
  for (const s of skipped) say(`skipped ${s.path}: ${s.reason}`);

  // Tell apart "local only" from "different" so the person can see exactly what a choice would overwrite.
  const rmap = new Map(remote.map((r) => [r.path, r.sha256]));
  const differs = plan.upload.filter((x) => rmap.has(x));
  const localOnly = plan.upload.filter((x) => !rmap.has(x));
  const push = flagOn(p, 'push');
  const pull = flagOn(p, 'pull');
  if (push && pull) throw new CliError('Choose one of --push and --pull, not both.', 2);

  if (differs.length > 0 && !push && !pull) {
    throw new CliError(`${differs.length} file${differs.length === 1 ? ' differs' : 's differ'} between this folder and "${project.name}":\n${differs.slice(0, 15).map((x) => `  ${x}`).join('\n')}${differs.length > 15 ? `\n  …and ${differs.length - 15} more` : ''}\nNothing was changed. Run again with --push (this folder wins) or --pull (the project wins).`);
  }
  if (pull && differs.length > 0) {
    const r = await pullProject(client, project.id, root, { overwrite: true });
    say(`Downloaded ${r.written.length} file(s) from "${project.name}".`);
  }
  const toSend = pull ? localOnly : plan.upload;
  if (toSend.length > 0) {
    const r = await pushFiles(client, project.id, root, toSend);
    for (const f of r.failed) io.err(`could not upload ${f.path}: ${redactTokens(f.message)}\n`);
    say(`Uploaded ${r.ok.length} file(s) to "${project.name}".`);
    ev({ event: 'uploaded', files: r.ok, failed: r.failed });
  } else say(`"${project.name}" is already up to date (${plan.unchanged} file${plan.unchanged === 1 ? '' : 's'}).`);
  if (plan.remoteOnly.length > 0) say(`${plan.remoteOnly.length} file(s) exist only in Gayflo (not downloaded): ${plan.remoteOnly.slice(0, 5).join(', ')}${plan.remoteOnly.length > 5 ? ', …' : ''}`);

  const { editorUrl } = await client.links(project.id);
  say(`Open in Gayflo: ${editorUrl}`);
  let shareUrl: string | null = null;
  if (flagOn(p, 'share')) {
    const s = await client.createShare(project.id, 24 * 3600);
    shareUrl = s.url;
    say(`Public preview (valid 24 hours): ${s.url}`);
  }
  ev({ event: 'ready', project: project.name, editorUrl, shareUrl });
  await report(client, project.id, say, ev);
  if (flagOn(p, 'no-watch')) return 0;

  say('Watching for changes. Press Ctrl+C to stop.');
  let busy: Promise<void> = Promise.resolve();
  const w = watchFolder(root, (paths) => {
    busy = busy.then(async () => {
      const live: string[] = [];
      for (const rel of paths) {
        const abs = resolve(root, ...rel.split('/'));
        if (existsSync(abs)) live.push(rel);
        else say(`${rel} was deleted here; it stays in Gayflo.`);
      }
      if (live.length === 0) return;
      const r = await pushFiles(client, project.id, root, live);
      for (const f of r.failed) io.err(`could not upload ${f.path}: ${redactTokens(f.message)}\n`);
      if (r.ok.length) { say(`Uploaded ${r.ok.join(', ')}`); ev({ event: 'uploaded', files: r.ok, failed: r.failed }); await report(client, project.id, say, ev); }
    }).catch((e) => io.err(`${redactTokens((e as Error).message)}\n`));
  });
  await new Promise<void>((r) => (io.signal.aborted ? r() : io.signal.addEventListener('abort', () => r(), { once: true })));
  w.close();
  await busy;
  return 0;
}

/** Wait for the build to settle, then say how it went. */
async function report(client: GayfloClient, id: string, say: (s: string) => void, ev: (o: Record<string, unknown>) => void): Promise<void> {
  const until = Date.now() + 60_000;
  await new Promise((r) => setTimeout(r, 300));
  for (;;) {
    const s = await client.state(id).catch(() => null);
    if (!s) return;
    if (s.status !== 'queued' && s.status !== 'building') {
      if (s.status === 'ok') say('Build ok. The preview is up to date.');
      else {
        say(`Build ${s.status}.`);
        for (const d of s.diagnostics.slice(0, 10)) say(`  ${d.file ?? '(project)'}${d.line ? `:${d.line}` : ''} ${oneLine(d.message)}`);
      }
      ev({ event: 'build', status: s.status, diagnostics: s.diagnostics.slice(0, 10) });
      return;
    }
    if (Date.now() > until) { say('Still building after a minute; check the Gayflo workbench.'); return; }
    await new Promise((r) => setTimeout(r, 400));
  }
}

// ---------------------------------------------------------------- real-terminal helpers

export function realPrompt(question: string): Promise<string | null> {
  if (!process.stdin.isTTY) return Promise.resolve(null);
  return new Promise((resolve) => {
    let muted = false;
    const out = new Writable({ write(chunk, _e, cb) { if (!muted) process.stderr.write(chunk); cb(); } });
    const rl = createInterface({ input: process.stdin, output: out, terminal: true });
    process.stderr.write(question);
    muted = true;
    rl.question('', (answer) => { rl.close(); process.stderr.write('\n'); resolve(answer); });
  });
}

export async function realReadStdin(): Promise<string> {
  let s = '';
  for await (const c of process.stdin) s += c;
  return s;
}

export function realOpenUrl(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    // execFile-style spawn with an argument list: the URL is never parsed by a shell.
    const [cmd, args]: [string, string[]] =
      process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try {
      const c = spawn(cmd, args, { stdio: 'ignore', detached: true });
      c.on('error', () => resolve(false));
      c.on('spawn', () => { c.unref(); resolve(true); });
    } catch {
      resolve(false);
    }
  });
}

export { ClientError };
