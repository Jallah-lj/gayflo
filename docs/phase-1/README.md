# Phase 1 — Core preview

Status: **built and automatically tested; NOT yet tested on a real iPhone or Android phone** (blocked on Q4b and Q13, see the checkpoint).

## Run it (from a fresh clone)

Requires Node 22.18 or newer and npm 10. No Docker, no database server, no accounts.

```bash
npm ci
npm test                 # 157 unit and integration tests
npm run dev              # app http://localhost:3000, preview http://127.0.0.1:4100, API 127.0.0.1:4000
```

Open http://localhost:3000, enter any email, press **Continue**, then **Fill it in** and **Sign in**. No email is sent in Phase 1; the six-digit code is shown on the page (development mode only; the API refuses to start with that switch in production).

Then: **New project**, pick a template, **Create and open**. Edit `App.tsx`; the app on the right updates. **Share** creates a link and a QR code.

Why two host names (`localhost` and `127.0.0.1`)? Browsers scope cookies to a host name, not a port. Keeping the preview on a different host name stops the session cookie from ever being sent to the preview server. The editor refuses to show the preview if the two host names match.

`npm run dev -- --expose` binds `0.0.0.0` for a browser on another machine. It is a development convenience only; read the warning at the top of `scripts/dev.mts` first. It is **not** the answer to Q13 until you choose.

## Verify it

| Claim | Command | Expected |
|---|---|---|
| Types are sound | `npm run typecheck` | no output |
| Unit and integration tests | `npm test` | 11 files, 157 tests pass |
| Design tokens respected | `npm run lint` | `design tokens: 15 files clean` |
| Full user flow in a real browser | `node scripts/setup-browser.mjs` once, then `LD_LIBRARY_PATH=/tmp/al2023x/lib npm run e2e` | `19/19 steps passed` (add `E2E_SCHEME=dark` for dark mode) |
| Edit-to-visible latency (NFR-01) | `LD_LIBRARY_PATH=/tmp/al2023x/lib npm run bench:latency` | table with p50, p95, max over 100 edits |

The e2e run covers: sign-in, project creation and name validation, first build rendering in the stage, a working button inside the app, an edit appearing in the stage, a syntax error (build fails, error underlined, stage keeps the last good app), recovery, an unsupported import with a readable message, a hostile app trying to reach the parent page, cookies, storage and the API (all blocked), share link creation with QR code, a cookie-less phone-sized viewer opening the link and receiving live edits, instant revocation, project deletion, all three templates, and axe accessibility checks on four screens.

## Measured results (2026-12-07; 2 vCPU / 3 GB sandbox; headless desktop Chromium 158; loopback network)

| Measure | Result | Target |
|---|---|---|
| Edit saved → visible in the viewer (100 edits, 5 warm-up excluded) | p50 287 ms, p95 495 ms, max 561 ms | |
| Typed in the editor (adds the 150 ms autosave delay) | **p50 437 ms, p95 645 ms**, max 711 ms (first run); p50 447 ms, p95 693 ms, max 776 ms (second run). Expect about ±10% between runs. | NFR-01: p50 ≤ 600, p95 ≤ 1500: **met on this setup** |
| Same, before shortening the autosave delay from 350 ms to 150 ms | p50 **642 ms** (missed), p95 866 ms | ADR-025 |
| Worker build (spawned process) | p50 132 ms | |
| In-process template builds | 9, 12, 10 ms (blank, tabs, list-detail) | |
| Revoke → viewer cut off | 37–49 ms | T-01: well under 1 s |

These numbers do **not** include a phone's CPU, a mobile network, or a deployed server. Repeat on the real devices before quoting them.

## Security evidence (docs/00-plan/04-threat-model.md)

| Threat | Status | Evidence |
|---|---|---|
| T-01 guessing share links | tested | `preview.test.ts` (byte-identical 404s, revocation) and `api.test.ts` |
| T-02 path traversal | tested | `paths.test.ts` (42 cases), `api.test.ts` |
| T-03 hostile preview code steals the session | tested | e2e "hostile app" step: parent, top, cookie, localStorage, credentialed fetch to the API and to the web app all blocked; session cookie not scoped to the preview host |
| T-04 one project attacks another | **mitigated differently, not as planned** | The plan used a sub-domain per project, which needs a domain (Q3). Phase 1 gives every app an opaque-origin sandbox (no `allow-same-origin`), so apps cannot read each other or the preview origin. The same e2e probe covers it. A per-project origin is still the right end state. |
| T-05 compile DoS | partly tested | worker wall-clock kill is tested; **no load test yet** |
| T-07 arbitrary imports | tested | `bundler.test.ts` |
| T-10 CSRF | **deviation** | The plan says SameSite plus a CSRF token plus an Origin check. Built: `SameSite=Lax` plus an Origin check on every cookie-authenticated mutation (tested). There is **no separate CSRF token**. Accepted for Phase 1; revisit before launch. |
| T-11 WebSocket hijack | tested | `ws.test.ts` (bad Origin 403, hello timeout, bad ticket, oversize frame) |
| T-12 sign-in brute force and enumeration | tested | `api.test.ts` |

## Known limits (honest list)

- Chromium only. No Safari or WebKit run exists (R-05).
- The workbench is a three-pane desktop layout. It has not been designed or tested for phone-width screens. The **share link viewer** is the phone-facing page.
- Accessibility: axe-core (WCAG 2.1 A and AA) passes on sign-in, new project form, workbench and share panel, in light and dark. Axe finds only part of the problems. No manual keyboard-only or screen-reader pass has been done.
- The preview app follows the viewer's light or dark setting; dark mode of the *preview app* is not asserted by a test.
- No per-user rate limit on file writes (build coalescing bounds the work). Add before launch (Phase 5 gate).
- No email delivery, no production deployment, no OAuth. Waiting on Q1, Q2, Q3.
- Unused TypeScript imports are dropped by esbuild before resolution, so `import { X } from 'unsupported'` with `X` unused raises no error (ADR-022).
- The process worker is not isolation against hostile users (R-03). The API refuses non-loopback binding unless `ALLOW_UNSAFE_WORKER=1`.

## Checkpoint

**BUILT**
- Packages: core, db (PGlite and Drizzle), storage, bundler (esbuild and react-native-web), templates (three).
- Apps: worker, API (REST and WebSocket), preview server (sandboxed shell, capability links, passwords, revocation), web workbench (sign-in, projects, CodeMirror editor with inline build errors, file tree, live stage, share panel with QR).
- Scripts: `dev`, `e2e`, `bench:latency`, `lint`, `setup-browser.mjs`.
- 157 automated tests, a 19-step browser run, an accessibility scan, a 100-edit latency benchmark.
- ADR-017 to ADR-025 in `docs/00-plan/09-decisions.md`; template results in `spike-r02.md`.

**VERIFY** — the table above. A fresh clone passed `npm ci`, `npm test` (157) and served all three healthy ports from `npm run dev` within 6 seconds.

**REMAINS**
1. **Real-device check on one iPhone and one Android phone** (the quality bar for this milestone). Needs your answers to Q4b (models and OS versions) and Q13 (how a phone reaches the link with no domain). Until then the claim "viewable on iOS and Android" is **unproven**.
2. Phone-width layout for the workbench, if you want to edit on a phone (not in the requirement as written; say so if you do).
3. Manual keyboard and screen-reader pass.
4. Write rate limit, load test for T-05, CSRF token decision (see table).
5. Email transport (Q1/Q2) and any deployment (Q2/Q3).

**RED**
- **R-05 (no real-device evidence)** is now the biggest gap: everything above ran in desktop Chromium.
- R-01 and R-02: the web preview runs react-native-web, not native code. The UI says so. R-02 is retired only for the 28 React Native imports and the three templates tested.
- R-03: the process worker is not hostile-user isolation; public hosting needs the container runtime (Q2).
- R-20 unchanged.

## Questions still open

- **Q13 (blocks the phone demo):** how should a phone reach the share link? (a) LAN mode behind a flag, isolated by port; (b) the sandbox's `*.e2b.app` proxy hosts, development only; (c) wait for a domain (Q3). My recommendation: (a) and (b), both development only.
- **Q4b:** the exact iPhone and Android models and OS versions.
- Non-blocking: Q1, Q5–Q11, defaults in `docs/00-plan/08-assumptions-and-questions.md`.
