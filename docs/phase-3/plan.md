# Phase 3 — plan (AI and developer connectivity)

Written to record scope, order and what "done" means. The questions behind it are in [decisions-needed.md](./decisions-needed.md). The owner did not answer them, so the recommended choices were used. They are listed as assumptions below; change any of them and the affected part is redone.

## Scope (milestone M3)

1. Scoped, revocable API keys (RF-17 to RF-19, RF-23).
2. MCP server: read logs, edit files, trigger previews (RF-20).
3. Command line: `gayflo dev`, `gayflo [name] link` (RF-21).
4. VS Code extension (RF-22).
5. Web screens a person needs to use those: create and revoke keys, see and undo what a key did, notice a tool's edit while the editor is open, share logs with a tool.

Out of scope: OAuth and a public HTTPS MCP address (web assistants), LAN mode, a hosted worker, publishing the extension to a marketplace.

## Assumptions

| # | Assumption | Reason | If wrong |
|---|---|---|---|
| P3-1 | First assistants are the ones that can run a local command or reach `127.0.0.1`: Claude Code, Cursor, VS Code Copilot, Codex, Gemini CLI | Claude.ai and ChatGPT need a public HTTPS address and OAuth; Gayflo has no host or domain (Q2, Q3) | Tier 2 (OAuth, public HTTPS) is a separate piece of work after hosting |
| P3-2 | Six scopes; defaults on: read, write, preview, logs | See ADR-032 | Scope list is one file (`packages/core/src/scopes.ts`) and a test matrix |
| P3-3 | 7-day default expiry, 90 max; logs kept 24 h | Short lives limit a leaked key; logs can hold personal data | Constants in `scopes.ts` |
| P3-4 | Logs come from the person's open workbench only | The app runs in their browser; the server never runs it | A headless runner would be needed |
| P3-5 | The CLI is installed with `npm link` from the repo | Nothing is published to npm; no account decided | `npx gayflo` works once it is published |
| P3-6 | The VS Code extension is a `.vsix` you build and install yourself | No marketplace publisher account | Publishing is a Phase 5 task |
| P3-7 | Keys cannot create or delete projects | A tricked agent's worst day should be a bad edit you can undo, not a lost project | Add a scope later |

## Order of work and the test that closes each step

1. Scopes and the authorisation decision (`packages/core`): a test that tries every scope against every action.
2. Key storage, API routes, rate limit, change log with revert, logs store (`packages/db`, `apps/api`): HTTP tests including "a key with every scope still cannot reach a person-only route".
3. Shared client, then MCP (`packages/client`, `packages/mcp`): tests with the real MCP SDK client over stdio and loopback HTTP; prompt-injection strings.
4. CLI (`packages/cli`): tests against a real API; a real child process for `bin/gayflo.mjs`.
5. Web: Connect page, log sharing, external-change notice; axe on each.
6. VS Code extension: tests against a stand-in for the VS Code API, and against the packaged `.vsix`.
7. One end-to-end run in a real browser that does all of it together.
8. Docs and threat model.

## Exit criteria (from doc 06, M3) and result

See the table in [README.md](./README.md).
