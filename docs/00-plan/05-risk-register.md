# 05 — Risk register

Scoring: **Likelihood (L)** and **Impact (I)** 1–5; **Score = L×I**. ≥ 15 = red (must have a spike or mitigation before the dependent phase starts), 8–14 = amber, < 8 = green. "Trigger" is the early-warning signal that makes us act.

| ID | Risk | L | I | Score | Mitigation | Trigger | Phase |
|---|---|---|---|---|---|---|---|
| <a id="r-01"></a>R-01 | **Users believe web preview = native behaviour**; ship apps that differ on devices | 5 | 4 | **20** | Label tracks in UI and docs; `Native only` lint; device-test checklist; docs forbidden from claiming native from web screenshots | Any doc or UI string saying "runs on iPhone" without a track label | 1–4 |
| R-02 | `react-native-web` doesn't cover `react-native@0.88.1` APIs used by templates | 4 | 4 | **16** | Day-1 spike: build the three templates, list unsupported APIs; pin versions compatible; maintain a support table | Spike finds > 3 missing components | 1 |
| R-03 | Process-level worker used publicly before container isolation | 3 | 5 | **15** | `WORKER_RUNTIME` defaults to `process` only when `ALLOW_UNSAFE_WORKER=1`; startup refuses public bind otherwise; G5 | Public DNS pointing at a process-runtime instance | 1–5 |
| R-04 | Preview and app share an origin → session theft | 2 | 5 | 10 | Separate domain (Q3); header tests in CI | Test T-03 fails | 1 |
| R-05 | No real-device access (Q4), so quality bar unmet | 4 | 4 | **16** | Ask now; mark NOT RUN honestly; never write "tested on iPhone" without a recorded run | Release candidate without device column filled | every release |
| R-06 | Live reload feels laggy; state loss frustrates | 3 | 3 | 9 | Measure NFR-01 from week 1; full-reload first; Fast Refresh later | p95 > 1.5 s | 1 |
| R-07 | Expo SDK / RN churn breaks templates | 4 | 3 | 12 | Pin exact versions; template CI builds; upgrade runbook; "Expo SDK compatibility" doc line | Template build fails on `npm update` | all |
| R-08 | 15-minute onboarding unachievable (Node install, phone, accounts) | 3 | 4 | 12 | Timed walkthroughs by non-authors in Phase 1 and 4; shorten by removing steps, not words | Walkthrough > 15:00 | 4 |
| R-09 | Prompt-injection leads agent to destructive edits | 3 | 4 | 12 | Scope design, revert-to-revision, write rate limits, untrusted-data framing (T-30) | Audit log shows bulk delete via token | 3 |
| R-10 | Token leakage via CLI config / logs | 3 | 4 | 12 | Keychain, redaction, expiry, revocation | Secret scanner finds `gfl_` in repo/logs | 3 |
| R-11 | Abuse (phishing/mining) on preview domain | 3 | 4 | 12 | Separate domain, abuse link, quotas, takedown runbook | First abuse report | 5 |
| R-12 | Apple/Google platform rules (Expo Go limits; ToS for hosting apps) | 2 | 4 | 8 | Read current ToS before native track; Q5/Q6 | ToS change | 2.5 |
| R-13 | PGlite behaves differently from Postgres | 3 | 3 | 9 | Same migrations run in CI against real Postgres 16 (where available) before launch; avoid extensions beyond `citext`/`pgcrypto` | CI Postgres diff | 1–5 |
| R-14 | npm supply-chain compromise of a build dependency | 2 | 5 | 10 | Pins, `--ignore-scripts`, audit, provenance, minimal deps | Audit high/critical | all |
| R-15 | Sandbox limits (2 vCPU/3 GB) mislead performance numbers | 4 | 2 | 8 | Record hardware with every measurement; target numbers re-baselined on staging | Numbers differ > 2× on staging | 1–5 |
| R-16 | Scope creep across phases | 4 | 3 | 12 | Phase gates; checkpoint docs; non-goals list | Work started on later-phase item | all |
| R-17 | MCP spec/SDK changes | 3 | 3 | 9 | Pin SDK; conformance test with real client; adapter layer isolates SDK | SDK major bump | 3 |
| R-18 | WebSocket scaling (sticky sessions, fan-out) | 2 | 3 | 6 | Redis/Postgres `LISTEN` pub-sub adapter behind `EventBus` interface | > 1 API instance needed | 5 |
| R-19 | Accessibility debt in dense editor/simulator UI | 3 | 3 | 9 | axe in CI; keyboard map documented in design brief | axe violations > 0 | 1–2 |
| R-20 | Docs drift from product | 4 | 4 | **16** | CLI reference generated; each page has verified-on stamp + automated command snippets run in CI where possible; "verify claim" table | Snippet test fails | 4 |

## Red-risk response plan (≥ 15)

| Risk | Response before the dependent phase begins |
|---|---|
| R-01 | Wording rules in design brief §8 and docs style guide are part of Phase 1 PR checklist |
| R-02 | **Spike 1 (first task in Phase 1):** compile three templates, publish support table; exit if > 3 gaps → re-plan bundler |
| R-03 | Startup guard implemented in M1, covered by test |
| R-05 | Question Q4 asked at Phase 0 checkpoint |
| R-20 | Docs snippets executed by a script from Phase 1 onward (start the habit early) |

## Review cadence
Re-score at the end of each phase. Any risk that fires gets a post-mortem line at the bottom of this file.
