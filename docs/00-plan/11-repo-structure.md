# 11 — Repository structure

npm workspaces monorepo (ADR-014). Nothing below exists yet except `docs/`.

```
gayflo/
├─ apps/
│  ├─ web/            Next.js: workbench, projects, tokens, activity, docs (M4)
│  ├─ api/            Fastify + ws; routes, services, repositories
│  ├─ worker/         Job runner + WorkerRuntime(process|container)
│  └─ preview/        Preview shell + edge server for share links
├─ packages/
│  ├─ core/           Types, Zod schemas, normalizePath, authorize(), scope enum
│  ├─ db/             Drizzle schema, migrations, PGlite/Postgres drivers
│  ├─ bundler/        esbuild config, RN-web aliases, allow-list, shims
│  ├─ bridge/         Preview↔host postMessage protocol (console, network, safe-area)
│  ├─ devices/        Device catalogue + SVG frame generators
│  ├─ client/         Typed API client (used by web, CLI, extension, MCP)
│  ├─ mcp/            MCP server (stdio + HTTP)
│  ├─ cli/            `gayflo` CLI
│  ├─ vscode/         VS Code extension
│  └─ templates/      blank / tabs / list-detail Expo-style projects
├─ docs/
│  ├─ 00-plan/        this plan
│  ├─ qa/             device-runs/, walkthrough logs
│  └─ security/       evidence/<gate>/
├─ e2e/               Playwright suites
├─ scripts/           bench, verify-docs, gen-cli-ref
└─ package.json       workspaces, shared scripts
```

## Dependency rules (enforced by a lint script)
- `core` imports nothing internal. `db` → `core`. `bundler` → `core`. `client` → `core`.
- `apps/*` may import `packages/*`; **`packages/*` never import `apps/*`**.
- Only `apps/api` imports `db`. CLI, MCP and extension talk to the API through `client` — never the DB.
- `authorize()` lives in `core` and is the only place ownership/scope is evaluated.

## Scripts (root)
| Script | Does |
|---|---|
| `npm run dev` | Starts api, worker, web, preview with PGlite and fs storage |
| `npm test` | Vitest across workspaces |
| `npm run e2e` | Playwright |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint + token lint (raw hex, spacing) |
| `npm run bench:latency` | NFR-01 100-edit benchmark; prints hardware |
| `npm run verify:docs` | Executes docs snippets (R-20) |

## Testing pyramid
Unit (core, bundler, devices) → integration (API with PGlite, WS, worker) → e2e (Playwright: edit→preview) → security suites (named per threat ID) → **manual** real-device logs.

## CI (GitHub Actions, once you want it)
`npm ci` → typecheck → lint → unit/integration → e2e → `npm audit --audit-level=high` → secret scan. A failing step blocks merge.

## Conventions
TypeScript `strict`, `noUncheckedIndexedAccess`; ESM; Conventional Commits; ADR for any new dependency over 50 KB gzip in a runtime path; no `any` without a comment.
