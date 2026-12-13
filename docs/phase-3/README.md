# Phase 3 — AI and developer connectivity

Status: **built and automatically tested. NOT run with a real external AI assistant. NOT installed in a real VS Code. NOT run on Windows or a phone.** The plan is [plan.md](./plan.md); the open questions are in [decisions-needed.md](./decisions-needed.md). Decisions: ADR-032 to ADR-038 (doc 09). Threats: T-40 to T-47 (doc 04).

## What you can do now

1. **Make a key.** Sign in, open **Connect tools** (link at the top of the project list and in the workbench). Name it, tick what it may do, pick the projects, choose when it switches itself off. The key is shown **once**. Presets: Reviewer (read, logs), Editor (+ write, rebuild), Editor with sharing.
2. **Use it from a terminal.**

   ```bash
   npm ci
   npm link --workspace @gayflo/cli      # puts `gayflo` on your PATH
   npm run dev                           # in another terminal: the app at http://localhost:3000
   gayflo login                          # paste the key
   mkdir my-app && cd my-app
   gayflo init my-app                    # downloads the project and links the folder (.gayflo/project.json)
   gayflo dev --push                     # uploads on every save; prints the build result
   ```

   `gayflo dev` with no flag only shows what would change. It never deletes files in Gayflo. Other commands: `link`, `open`, `logs`, `token`, `logout [--revoke]`, `mcp`. Every command has `--help` and `--json`. Exit codes: 0 done, 1 failed, 2 wrong usage.
3. **Connect an AI tool that runs on your computer.** `gayflo mcp` prints what to paste; it contains no key (the tool uses your `gayflo login`).

   | Tool | Command | Where it goes |
   |---|---|---|
   | Claude Code | `gayflo mcp --client claude-code` | run the printed `claude mcp add …` line |
   | Cursor, Gemini CLI | `gayflo mcp` | `.cursor/mcp.json` or `~/.cursor/mcp.json`; `.gemini/settings.json` |
   | VS Code Copilot | `gayflo mcp --client vscode` | workspace-root `.mcp.json` or `~/.copilot/mcp-config.json` |
   | Codex | `gayflo mcp --client codex` | `~/.codex/config.toml` |

   The assistant gets only the tools your key's scopes allow: `list_projects`, `list_files`, `read_file`, `write_file`, `delete_file`, `trigger_preview`, `get_build_status`, `get_preview_url`, `read_logs`, `read_network`. Everything it reads comes back marked as untrusted data.
4. **VS Code extension.** `npm run build:vsix` writes `dist/gayflo-0.1.0.vsix`. Install: `code --install-extension dist/gayflo-0.1.0.vsix`. Then in VS Code: **Gayflo: Save API key**, open your folder, **Gayflo: Link this folder to a project**. Saving uploads; build errors appear in Problems; **Gayflo: Show app logs**. See `packages/vscode/README.md`.
5. **Watch and undo.** Everything a key changes is listed under **What your tools did**, with **Undo** (refused if you edited the file since). If a tool edits a project while its editor is open, the editor shows "This project was changed outside this editor" and waits for you to press **Load the changes**.
6. **Logs for a tool.** A tool can read your app's console and network logs only while (a) a key with "Read console and network logs" covers the project and (b) the project is open in the workbench. The workbench shows "Logs are being shared with a connected tool". Revoke the key and sharing stops.

## Verify it

| Claim | Command | Expected |
|---|---|---|
| Types are sound | `npm run typecheck` | no output |
| Unit and integration tests | `npm test` | 22 files, **330** tests pass |
| Design tokens respected | `npm run lint` | `design tokens: 21 files clean` |
| Everything together in a real browser | see below | `38/38 steps passed` |
| The extension packages | `npm run build:vsix` | `Built …/dist/gayflo-0.1.0.vsix` (7 files, ~375 KB) |

The end-to-end run starts its own stack on ports 3300, 4300 and 4400 and needs a Chromium (the sandbox used `node scripts/setup-browser.mjs`; on your own computer set `GAYFLO_CHROMIUM` to a Chrome or Chromium executable). It is Linux-only today. Stop `npm run dev` first.

New end-to-end steps (8): create a key and see the secret once; `gayflo login`, `token` and `init` as real processes; a CLI push, the workbench warning, then **Load the changes**; logs reaching the CLI only while a key and an open workbench exist; the MCP server over real stdio against the real stack; a key refused on person-only routes; activity and **Undo**; **Revoke** stops the CLI and the API.

## M3 exit criteria

| Criterion | Result | Evidence |
|---|---|---|
| Scoped, revocable keys (RF-17 to 19) | **met** | 33 API tests (`apps/api/test/tokens.test.ts`), scope matrix in `packages/core/test` |
| Revoke effective within 5 s | **met: 358 ms** | e2e: from clicking Revoke until the CLI and a direct API call were both refused |
| A key can never do person-only things (G3) | **met** | test with every scope and all projects against every person-only route; e2e |
| MCP: read logs, edit files, trigger previews (RF-20) | **met with the MCP SDK's own client, over stdio and loopback HTTP** | 23 tests; e2e over stdio |
| Prompt-injection text stays data (T-30, T-43) | **reduced, not eliminated** | injection-string tests; the key's scopes are the limit |
| CLI `dev` and `link` (RF-21) | **met** | 50 CLI tests incl. real child processes; e2e. Save to visible in the stage **3.1–3.3 s** with the CLI |
| VS Code extension (RF-22) | **built and packaged; install in real VS Code NOT RUN** | 15 tests: the code against a stand-in for the VS Code API, the packaged `.vsix` contents, and its bundled MCP server started from an empty folder |
| Agents' changes can be seen and undone (RF-23) | **met** | change log tests; e2e Undo |
| One real external assistant connects | **NOT RUN** | the sandbox cannot reach one. Manual steps below |
| Web assistants (Claude.ai, ChatGPT) | **not built** | need public HTTPS and OAuth (hosting, Q2/Q3) |
| Accessibility of new screens | **met** | axe, 0 violations: new-key form, secret reveal, key list, activity, external-change notice |

## Do this on your computer (I could not)

1. Start the app, make a key with the **Editor** preset on one project, and run `gayflo login`, `gayflo init <project>`, `gayflo dev --push`. Change `App.tsx`; the phone in the browser should update within a few seconds.
2. Pick the assistant you use (Claude Code, Cursor, Copilot, Codex or Gemini CLI). Use the table above to connect it, then ask: "List my Gayflo projects, then change the title text in App.tsx and tell me if the build passed." You should see the edit in **What your tools did** and a notice in the editor tab.
3. Click **Revoke**. Ask the assistant again; it must be refused.
4. Install the `.vsix` (step 4 above), save a file, and add a syntax error: it should appear in **Problems**.

Tell me what you saw, especially anything that differs; I will mark the NOT RUN rows with the result.

## What remains

- Real-assistant and real-VS Code runs (above), and Windows, macOS, a real iPhone and Android phone (Q4b).
- OAuth and a public HTTPS MCP address for Claude.ai and ChatGPT: after hosting (Q2, Q3).
- ADR-038 caveat: VS Code is replacing its "Local" agent harness with a "Copilot harness"; I have not verified how the extension's MCP provider behaves there. `gayflo mcp --client vscode` is the fallback.
- Logs need an open workbench (ADR-033); there is no headless source.
- No marketplace publishing for the extension, no npm publishing for the CLI (Phase 5).
- Rate limits are per key; there is still no per-account limit on the editor's own writes (Phase 5 gate).
- LAN mode (Q13), a page-level light/dark switch, merging PR #2: still waiting on you.

## Assumptions worth checking

See [plan.md](./plan.md) P3-1 to P3-7. The two with the most effect: keys default to **7 days** and **cannot create or delete projects**.
