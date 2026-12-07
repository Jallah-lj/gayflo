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


### ADR-032 — Six scopes; a key names its projects; seven days by default
**Reason:** doc 03 had four scopes. Two risks were not covered: deleting files (`project:delete`, off by default) and publishing the app to anyone with a link (`share:manage`, off by default; split from `preview:trigger`). The other four (`project:read`, `project:write`, `preview:trigger`, `logs:read`) are on in the form. A key must list its projects or say "all my projects" explicitly; a project that is not the owner's is refused (`bad_project`), and a project outside the list answers 404 (it does not reveal that it exists). Secret `gfl_` + 32 URL-safe characters; only its SHA-256 is stored, the first 10 characters are kept for the list. **Reconciles doc 03:** the data model said "default 90 days" and the threat model T-33 said 7 days. The form defaults to **7 days** and allows up to **90**; doc 03 is amended. At most 25 active keys per person. Rate limit per key: 60 writes and 600 reads a minute, `429` with `Retry-After`. Keys cannot create or delete projects, manage keys, set share passwords, read the activity list, or revert; those stay with the signed-in person (tested for every route). **Cost:** a key that needs a new project must be recreated.

### ADR-033 — Logs reach tools only while a key can read them and the project is open in a workbench
**Reason:** the running app exists only in the person's browser (no cloud worker runs it), so the browser is the only source of logs. The workbench asks the API every 5 s whether any active `logs:read` key covers the project (`logs/status`) and uploads events only then; with no such key nothing leaves the browser, and revoking the key stops uploads within one poll. The server sanitises again (never trusts the browser), keeps 2,000 console and 1,000 network rows per project, and deletes rows after **24 hours** (doc 03 said 7 days; shorter, because logs can hold data the app handled). A tool that reads logs while no workbench is open gets an empty page with `collecting: false` and is told why. Supersedes ADR-031's "Phase 3 decides". **Cost:** an agent cannot see logs from a preview nobody has open; a headless runner is later work.

### ADR-034 — Revoke, expiry and suspension apply on the next request
**Reason:** a key is looked up on every request (one indexed hash lookup), nothing is cached, and keys hold no sockets, so there is no session that outlives revoking. Requirement: effective within 5 s. Measured in the e2e: **358 ms** from the Revoke click until both the CLI and a direct API call were refused. The MCP server and the CLI do not cache keys either.

### ADR-035 — MCP: stdio and loopback HTTP now, scope-filtered tools, results marked as untrusted
**Reason:** see `docs/phase-3/decisions-needed.md` §1: the web assistants need a public HTTPS address and OAuth (Tier 2, not built). Built: stdio (uses the CLI login, logs only to stderr) and Streamable HTTP on `127.0.0.1` with a required bearer, loopback `Host` and `Origin` only, stateless. A tool is registered only if the key holds a scope that allows it, so the assistant never sees a tool it cannot use (ten tools in total). Everything read from a project (file contents, logs, build messages) can be written by someone else, so each result is wrapped as `{untrusted: true, kind, notice, data}`; the notice tells the model not to follow instructions in it. This **reduces** prompt injection, it cannot remove it; the real limit is the key's scopes. Results over 60,000 characters become a `truncated` envelope. Errors are plain messages without stack or key. Tested with a set of injection strings that must come back as data.

### ADR-036 — One client library; the CLI runs TypeScript through a launcher
**Reason:** `packages/client` is the only code that talks to the API for the CLI, the MCP server and the VS Code extension, so scope, error and redaction behaviour cannot drift. The repository is TypeScript with no build step, so `bin/*.mjs` register `tsx/esm/api` in-process and then import the source; this works when started from any folder and through `npm link`. Source in `client`, `core`, `cli` therefore avoids enums, namespaces and parameter properties. The CLI reads `GAYFLO_TOKEN` / `GAYFLO_API` before its saved login, so an assistant or CI needs no file. `gayflo dev` changes nothing until `--push` or `--pull` and never deletes remote files (it reports them). Saved login: `%APPDATA%\gayflo\config.json` on Windows, `$XDG_CONFIG_HOME` or `~/.config/gayflo/config.json` elsewhere, mode 0600. **Open:** Windows is untested by me.

### ADR-037 — A tool's edit never gets silently overwritten by the editor
**Reason:** the workbench autosaves. If a key edits a file while the editor is open, the next autosave would overwrite it with older text. The workbench compares the project's live revision with the last revision this tab saved; if it is newer (1.5 s grace for its own saves) it shows "This project was changed outside this editor" and a **Load the changes** button, and holds back saving until the person chooses. The activity list on the Connect page shows each change a key made and offers **Undo**, which restores the file only if nobody has edited it since (`409 changed_since` otherwise). The audit trail records paths and summaries, never file contents.

### ADR-038 — VS Code extension: thin, workspace-only, keys in the keychain, Copilot tools through the MCP provider
**Reason:** the extension does four things (upload on save, build state as Problems and a status bar item, show logs, offer the Gayflo MCP server to Copilot) and reuses `packages/client`. The key is stored with VS Code's `SecretStorage` (system keychain) and passed to the bundled MCP server through its environment, never in a settings file or on the command line. It only runs in a trusted folder and never uploads hidden files, `node_modules`, build output or files over 2 MB. It registers the server with `vscode.lm.registerMcpServerDefinitionProvider`; per the VS Code docs checked 2026-12-07 the documented new-style config for Copilot is the `mcpServers` format, which is what `gayflo mcp --client vscode` prints for people who do not use the extension. VS Code is moving to a "Copilot harness"; whether the provider API is honoured there is **not verified** by me. **Not tested:** installing in a real VS Code (see the manual steps in `docs/phase-3/README.md`).

### ADR-039 — Phones reach a preview through opt-in LAN mode, and only the preview is exposed
**Reason:** answer to Q13 (owner, 2026-12-07). `npm run dev -- --lan [--lan-host <ip>]` binds **only the preview server** to all interfaces, picks the address that looks like a home or office Wi-Fi (`192.168.` first), lists the others, and prints a warning. The web app stays on `localhost:3000` and the API on loopback, so nobody else can sign in or edit. The preview address is carried by `NEXT_PUBLIC_PREVIEW_ORIGIN` and `ALLOWED_ORIGINS`, so share links, the CSP `frame-src` and `frame-ancestors` use it. **Cost:** the link is plain `http` (T-48); per-project subdomains still do not exist (Q3). **Alternatives rejected:** binding everything to the LAN (lets anyone on the network reach the sign-in page); using the sandbox's preview host (not a design the owner controls). **Evidence:** `packages/core/test/net.test.ts`, `npm run lan-check`. **Not evidenced:** a real phone.

### ADR-040 — Documentation is Markdown in the repository, rendered by the web app, checked by scripts
**Reason:** RF-24 to RF-26. Pages live in `packages/docs/content/*.md` with front matter (title, summary, order, claim ids, and a verification stamp). `@gayflo/docs` renders them on the server with `marked`, with raw HTML disabled (T-49), so the pages share the app's design system and need no second site or build. The **stamp** is data, not prose: `verified_version`, `verified_date`, `verified_by`, `verified_result` (`pass`, `partial` or `not-run`), `verified_note`, rendered at the foot of every page. `verified_by` says "the author" until someone else follows the page, and `pass` is refused when a claim is `NOT VERIFIED`. The CLI reference is **generated** by `scripts/gen-cli-ref.mts` from `HELP` and `COMMAND_HELP` and a test fails when the page differs from the program. `docs/phase-4/claims.md` ties each claim id to evidence. `npm run verify:docs` checks links, code blocks (command names and flags against the real CLI; harmless commands are run) and the claims table; `npm run docs-walk` follows the quickstart and the key steps in a real browser. **Alternatives rejected:** a separate docs framework (a second design system and build), MDX (executable content in pages), hand-written CLI reference (drifts).


### ADR-041 — Gayflo is a web application; phones get the web preview, and a share link can be added to the Home Screen
**Reason:** owner answer, 2026-12-07: "this totally a web application not to be hosted on app or playstore". Goal 1 ("working iOS and Android apps") is therefore read as: one codebase gives a web preview that runs on iPhone and Android **browsers**, plus an installable share link (web app manifest and icons). Gayflo itself is not published to any store. Apps built *with* Gayflo may later be exported to stores; that is **not** built and not planned for a phase yet. `Platform.OS` stays `web` (answers Q14). Nothing in the Expo Go track (M2.5, RF-17) is started.
**Consequences:** the preview server serves `/s/<token>/manifest.webmanifest` and `/s/<token>/icon/{180,192,512}.png` only for a valid, unlocked **share** link (404 otherwise, same page as an unknown link). The manifest holds no project name or file names; the icon is drawn in code (no binary asset). The HTML never contains the token: the shell script adds the manifest and touch-icon links at runtime. **Limits, stated:** over plain http (LAN mode) Android Chrome offers a shortcut, not a full install; there is no service worker, so nothing works offline; the icon is a shortcut whose link can expire or be revoked. None of this is verified on a real phone (claim PH-10).
