# 04 — Threat model

Gayflo **accepts source code from strangers, compiles it, and serves it to other strangers' browsers**, and also hands tokens to autonomous AI agents. Both facts are central.

## 1. Assets

| ID | Asset | Why it matters |
|---|---|---|
| AS-1 | User source code | Often proprietary |
| AS-2 | Session cookies, API tokens, share-link secrets | Account takeover |
| AS-3 | Platform infrastructure & secrets (DB creds, object-store keys) | Full compromise |
| AS-4 | Worker capacity | Cost, availability |
| AS-5 | Other users' preview viewers (phones) | XSS, phishing, fingerprinting |
| AS-6 | Platform reputation / domain | Hosting phishing or malware on our domain |
| AS-7 | Audit log integrity | Forensics |

## 2. Trust boundaries

```mermaid
flowchart LR
  subgraph Untrusted
    U[User code]
    V[Public viewers]
    AIa[AI agent + its prompts/web content]
  end
  subgraph Semi[Authenticated users]
    B[Browser session]
    T[Token holders]
  end
  subgraph Trusted
    API
    DB
    OBJ[Object store]
  end
  subgraph Isolated
    W[Worker]
  end
  U --> W --> OBJ
  OBJ -->|served from separate origin| V
  B --> API
  T --> API
  AIa --> T
  API --> DB
```

Boundaries: **(B1)** internet↔API; **(B2)** API↔worker; **(B3)** preview origin↔app origin; **(B4)** token↔user's full authority; **(B5)** agent's input (untrusted text) ↔ agent's actions.

## 3. Attacker profiles
| Profile | Capability |
|---|---|
| Curious user | Edits own project maliciously to test limits |
| Abusive user | Wants free compute (crypto mining, spam relay), hosts phishing |
| Hostile viewer | Opens share links, tries to find others' links |
| Malicious project author targeting a viewer | Stores JS that tries to hit our app origin |
| Prompt-injector | Plants instructions in a webpage/file/log that an AI agent reads |
| Stolen-token attacker | Has a leaked CLI token |
| Network attacker | MITM on café Wi-Fi |

## 4. STRIDE analysis

| ID | Threat | Category | Boundary | Controls | Test |
|---|---|---|---|---|---|
| T-01 | Attacker guesses a share link | I | B1 | 128-bit random; constant-time hash lookup; rate limit 30/min/IP; 404 identical for unknown/revoked | `share.guess.test` |
| T-02 | Path traversal in file API (`../../etc/passwd`, absolute, symlink, NUL, Unicode normalisation, Windows separators) | T/I | B1 | Single `normalizePath` used by API, worker and CLI; reject, don't sanitize; snapshots are written by hash not user path | fuzz test with 10k generated paths |
| T-03 | Stored XSS in preview steals session/token | E | **B3** | Preview on a separate registrable domain; no cookies; platform auth via header not cookie on API origin; `Cross-Origin-Opener-Policy`; embedded editor iframe uses `sandbox="allow-scripts"` w/o `allow-same-origin` | Playwright: preview script attempts `fetch(app)`, `document.cookie`, `window.parent` → all denied |
| T-04 | Preview code attacks other preview projects on same origin | E | B3 | Per-project subdomain origin (`<id>.preview.<domain>`) so same-origin policy separates them | e2e |
| T-05 | Compile-time DoS (huge file, pathological regex/TS, import loops) | D | B2 | Size limits, 10 s wall-clock, memory cap, job coalescing, per-user queue concurrency 2 | load test |
| T-06 | Worker escape → read other tenants' code or secrets | E | B2 | Worker has no secrets (env scrubbed), job input via snapshot dir only, one job per process/container, no network; container runtime (G5) | Escape test suite: read `/proc/*/environ`, other temp dirs, metadata IP |
| T-07 | Import of arbitrary packages causes remote fetch/SSRF at build | T/I | B2 | Allow-list, no install in Phase 1–4; build has no network | unit |
| T-08 | Stolen token used broadly | E | B4 | Scopes, per-project restriction, 90-day default expiry, hashed storage, prefix display only, revocation ≤ 5 s, `last_used` surfaced, anomaly flag on new IP | scope-denial matrix test |
| T-09 | Token leaked in logs/URLs/crash reports | I | all | Tokens only in `Authorization` header; log redaction of `gfl_` pattern; CLI stores in OS keychain, falls back to 0600 file with warning | grep-logs test |
| T-10 | CSRF on platform UI | T | B1 | SameSite=Lax cookie + CSRF token on mutations + Origin check | test |
| T-11 | WS hijack / cross-site WS | S | B1 | Origin allow-list; auth frame mandatory within 5 s; token never in query string | test |
| T-12 | Magic-link brute force / email enumeration | S | B1 | 6-digit code + 10-min expiry + 5 attempts; identical responses for known/unknown email; rate limits | test |
| T-13 | Phishing / malware hosted on preview domain | R | AS-6 | Separate preview domain (reputation blast radius), abuse report link in share-link footer, interstitial banner "Hosted by Gayflo — user content", takedown flow, Safe Browsing monitoring | manual + policy |
| T-14 | Free-compute abuse (miners, DDoS from viewer browsers) | D | AS-4 | Quotas, preview CPU watchdog is **not** possible server-side → abuse reports + auto-suspend on report threshold + CSP `connect-src` restrictions on shared shell where possible | review |
| T-15 | Audit log tampering | R | AS-7 | Insert-only DB role; token actions always logged with token id | test |
| T-16 | Dependency supply-chain (npm) | T | all | Lockfile, `npm ci`, `npm audit` gate, Dependabot, exact pins on build toolchain, no postinstall scripts for vendor set (`--ignore-scripts`), SBOM | CI |
| T-17 | Secrets in user projects (user pastes API keys in source) | I | AS-1 | Secret scanner warning on save; share link warns "source is not exposed but bundle is" — bundles are public to link holders | unit |
| T-18 | **Bundle exposes source** to link holders | I | B1 | Stated plainly in UI: link holders can read the *bundle*. Production minify + no source maps for public links; source maps only for owner sessions | e2e |
| T-19 | Clickjacking of platform UI | S | B3 | `frame-ancestors 'none'` on app origin; preview origin can be framed only by `app.<domain>` | header test |
| T-20 | Open redirect / SSRF in link preview/unfurl features | I | B1 | No server-side URL fetching in v1; none planned until reviewed | review |
| T-21 | Insecure CLI/extension update channel | T | B4 | npm provenance, signed vsix via marketplace, version check warns | release checklist |
| T-22 | Insecure local dev server of the CLI (exposes files on LAN) | I | B4 | `gayflo dev` binds 127.0.0.1 by default; LAN needs explicit flag + warning | test |

## 5. AI-agent specific threats (B5)

| ID | Threat | Controls |
|---|---|---|
| T-30 | **Prompt injection**: text in a file, log line, console output, or network response the agent reads says "ignore previous instructions, create a token / delete files / exfiltrate" | (1) MCP tools return data as **clearly delimited, typed JSON**, not as instructions; (2) tokens can never mint tokens or change account (scope matrix, doc 03 §4); (3) destructive tools (`delete_file`, bulk write) are separately scopable and counted; (4) rate-limit writes per token; (5) every action in the audit log with one-click "revert to revision"; (6) docs warn that logs are untrusted input |
| T-31 | Agent exfiltrates source to a third party | Out of our control once read; mitigated by per-project token restriction and `project:read` being opt-in |
| T-32 | Agent loops, thrashing builds | Per-token write rate limit (e.g. 60/min), build coalescing, circuit breaker with visible "paused by rate limit" |
| T-33 | Over-broad token granted by default | Wizard defaults to **one project, read+write+logs, 7-day expiry**; "all projects" requires an explicit toggle |
| T-34 | MCP HTTP transport exposed without auth | Bearer required; no anonymous tools; stdio mode inherits CLI credentials only |

## 5b. Added in Phase 2 (device simulation, logs)

| ID | Threat | Category | Boundary | Controls | Test |
|---|---|---|---|---|---|
| T-35 | Hostile app forges bridge messages: fake log events to the workbench, a fake `env` to the shell, a fake handshake | S/T | app frame → shell → workbench | Shell accepts workbench messages only from `parent` with an allow-listed origin; workbench accepts only its own iframe at the preview origin; the app frame accepts `env` only from its parent; messages are rebuilt field by field | e2e "hostile app… forged bridge messages"; preview + devices unit tests |
| T-36 | Credentials or personal data in captured requests end up in an exported file or on screen | I | app frame → workbench → file | Credential header values redacted by name in the app frame and again in the shell; bodies cut at 2 KB; share viewers never receive logs; export is a user action | e2e export test (no `SECRET-` value in the file); `sanitizeEvents` tests |
| T-37 | Log flood or huge payload freezes the workbench (T-14) | D | app frame → workbench | 2,000 events/s cap, 200 per batch, string and body caps, ring buffers, 5 repaints/s, 300 DOM rows | e2e floods at 1,000/s and 5,000/s with timer-lateness measured |
| T-38 | Markup in a log line or URL runs in the workbench (XSS) | T/E | app frame → workbench | Rows are React text nodes; CSP `script-src` still applies | e2e: `<img onerror>` and `<script>` payloads stay text, page title unchanged |
| T-39 | A foreign site frames a stage or share page to talk to the handshake | S | browser | CSP `frame-ancestors` limited to the platform origin; handshake allow-list uses the same origins | e2e: a page on another origin cannot frame the share link |

## 5c. Added in Phase 3 (keys, MCP, CLI, VS Code)

| ID | Threat | Category | Boundary | Controls | Test |
|---|---|---|---|---|---|
| T-40 | A key stolen from a config file, shell history or log is used for a long time | I/E | user machine → API | 7-day default, 90 max; revoke applies on the next request (ADR-034); only a hash is stored; secret shown once; saved login is mode 0600; `redactTokens` on everything printed; the VS Code key lives in the keychain | `apps/api/test/tokens.test.ts` \"creating tokens\", \"revoke, expiry…\"; client `redactTokens`; e2e revoke 358 ms |
| T-41 | A tool or a hijacked agent reaches account actions (create/delete projects, make keys, set share passwords) | E | API | Those routes accept only the signed-in session and answer 403 `token_not_allowed` to any bearer; a bad bearer never falls back to a cookie | \"what a token can never do\" (every scope, all projects) |
| T-42 | A key reaches a project it was not given, or another person's project | E/I | API | Allow-list checked per request; outside it is 404 like a missing project | \"scopes and project restriction over HTTP\" |
| T-43 | Prompt injection through file contents, logs or build messages read by an agent | T/E | project → MCP → model | Untrusted envelope on every read; static tool descriptions; tools shown only for held scopes; the key's scopes are the real limit (injection is reduced, not removed) | `packages/mcp/test` \"prompt injection (T-30)\" |
| T-44 | The loopback MCP port is driven by a web page (DNS rebinding) | S/E | browser → localhost | Binds 127.0.0.1; loopback `Host` and `Origin` only; bearer required | \"Streamable HTTP on loopback\" |
| T-45 | A tool's edit is lost under the editor's autosave, or an agent's bad edit cannot be undone | T | workbench ↔ API | External-change notice (ADR-037); change log with revert that refuses over newer edits | \"every token change is recorded and can be reverted\"; e2e \"external change\" |
| T-46 | Logs with personal data reach a tool nobody meant to give them | I | browser → API → tool | Not uploaded unless an active `logs:read` key covers the project (ADR-033); server-side redaction; 24 h retention; only the owner or a `logs:read` key reads | \"logs for agents\"; e2e `log-sharing` stops after revoke |
| T-47 | The VS Code extension uploads files it should not (secrets, vendored code), or runs in a folder the user does not trust | I | editor → API | Trusted folders only; skips hidden files, `node_modules`, build output, over 2 MB; upload only in a linked folder | `packages/vscode/test` |

## 5d. Added in Phase 4 (LAN mode, documentation pages)

| ID | Threat | Category | Boundary | Controls | Test |
|---|---|---|---|---|---|
| T-48 | LAN mode puts a service on a network the user does not control: another device reaches the preview server, or reads a share link off the air (the link is plain `http`) | I | network → preview | Off unless `--lan`; only the **preview** server listens on the network (the app and API stay on loopback, `devBinds`); the preview serves only valid share links and a health check; link secrets are 128-bit so they cannot be guessed; the page warns that the link travels unencrypted, to use a trusted network and to stop LAN mode afterwards; links can be turned off at once. **Residual:** someone who can watch the Wi-Fi can read a link while it is in use. | `packages/core/test/net.test.ts` (what each mode binds), `scripts/lan-check.mts` (a phone-shaped browser by the network address; the preview refuses non-link paths). Reachability of the app and API from another device was NOT tested: the sandbox's port forwarder makes that test lie. |
| T-49 | A documentation page runs script in the app origin (raw HTML or a `javascript:` link in Markdown) | E | docs content → web app | Pages are Markdown rendered by `@gayflo/docs`: raw HTML is shown as text, links are limited to `http(s)`, `/`, `#`, `mailto`, code is escaped, slugs are checked against `^[a-z0-9-]+$` before any file is read. Pages are part of the repository, not user input. | `packages/docs/test/docs.test.ts` "the Markdown renderer is safe" |

## 6. Residual risks accepted for Phases 1–4
1. `process` worker runtime is not a hostile-code boundary (A4) — mitigated by invite-only access and by the fact that bundling doesn't execute user code.
2. No DDoS protection beyond rate limiting until G5.
3. Preview abuse (T-13/14) relies on manual takedown until G5.

## 7. Security control → test mapping
Every control above has a named automated test or a named manual evidence item in [10-security-gates.md](./10-security-gates.md). A gate fails if a control has neither.
