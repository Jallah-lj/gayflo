# 02 — Architecture

## 1. System context

```mermaid
flowchart LR
  Dev[Developer<br/>browser] -->|HTTPS| Web
  CLI[gayflo CLI] -->|HTTPS + WSS, token| API
  VSC[VS Code extension] -->|HTTPS + WSS, token| API
  AI[AI assistant<br/>MCP client] -->|MCP stdio / HTTP, token| MCP
  Viewer[Reviewer phone<br/>iOS Safari / Android Chrome] -->|HTTPS share link| Preview
  Expo[Expo Go on device] -.->|native track, Phase 2.5| Preview

  subgraph Platform
    Web[Platform web app<br/>Next.js]
    API[API + WebSocket hub<br/>Node/TS]
    MCP[MCP server<br/>thin adapter over API]
    Preview[Preview origin<br/>separate registrable domain]
    Worker[Build/Run workers<br/>isolated]
    DB[(PostgreSQL)]
    Obj[(Object storage)]
  end
  Web --> API
  MCP --> API
  API --> DB
  API --> Worker
  Worker --> Obj
  Preview --> Obj
  Preview <-->|WS: version pings| API
```

## 2. Containers

| Container | Tech | Responsibility | Trust level |
|---|---|---|---|
| **web** | Next.js, TS, Tailwind | Auth UI, project list, editor, device simulator, token management, docs | Trusted, app origin `app.<domain>` |
| **api** | Node 22, Fastify, `ws`, Zod | Auth, projects/files CRUD, tokens, share links, WS hub, audit log | Trusted |
| **worker** | Node 22, esbuild | Validates a project snapshot, bundles it, writes artifact | **Runs untrusted input**; isolated |
| **preview** | Static + tiny Node edge | Serves share-link shell + bundle on `*.preview.<domain>`; injects the device bridge | Serves untrusted code; **no cookies, no access to app origin** |
| **mcp** | `@modelcontextprotocol/sdk` | Maps MCP tools to API calls with the caller's token | Trusted; adds no privilege |
| **cli** | Node, `commander` | Local file sync, login, link | Runs on user machine |
| **vscode** | VS Code API | Same as CLI, in the editor | Runs on user machine |
| **db** | PostgreSQL 16 (PGlite in local dev) | Metadata, files, audit | Trusted |
| **objects** | S3 API (fs adapter in dev) | Bundles, source snapshots, exported logs | Trusted |

## 3. The preview pipeline (core of Phase 1)

```mermaid
sequenceDiagram
  participant E as Editor / CLI / MCP
  participant A as API
  participant Q as Build queue
  participant W as Worker (isolated)
  participant O as Object store
  participant H as WS hub
  participant P as Preview page (phone)

  E->>A: PUT file (token or session)
  A->>A: authz, size/path validation, write revision N
  A->>Q: enqueue build(project, rev N) — coalesce older pending
  Q->>W: snapshot(rev N)
  W->>W: esbuild bundle (RN → RN-web alias), time/mem capped
  W->>O: put bundle rev N (content-addressed)
  W->>A: result(ok | diagnostics)
  A->>H: publish project:<id> {rev:N, status}
  H-->>P: {rev:N, bundleUrl}
  P->>O: fetch bundle (via preview origin)
  P->>P: swap iframe / re-mount app
  P-->>H: ack render(rev:N)  (used to measure NFR-01)
```

### Key mechanics
- **Coalescing:** if rev N+1 arrives while N builds, N's result is still published only if N+1 hasn't been (latest-wins). Prevents backlog under fast typing.
- **Content addressing:** bundle key = `sha256(sources + toolchain version)`; identical sources reuse the artifact.
- **Last good build:** failures publish diagnostics but keep the previous bundle in the viewer (RF-09). A failed build never blanks a shared link.
- **Autosave debounce:** editor saves after 300 ms idle → the budget for NFR-01 is 300 ms debounce + ~50 ms network + ~100 ms build + ~100 ms publish + render.

## 4. Bundling strategy (ADR-003)

Phase 1 web preview does **not** use Metro.

```
user src (TS/TSX) ──esbuild──▶ single ESM/IIFE bundle
    alias: react-native        → react-native-web
    alias: expo-* (allow-list) → shims implemented for web
    external: none (all deps from curated, pre-bundled vendor set)
    define: process.env.NODE_ENV, __DEV__, Platform.OS = "web"
```

- The **vendor set** (react, react-dom, react-native-web, a shortlist of libs) is pre-bundled once per toolchain version; user bundles import it as globals/shared chunk. Keeps per-edit builds tiny.
- Dependency allow-list enforced at build time: any import outside the list returns a diagnostic ("`foo` isn't supported in preview yet") instead of fetching it.
- **Native track** (Phase 2.5): Expo's own dev server (Metro) in the worker, behind a tunnel, only after the container runtime exists, because Metro executes project config files (arbitrary code) and requires `npm install`.

### What this means for "one codebase"
The *source* is one TypeScript project. Two output targets exist (web bundle now, native via Expo later). A component that uses a native-only API is flagged by a build-time lint (`Native only`) and shows a placeholder in web preview — never a silent fake.

## 5. Live-reload protocol (WebSocket)

Single endpoint `wss://api.<domain>/v1/ws`. JSON frames, versioned.

| Direction | Frame | Notes |
|---|---|---|
| C→S | `{t:"hello", v:1, auth:{token\|session\|shareId}, project}` | Auth mandatory within 5 s or socket closed |
| S→C | `{t:"ready", seq}` | |
| S→C | `{t:"build", rev, status:"queued\|building\|ok\|error", diagnostics?}` | |
| S→C | `{t:"publish", rev, bundleUrl, hash}` | Viewers reload |
| C→S | `{t:"rendered", rev, ms}` | Latency telemetry |
| C→S | `{t:"log", level, args[], ts}` | Preview → console panel (Phase 2) |
| C→S | `{t:"net", id, ...}` | Network panel (Phase 2) |
| both | `{t:"ping"}` / `{t:"pong"}` | 20 s heartbeat |

Rules: server → client frames carry a monotonically increasing `seq`; on reconnect the client sends `lastSeq` and receives a snapshot of current state, so no missed publish. Max frame 256 KB; log/net frames rate-limited per socket.

Share-link viewers authenticate with a **view-only capability** (`shareId`) and can only subscribe to `publish`/`build` for that one project. They can send `log`/`net` only if the link was opened in "instrumented" mode inside the platform's own simulator, never from public viewers by default.

## 6. Origins and isolation of served code

| Origin | Purpose | Cookies | Notes |
|---|---|---|---|
| `app.<domain>` | Platform UI | Session cookie | CSP strict; never embeds preview with same-site |
| `api.<domain>` | API/WS | none (bearer/session via header) | CORS allow-list |
| `<id>.preview.<domain>` | User app execution | **None** | Separate registrable domain preferred (`gayflo-preview.app`) so cookies and `localStorage` can't cross; iframe `sandbox="allow-scripts"` (no `allow-same-origin` in embedded editor view) |

If Q3 isn't resolved, public sharing stays paused (doc 08).

## 7. Worker isolation (ADR-004)

`WorkerRuntime` interface: `run(job) → result`.

| Runtime | When | Controls |
|---|---|---|
| `process` | Phase 1–2, trusted/invite-only | Child process, dropped env (no secrets), temp dir, `ulimit`-style caps via `--max-old-space-size`, wall-clock kill at 10 s, no network use by esbuild (bundling only reads the snapshot) |
| `container` | Phase 5 / public (needs Q2) | rootless container, read-only rootfs, seccomp, no network, CPU/mem/pids cgroup limits, one job per container, tmpfs |
| `microvm` | Optional hardening | Firecracker/gVisor |

The `process` runtime is explicitly **not** a security boundary against a hostile user. It is acceptable only because (a) esbuild bundling does not execute user code, and (b) users are invited. Executing user code happens only in the *viewer's browser*, inside the preview origin. Phase 2.5's Metro/`npm install` execution is blocked on `container`.

## 8. Component view of the API

```mermaid
flowchart TB
  subgraph api
    R[Routes /v1] --> AuthZ[Authn + scope check]
    AuthZ --> Svc[Services: projects, files, builds, shares, tokens]
    Svc --> Repo[Repositories: Drizzle]
    Svc --> Bus[Event bus]
    Bus --> Hub[WS hub]
    Svc --> Jobs[Job queue]
    Svc --> Audit[Audit logger]
  end
  Repo --> PG[(Postgres)]
  Jobs --> WR[WorkerRuntime]
  WR --> OS[(Object store)]
```

Every route handler is: validate (Zod) → authenticate → authorize (scope + ownership) → service → audit → respond. No handler touches the DB directly.

## 9. Deployment topologies

| Topology | Used for | Shape |
|---|---|---|
| **Dev (local / this sandbox)** | Phases 1–4 | One `npm run dev`: web, api, worker (process runtime), PGlite on disk, fs object store |
| **Staging** | Phase 5 | Containers, managed Postgres, S3, separate preview domain |
| **Production** | Launch | Same as staging + autoscaled worker pool, WAF, backups |

## 10. Failure and degradation

| Failure | Behaviour |
|---|---|
| Worker crash/timeout | Build marked `error: worker_timeout`; last good build still served; job retried once |
| Queue backed up | UI shows "queued (n ahead)"; coalescing drops stale builds |
| WS drop | Client reconnects with backoff, resyncs from `lastSeq`; editor works offline against local draft |
| Object store down | Previews already loaded keep running; new builds fail visibly |
| DB down | API 503; WS keeps existing connections but rejects new publishes |
| Share link revoked mid-view | Hub sends `{t:"revoked"}`; viewer shows a plain "link no longer available" screen |

## 11. Observability
Request ID on every log line; `build_duration_ms`, `publish_to_render_ms` (NFR-01), `ws_connections`, `queue_depth`, `worker_oom_total`. Source code and log *contents* never go to metrics labels.
