# 10 — Security gates

A gate is passed only with **evidence** committed under `docs/security/evidence/<gate>/`. A control without a test or named evidence item fails the gate. Gate owner signs with date; you (the product owner) countersign.

| Gate | Leaves phase | Entry to |
|---|---|---|
| G0 | 0 Plan | 1 |
| G1 | 1 Core preview | 2 |
| G2 | 2 Device simulation | 3 |
| G3 | 3 AI + dev connectivity | 4 |
| G4 | 4 Documentation | 5 |
| G5 | 5 Hardening | Public launch |

## G0 — Plan
- [ ] Threat model reviewed (04); risk register scored (05)
- [ ] Questions Q2–Q4 asked of the owner
- [ ] Assumption list accepted (08)

## G1 — Core preview
| Control | Evidence |
|---|---|
| `normalizePath` fuzzed (T-02) | Test report: 10k generated paths, 0 escapes |
| Preview isolation (T-03/04/19) | Playwright run: preview script cannot read app cookies, call app API with credentials, or reach `window.parent`; headers snapshot (CSP, COOP, frame-ancestors) |
| Share link guessing/revocation (T-01) | Test: unknown, revoked, expired all return identical 404 within timing tolerance; rate limit hit |
| Worker limits (T-05/06 partial) | Test: 50 MB file, infinite-import, 30 s loop → killed ≤ 10 s; env of worker contains no platform secrets |
| Process runtime guard (R-03) | Test: server refuses non-loopback bind unless `ALLOW_UNSAFE_WORKER=1` |
| CSRF/WS origin/auth (T-10/11) | Tests |
| Magic-link limits (T-12) | Tests |
| Dependency hygiene (T-16) | `npm audit` output; lockfile committed; no install scripts run for the vendor set |
| Secrets | `git log -p` scan clean (no keys); `.env.example` only |
| Real-device smoke | Human run log (Q4) — **NOT RUN is a valid recorded state but blocks claiming "tested on device"** |

## G2 — Device simulation
- [ ] Log/network payload size caps and rate limits (T-14) tested; ring buffers bounded
- [ ] Logs treated as untrusted: rendered as text, never HTML (XSS test with `<img onerror>` payloads)
- [ ] Preview bridge message channel validates `origin` and message schema; hostile `postMessage` from a different frame ignored
- [ ] Network panel redacts `Authorization`/`Cookie`/`Set-Cookie` by default (toggle off requires explicit action)
- [ ] Device catalogue verified against vendor docs (A13) — evidence: links + date

## G3 — AI and developer connectivity
- [ ] Scope matrix test is exhaustive (every tool × every scope)
- [ ] Token properties: hashed at rest (DB dump check), shown once, expiry enforced, per-project restriction enforced, revoke ≤ 5 s including live sockets
- [ ] Tokens cannot: create tokens, change email, delete projects, edit share passwords (T-30)
- [ ] Prompt-injection fixtures (T-30) pass
- [ ] Rate limits on writes per token (T-32)
- [ ] Log redaction test for `gfl_` (T-09); CLI credential storage test (keychain/0600)
- [ ] `gayflo dev` binds loopback by default (T-22)
- [ ] MCP HTTP transport rejects unauthenticated calls (T-34)
- [ ] Audit log: every mutating tool writes an event with token id; revert works
- [ ] Release artifacts: npm provenance for CLI; `.vsix` checksum recorded

## G4 — Documentation
- [ ] Docs security claims each linked to a G1–G3 evidence item (no claim without evidence)
- [ ] Docs warn: logs are untrusted input; bundle contents visible to link holders (T-17/18/30)
- [ ] Example tokens/URLs in docs are obviously fake and secret-scanner clean
- [ ] Docs site has CSP and no third-party scripts

## G5 — Hardening and launch (public)
| Control | Evidence |
|---|---|
| Container (or microVM) worker runtime live; escape test suite (T-06) | Report: attempts to read host FS, other jobs, metadata IP, `/proc` secrets, fork-bomb, network egress — all fail |
| Separate preview domain with wildcard TLS and HSTS preload considered (Q3) | Headers scan |
| Quotas and rate limits by user/project/token/IP (RF-27) | Load/abuse test |
| Abuse flow: report link, takedown runbook, auto-suspend (T-13/14) | Dry-run record |
| Backups + **restore drill** | Timed restore log |
| Secrets management: no secrets in images/env dumps; rotation procedure tested | Report |
| Account deletion ≤ 30 d (RF-28) | Test + DB check |
| Independent security review (external or at least a reviewer who didn't build it) | Findings closed or accepted in writing |
| Dependency scan + SBOM; Dependabot enabled | Artifacts |
| Incident runbook + on-call contact | Document |
| Privacy policy / ToS aligned with Q9/Q10 | Document |
| Real-device matrix run on **current** iPhone and Android phone (doc 12) | Signed run logs |

## Severity policy
Open **critical/high** findings block the gate. **Medium** need a written, dated acceptance by the owner. **Low** go to backlog.
