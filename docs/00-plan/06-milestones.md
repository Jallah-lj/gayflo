# 06 — Milestones

Effort is in focused engineer-days (ed) and is an **estimate with ±40 % uncertainty**, not a commitment. Each milestone ends with the checkpoint shape: **BUILT / VERIFY / REMAINS / RED**.

## Overview

| M | Name | Maps to phase | Effort | Gate | Depends on |
|---|---|---|---|---|---|
| M0 | Plan | 0 | done | G0 | — |
| M1 | Core preview | 1 | 15–20 ed | G1 | G0 accepted; Q3/Q4 for public + real-device parts |
| M2 | Device simulation | 2 | 10–14 ed | G2 | M1 |
| M2.5 | Native track (Expo Go) | 2 (extension) | 6–8 ed | G2.5 | M2, **Q2, Q5**, container runtime |
| M3 | AI + developer connectivity | 3 | 14–18 ed | G3 | M1 (M2 for log tools) |
| M4 | Documentation site | 4 | 8–10 ed | G4 | M1–M3 stable |
| M5 | Hardening + launch | 5 | 12–16 ed | G5 | **Q2, Q3, Q9**, all above |

Phases run strictly in order; M2.5 is only started on explicit approval because it hinges on Q2/Q5.

## M0 — Plan
**BUILT:** docs 00–12 in `docs/00-plan/`.
**VERIFY:** read 08 first; confirm or amend each assumption; answer blocking questions Q2–Q5.
**REMAINS:** all product code.
**RED:** nothing is built or tested. Package versions were checked to exist on npm but not run together. Device specs in doc 12 are unverified.
**Answered:** Q4 (both phones, models pending), Q2 (undecided), Q3 (no domain), Q12 (no connectors).
**Still open:** Q4b, **Q13 (blocks the Phase 1 phone demo)**, plus non-blocking Q1, Q5–Q11.
**Exit:** you accept or amend the plan and answer Q13.

## M1 — Core preview
**Scope:** monorepo scaffold (doc 11); API (auth, projects, files, builds, share links); PGlite + Drizzle schema; worker (process runtime + startup guard R-03); esbuild web bundler with RN-web alias and allow-list; WS hub; Next.js workbench with CodeMirror 6 editor, file tree, stage iframe; share viewer page; three templates; design tokens applied.
**Order of work:**
1. **Spike (day 1–2):** build all templates with `react-native-web@0.21.4` + `react-native@0.88.1` types; publish the support table (R-02). Stop and re-plan if > 3 gaps.
2. Schema + auth + project/file CRUD with authorization function and tests.
3. Bundler + worker + build queue with coalescing.
4. WS hub + preview shell + live reload + `rendered` ack metric.
5. Editor UI, share links, revoke.
6. e2e (Playwright), latency benchmark, security tests from G1.
**Exit criteria:**
- [ ] RF-01…09 covered by passing automated tests
- [ ] NFR-01 measured: 100 edits, results table with hardware noted
- [ ] T-01, T-02, T-03, T-04, T-05, T-10, T-11, T-12 tests pass
- [ ] Share link opened on one real iPhone and one real Android phone — **needs Q4; otherwise recorded as NOT RUN**
- [ ] Fresh clone → `npm ci && npm test && npm run dev` works (NFR-11)
**Demo:** edit a string in the browser; the framed preview and a phone on the share link update.

## M2 — Device simulation
**Scope:** device catalogue (verified against vendor specs; A13), SVG frames, orientation, safe-area injection, dark-mode bridge, console and network capture (instrumented bridge in preview shell), log persistence/export.
**Exit criteria:**
- [ ] RF-10…16 pass e2e
- [ ] Each frame's logical size and insets match the verified catalogue (snapshot test)
- [ ] `useSafeAreaInsets`, `useColorScheme`, `Dimensions` return the selected device's values in the preview (test app prints them)
- [ ] Console/network capture: 1,000 events/s doesn't freeze the UI (ring buffer)
- [ ] Real-device comparison of safe area & dark mode — **needs Q4**
**Demo:** rotate an iPhone frame; the app re-lays-out; a failing `fetch` shows in Network.

## M2.5 — Native track (conditional)
Only after Q2/Q5 answered and a container runtime is available. Expo dev server in container, QR → Expo Go. Metro/`npm install` never runs in the `process` runtime.

## M3 — AI and developer connectivity
**Scope:** token CRUD + scopes + restriction + expiry + revoke; auth middleware; audit log UI + revert; MCP server (stdio and streamable HTTP, per Q8); CLI (`login`, `init`, `link`, `dev`, `logs`, `open`, `token`, `logout`); VS Code extension (`.vsix`).
**Exit criteria:**
- [ ] Scope-denial matrix: every (scope × tool) pair tested allow/deny
- [ ] Revoked token rejected ≤ 5 s on API **and** open WS/MCP sessions
- [ ] MCP tools exercised by a real MCP client (SDK client + one external assistant if Q8 allows)
- [ ] Prompt-injection fixtures (T-30): agent-visible logs containing hostile instructions cannot cause token minting; destructive calls are audit-logged and revertible
- [ ] CLI: all commands have `--help`, exit codes documented, `--json` output
- [ ] Extension installs from `.vsix` on a clean VS Code profile — **needs a machine with VS Code** (see Q-list addendum in doc 12)
**Demo:** an AI assistant changes a screen's colour via MCP; preview updates; user revokes token; next call fails.

## M4 — Documentation site
**Scope:** docs app (same design system), pages: Quickstart, iOS setup, Android setup, Connect AI agents, CLI reference (generated), Troubleshooting, Limits & web-vs-native.
**Exit criteria:**
- [ ] Every page followed from scratch by a person who did not write it, timed; Quickstart ≤ 15:00
- [ ] Each page carries "verified on `<version>` `<date>` by `<name>`: pass/fail"
- [ ] Each factual claim is linked in a **claims table** to a test, a command output, or a screenshot
- [ ] Broken-link check, snippet-execution check in CI
- [ ] CLI reference diff test (generated vs committed)
**Demo:** a newcomer goes from zero to phone preview using only the docs.

## M5 — Hardening and launch
**Scope:** container worker runtime, per-user quotas and rate limits, abuse tooling, backups and restore drill, load test, pen-test-style review, privacy/deletion flow, status page, runbooks.
**Exit criteria:** all of G5 (doc 10).

## Risk-driven reordering rules
- If the day-1 spike (R-02) fails, M1 stops; re-plan the bundler before anything else.
- If NFR-01 p95 > 1.5 s after M1, no M2 work starts until a profile and fix plan exist.
- If the 15-minute walkthrough exceeds 20:00 in M4, the product is simplified before docs are polished.

## M1 status (2026-12-07)
Built and automatically verified; the real-device exit criterion is **not met**. See `docs/phase-1/README.md` for the checkpoint (BUILT / VERIFY / REMAINS / RED), measured NFR-01 results and the security evidence table. Two deviations from this plan are recorded there: T-04 mitigated by sandbox instead of sub-domains (no domain, Q3) and T-10 without a separate CSRF token.

## M2 status (2026-12-07)
Built and automatically verified in headless desktop Chromium; the real-device criterion is **not met** (Q4b). See `docs/phase-2/README.md`. Deviations from the scope above: the catalogue is a typed TypeScript module, not `catalogue.json`; logs persist for the tab session, not on the server (ADR-031); the Galaxy S26+ and Pixel 10a are not in the catalogue.

## M3 status (2026-12-07)
Built and automatically verified; real external assistant and real VS Code install are **not run**. See `docs/phase-3/README.md`. Deviations from the scope above: six scopes instead of four (ADR-032); logs reach tools only while a workbench is open (ADR-033); web assistants (OAuth over public HTTPS) wait for hosting.

## M4 status (2026-12-07)
Built and checked by the author. **The exit criterion that matters is not met: no one but the author has followed any page.** See `docs/phase-4/README.md`. What exists: seven pages plus an index, with the stamp on each; the CLI reference generated with a diff test; a claims table (58 rows; 3 are `NOT VERIFIED`); link, code-block and claims checks (`npm run verify:docs`); a browser walk of the quickstart (`npm run docs-walk`); LAN mode so a phone can open a preview. Not met: the timed run by a newcomer (quickstart target 15:00), a real iPhone and Android phone, a real VS Code install. CI file written but never run on GitHub.

