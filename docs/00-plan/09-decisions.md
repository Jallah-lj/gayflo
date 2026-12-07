# 09 — Architecture decision records

Format: **Decision · Reason · Rejected alternatives · Consequences · Reverse by**. Status `Proposed` until you accept the plan.

### ADR-001 — Mobile runtime: React Native + Expo + TypeScript (confirmed)
**Reason:** one TS codebase; Expo supplies the native-track path (Expo Go, dev builds, EAS); matches your proposed stack. **Rejected:** Flutter (Dart, no web-preview reuse of RN skills), native twins (violates "one codebase"). **Consequences:** web preview is via react-native-web, not native (R-01). **Reverse:** large — treat as fixed.

### ADR-002 — Platform web app: Next.js + TypeScript + Tailwind (confirmed)
**Reason:** requested; SSR for docs and marketing, app router for workbench. **Rejected:** Vite SPA (would need a second solution for docs SEO). **Consequences:** Tailwind theme is *overridden* to the design tokens (no default palette). **Reverse:** medium.

### ADR-003 — Web preview bundler: esbuild + react-native-web, not Metro (refines the stack)
**Reason:** esbuild bundles in tens of ms and doesn't execute project code; Metro is heavy, executes `metro.config.js`, and needs per-project `node_modules`. NFR-01 (≤ 1.5 s) is not realistic on 2 vCPU with Metro. **Rejected:** Metro for web (slow, unsafe without containers); Vite dev server per project (a process per project). **Consequences:** a dependency allow-list and shims; not every Expo module works in preview. **Reverse:** swap `Bundler` implementation; gated by the R-02 spike.

### ADR-004 — Worker isolation behind a `WorkerRuntime` interface; `process` now, `container` for launch
**Reason:** no Docker here (measured); interface keeps code unchanged. **Rejected:** claiming process isolation is secure; blocking all work until containers exist. **Consequences:** startup guard (R-03); public launch gated on G5. **Reverse:** configuration.

### ADR-005 — Database: PostgreSQL via Drizzle; PGlite for local dev
**Reason:** requested Postgres; none installed; PGlite runs real Postgres SQL in-process. **Rejected:** SQLite (dialect drift), a mocked repository (hides SQL bugs), Supabase now (vendor coupling before Q12 answered). **Consequences:** CI must run migrations on real Postgres before launch (R-13). **Reverse:** change the Drizzle driver.

### ADR-006 — API: Fastify + Zod, REST + one WebSocket endpoint
**Reason:** fast, schema-first validation, first-class TypeScript; `ws` is minimal and auditable. **Rejected:** tRPC (poor fit for CLI/MCP/third-party clients), GraphQL (overkill), Socket.IO (custom protocol, bigger surface). **Consequences:** OpenAPI generated from Zod schemas for CLI/docs. **Reverse:** medium.

### ADR-007 — Live sync: push "publish rev N", client re-mounts; Fast Refresh later
**Reason:** deterministic and testable; HMR state preservation is risky (R-06). **Consequences:** state is lost on reload in Phase 1; the UI says so. **Reverse:** add HMR transport on the same channel.

### ADR-008 — Preview served from a separate registrable domain, per-project subdomain
**Reason:** the browser's same-origin policy is the strongest boundary we have against user-authored JS (T-03/04). **Rejected:** path-based `/preview/<id>` on the app domain. **Consequences:** needs Q3 (domain + wildcard TLS); local dev uses distinct localhost ports/hostnames. **Reverse:** not recommended.

### ADR-009 — Tokens: opaque random, prefix `gfl_`, SHA-256 at rest, scoped
**Reason:** immediate revocation, no secrets in token body; high-entropy random makes fast hashing appropriate. **Rejected:** JWT (revocation latency, scope leakage), OAuth-only (needs registration, Q8). **Consequences:** DB lookup per request (cached ≤ 5 s). **Reverse:** can add OAuth on top.

### ADR-010 — Auth for humans: magic-link email code + HttpOnly cookie session
**Reason:** no passwords to store/breach; no OAuth app setup needed. **Rejected:** passwords (more security work), social login first (Q1 open). **Consequences:** needs an email transport; dev prints codes to the console, never in prod. **Reverse:** add providers.

### ADR-011 — Editor: CodeMirror 6
**Reason:** small, modular, accessible, good mobile behaviour, easy to theme with our tokens. **Rejected:** Monaco (≈ 5 MB, heavy on phones, harder to theme). **Consequences:** TS language features are limited to syntax highlighting + lint diagnostics from the build (no full TS server in Phase 1). **Reverse:** medium.

### ADR-012 — MCP: official TypeScript SDK; stdio + streamable HTTP; thin adapter over the public API
**Reason:** one authorization path (the API), so MCP can't gain privileges the API lacks. **Consequences:** MCP tool tests are API tests plus a protocol test. **Reverse:** low.

### ADR-013 — CLI in TypeScript (`commander`), published to npm; credentials in OS keychain with 0600 file fallback
**Reason:** same language and types as the API client; npx-installable. **Consequences:** CLI reference is generated from the command tree (RF-26). **Reverse:** low.

### ADR-014 — Monorepo with npm workspaces (no pnpm/turbo initially)
**Reason:** npm 10 is installed; fewer moving parts for a newcomer's 15-minute path. **Rejected:** pnpm/Nx/Turborepo (extra tool to install). **Reverse:** easy.

### ADR-015 — Fonts and assets self-hosted via npm
**Reason:** egress limits, privacy, performance. **Consequences:** Latin subsets only in v1.

### ADR-016 — Test strategy: Vitest unit/integration, Playwright e2e, plus manual real-device log
**Reason:** automated wherever possible; the real-device claim is a **human-recorded** artifact (`docs/qa/device-runs/*.md`), never inferred. **Consequences:** CI can't give a "tested on iPhone" green tick (R-05). **Reverse:** add a device cloud if Q4/Q-budget allows.


## Phase 1 implementation decisions (added 2026-12-07)

### ADR-017 — Preview server is a separate process and origin with a two-layer sandbox
**Reason:** user code must never share an origin with the signed-in app (T-03). The preview origin serves a fixed shell; the user's bundle runs in a nested iframe with `sandbox` and **no** `allow-same-origin` (opaque origin, no cookies or storage). **Consequences:** the shell relays `rendered` timings; `Stage` refuses to render if the preview origin equals the app origin. **Rejected:** one origin with a path prefix (any XSS in user code reads the session).

### ADR-018 — Share links are capability URLs; the server stores only a hash; revocation is pushed
**Reason:** 128-bit random tokens, hashed with SHA-256, never in HTML or logs; unknown, expired and revoked tokens return a byte-identical 404 (no oracle). Preview serves only the *current* published hash for a token. Revocation closes viewer sockets with code 4410 (measured 37–49 ms to the viewer in e2e). **Consequences:** a copied link cannot be re-shown; the UI says so. Guess limiter counts failed lookups per IP only.

### ADR-019 — Editor auth for the WebSocket is a one-use ticket
**Reason:** WebSocket upgrades cannot carry the cookie to a different origin safely, and tokens in URLs leak into logs. The page fetches a ticket over the cookie-authenticated API and sends it in the first frame (5 s timeout, 4 KB frame cap). **Consequences:** Next rewrites don't proxy WebSockets, so the browser connects straight to `NEXT_PUBLIC_API_WS_ORIGIN`; the API checks `Origin` against `ALLOWED_ORIGINS`.

### ADR-020 — Paths are rejected, never sanitised
**Reason:** silent rewriting causes collisions and traversal bugs. Allowed extensions `.ts .tsx .js .jsx .json .md .txt`; depth ≤ 8; NFC only. Limits: 500 files, 2 MB per file, 20 MB per project.

### ADR-021 — Failed builds never replace the published build
**Reason:** viewers should not see a broken app because the author is mid-keystroke (RF-09). Diagnostics go only to the author's editor socket; viewers receive `publish` frames only.

### ADR-022 — Bundler allow-list with readable failures
**Reason:** react-native-web covers a subset of React Native. Supported imports are an explicit list; anything else yields "`x` isn't supported in web preview yet. Supported imports: …" instead of a stack trace. Missing named exports are pre-checked because esbuild silently ignores them. **Known behaviour:** an *unused* TypeScript import is removed by esbuild before resolution, so it raises no error (documented; the e2e test uses the import).

### ADR-023 — Development sign-in echoes the code on screen
**Amends ADR-010.** There is no email transport in Phase 1, so `DEV_ECHO_CODE=1` returns the code to the sign-in page. The API refuses to start with it in `NODE_ENV=production`. **Still open:** email provider (Q-list).

### ADR-024 — Design tokens are enforced by tooling, not goodwill
**Reason:** Tailwind v4 `@theme` resets colours, spacing, radii, type sizes and shadows, so an off-scale class does nothing; `npm run lint` fails on raw hex colours, gradients, shadows, emoji icons and off-scale spacing (self-tested with a deliberately bad file).

### ADR-025 — Editor autosave debounce is 150 ms (`EDITOR.saveDebounceMs`)
**Reason:** with 350 ms the measured NFR-01 p50 was 642 ms (target 600), so it was a miss; at 150 ms it is 437 ms. The constant is shared by the editor and the benchmark so they cannot drift. **Cost:** more PUTs while typing; build coalescing bounds server work, but there is **no per-user write rate limit yet** (Phase 5 gate).

### ADR-026 — Device simulation is a pure function of (device, orientation, scheme)
**Reason:** `resolveEnvironment` in `packages/devices` returns the frame size, injected environment and weakest-source label from one selection, so the frame, the app and the tests cannot disagree. The app frame is laid out at the device's **logical** size and scaled with a CSS transform, so `Dimensions`, media queries and flex behave as on the phone; only the on-screen magnification changes. **Cost:** a very small stage shows a small phone (scale floor 0.1).

### ADR-027 — Every catalogue fact carries a provenance level and a check date
**Reason:** doc 12 was written from memory and was stale; the makers' pages give pixel counts but not logical sizes or insets. Levels `vendor` / `derived` / `secondary` / `estimate`, a test that refuses unsourced or mislabelled facts, and a UI line showing the weakest level keep an estimate from passing as a spec. The catalogue is a typed TypeScript module, not JSON (amends doc 12 §2): the compiler checks its shape. **Open:** insets stay unmeasured until Q4b.

### ADR-028 — The app frame is told about the device by `postMessage`, and is patched before the app loads
**Reason:** the frame keeps its opaque origin (ADR-017 sandbox), so nothing can reach into it. A script compiled from `apps/preview/src/appframe.client.ts` runs first and (a) answers `matchMedia('(prefers-color-scheme: …)')` and `devicePixelRatio` for the simulated device, firing `change` so react-native-web's `Appearance` updates live, (b) holds an insets store read by our `react-native-safe-area-context` and `SafeAreaView` (vendor bundle, toolchain `gf2`), (c) captures logs. Rotation and appearance changes apply **without reloading the app**. **Limit:** only the simple queries `(prefers-color-scheme: dark|light)` are simulated; a compound query still sees the real browser.

### ADR-029 — Bridge trust: nothing leaves the shell until the workbench is verified
**Reason:** only the author's own workbench (`kind=stage`) may receive logs; share links never do. The shell accepts workbench messages only if `ev.source === parent` **and** `ev.origin` is in the allow-list the server wrote into the page (the same list as CSP `frame-ancestors`), replies with an exact target origin, and ignores everything from other windows. The workbench in turn accepts only its own iframe window at the preview origin. Both ends rebuild messages field by field (`sanitizeEnv`, `sanitizeEvents`). Hostile forged messages from the app are an e2e test.

### ADR-030 — Logs: bounded at every hop, redacted by name, plain text only
**Reason:** the app is untrusted code. Per second the app frame accepts at most 2,000 events (the rest are counted as *dropped*); a batch is at most 200 events every 100 ms; the shell truncates strings and bodies (4 KB text, 2 KB bodies, 40 headers); the workbench keeps 2,000 console and 1,000 network rows (older rows are counted as *discarded*), repaints at most five times a second and puts at most 300 rows in the DOM. `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key` and `x-auth-token` values are replaced by `[redacted]` in the app frame **and again in the shell**, so an export never holds them. Rows are React text nodes. **Deviation from G2:** the gate allows a "show credentials" toggle; there is none (stricter).

### ADR-031 — Logs live for the workbench tab session (A19), not on the server
**Reason:** RF-16 says "persist for the preview session". They survive rebuilds, reloads of the preview and switching files; they are lost on a page reload. Server-side log storage is a Phase 3 decision because the MCP `read_logs` tool needs it, and it brings retention and privacy questions that should be answered once.

