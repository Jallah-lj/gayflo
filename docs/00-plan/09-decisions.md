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
