# 01 — Requirements

IDs are stable. Every test, milestone and doc claim refers back to one of them.

## 1. Personas and jobs

| Persona | Job to be done | Success looks like |
|---|---|---|
| **Maya — solo mobile dev** | "Try an idea on my phone without installing Xcode/Android Studio" | Opens link on her phone within 15 min of signing up; edits and sees change |
| **Dev — agency lead** | "Send a client a link to the running app" | Client opens link on iPhone with no install and no account |
| **Ari — AI-assisted dev** | "Let my AI assistant change the app and show me the result" | Agent edits files and triggers preview through a scoped token; Ari can revoke it |
| **Sam — terminal/VS Code user** | "Stay in my editor; use the platform for preview" | `gayflo dev` syncs local files and prints a link |

## 2. Functional requirements

### Core preview (Phase 1)
- **RF-01** A user can create an account and sign in.
- **RF-02** A user can create a project from a template (blank, tabs, list-detail). Templates are TypeScript Expo-style.
- **RF-03** A project is a set of text files, stored versioned; maximum 500 files, 2 MB per file, 20 MB per project.
- **RF-04** In-browser editor with file tree, tabs, TypeScript syntax highlighting, create/rename/delete file, autosave.
- **RF-05** Each save triggers a build; build result (success or diagnostics) is shown within the editor.
- **RF-06** A running preview updates automatically when a new build is published (no manual refresh).
- **RF-07** User can generate a **share link** per project; link opens the running preview on any modern phone browser with no login.
- **RF-08** Share links can be revoked, expire, and optionally be password-protected.
- **RF-09** Build errors display file, line, column, and message; the last good build stays visible.

### Device simulation (Phase 2)
- **RF-10** Preview rendered inside device frames for a defined set of current iPhones and Android phones (doc 12).
- **RF-11** Orientation toggle (portrait/landscape) with correct resize.
- **RF-12** Safe-area insets reflect the selected device and orientation, and are visible to the app via standard APIs.
- **RF-13** Light/dark mode toggle reaching the app through `useColorScheme` / `Appearance`.
- **RF-14** Console panel: `console.log/info/warn/error` and uncaught errors from the preview, with timestamps, levels, filter.
- **RF-15** Network panel: `fetch`/`XMLHttpRequest` from the preview, with method, URL, status, duration, sizes, headers, truncated bodies.
- **RF-16** Logs persist for the preview session and can be cleared and exported.

### Native track (Phase 2.5, scope pending Q5; **superseded 2026-12-07 by ADR-041: Gayflo is web-only, no Expo Go or native builds are planned**)
- **RF-17** *(not planned, ADR-041)* Project can be opened on a real device via Expo Go through a QR code.

### AI and developer connectivity (Phase 3)
- **RF-18** Users can create API tokens with scopes (`project:read`, `project:write`, `preview:trigger`, `logs:read`), per-project restriction, expiry; shown once; stored hashed.
- **RF-19** Tokens can be listed, renamed, and revoked; revocation takes effect within 5 s.
- **RF-20** MCP server exposing tools: `list_projects`, `read_file`, `write_file`, `list_files`, `delete_file`, `trigger_preview`, `get_preview_url`, `read_logs`, `read_network`, `get_build_status`.
- **RF-21** CLI: `gayflo login`, `gayflo init`, `gayflo link [name]`, `gayflo dev`, `gayflo logs`, `gayflo open`, `gayflo token`, `gayflo logout`.
- **RF-22** VS Code extension: sign in with token, link folder to project, sync on save, status bar preview state, output channel for logs, command "Open preview".
- **RF-23** Every agent/CLI/extension action is recorded in an audit log visible to the user.

### Documentation (Phase 4)
- **RF-24** Docs site: quickstart, iOS setup, Android setup, connecting AI agents, CLI reference, troubleshooting.
- **RF-25** Each docs page has a "verified on" stamp: product version, date, and the tester's result.
- **RF-26** CLI reference is generated from the CLI's own command definitions, so it cannot drift.
- **RF-30** A valid share link can be added to a phone's Home Screen: the page offers a web app manifest and icons (ADR-041). Only the web preview is installed; it is not a store app.

### Hardening (Phase 5)
- **RF-27** Quotas and rate limits per user, project, token, and IP.
- **RF-28** Account deletion removes projects, tokens, logs, artifacts within 30 days.
- **RF-29** Operator dashboard: worker health, queue depth, error rate.

## 3. Non-functional requirements

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-01 | Edit → visible change (web preview, same region) | p95 ≤ 1.5 s, p50 ≤ 600 ms | Timed e2e test, 100 edits |
| NFR-02 | Cold project open → first render | p95 ≤ 4 s | e2e |
| NFR-03 | Share link first load on 4G profile | ≤ 3 s, ≤ 400 KB gzip shell (excl. app bundle) | Lighthouse / WebPageTest-style throttle |
| NFR-04 | Concurrent live previews per worker | ≥ 20 (target; measured in M1) | Load test |
| NFR-05 | Platform availability | 99.5% monthly (post-launch) | Uptime monitor |
| NFR-06 | WebSocket reconnect | auto within 10 s with backoff, no lost final state | Chaos test: kill socket |
| NFR-07 | Accessibility (platform UI) | WCAG 2.2 AA; keyboard-complete editor chrome | axe + manual |
| NFR-08 | Security | Gates G0–G5 in doc 10 | Evidence per gate |
| NFR-09 | Privacy | No source code or logs in third-party analytics; user data deletable | Review + test |
| NFR-10 | Observability | Structured logs, request IDs, build/worker metrics | Inspect |
| NFR-11 | Reproducibility | `npm ci && npm test && npm run dev` works from a clean clone | CI + fresh clone test |
| NFR-12 | Browser support | doc 12 | Manual + Playwright |
| NFR-13 | Offline resilience of editor | Unsaved edits survive a tab crash (local draft) | e2e |
| NFR-14 | Reduced motion | All animation respects `prefers-reduced-motion` | Test |

## 4. Fifteen-minute onboarding budget (goal 4)

Budget for a first-time user, Node 22 installed, one phone:

| Step | Budget | Measured by |
|---|---|---|
| Open docs, read intro | 1:00 | Timed walkthrough |
| Sign up | 1:30 | |
| Create project from template | 0:30 | |
| First edit visible in browser frame | 1:00 | |
| Scan QR / open share link on phone | 2:00 | |
| Edit text; see it change on phone | 1:00 | |
| Install CLI, `gayflo login`, `gayflo link` | 3:00 | |
| Connect an AI agent (token + MCP config) | 3:00 | |
| **Total** | **13:00** | 2:00 contingency = 15:00 |

Failures during the walkthrough are logged against the exact doc paragraph and fixed before Phase 4 closes.

## 5. Acceptance criteria per phase

| Phase | Done when |
|---|---|
| 1 | RF-01…09 pass an automated e2e; NFR-01 measured; link opens on one real iPhone and one real Android phone (**needs Q4**) |
| 2 | RF-10…16 pass; frames match doc 12 sizes; screenshots compared; real devices checked |
| 3 | RF-18…23 pass; token scope tests prove denial; MCP conformance run against a real MCP client; extension packaged `.vsix` installs in VS Code |
| 4 | Every page followed from scratch by a person who didn't write it; times recorded; each claim linked to a test or screenshot |
| 5 | All gate G5 evidence collected; container isolation verified (**needs Q2**) |

## 6. Non-goals (v1)

- Building signed store binaries in the platform (post-Phase 5, needs Q5/Q6).
- Running arbitrary npm packages with native modules in web preview.
- Real-time multi-user co-editing (single editor at a time, last-writer-wins with conflict warning).
- Android/iOS emulator streaming (video) — we render a web preview in frames instead.
- Git hosting. Import/export via zip; Git integration is later.
