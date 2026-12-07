# 08 — Assumptions and open questions

Working rule: *make no assumptions; if information is missing, list the question and pause that branch.*
Therefore this file has two parts:

- **Part A — Questions.** Information I do not have. Each is flagged **BLOCKING** (the dependent work pauses) or **NON-BLOCKING** (work continues on a stated default that is cheap to reverse).
- **Part B — Assumptions.** Things I have decided on the evidence available, each with its reason and how to reverse it.

Nothing in Phase 1+ that depends on a BLOCKING question starts until it is answered.

---

## Answers received (2026-12-07)

| Q | Answer | Effect on the plan |
|---|---|---|
| Q4 | Owner has **both an iPhone and an Android phone** (models and OS versions **not yet given**) | Real-device gate is possible. New question **Q4b**: exact models and OS versions, so the run log can name them. Until then the device column stays `NOT RUN`. |
| Q2 | **Undecided** | Public launch stays **PAUSED**. Phases 1–4 run on the `process` runtime, invite-only. ADR-004 and R-03 stand unchanged. |
| Q3 | **No domain yet** | Public share links stay **PAUSED**. Phase 1 runs on local origins only. See conflict **Q13** below. |
| Q12 | **No** — keep everything in the repo | Supabase, Linear, Notion and Google Docs are not used. ADR-005 is confirmed (Postgres via Drizzle, PGlite locally). |

### New questions raised by these answers

| ID | Question | Why it matters | Blocks | Default |
|---|---|---|---|---|
| Q4b | Exact iPhone and Android models and OS versions? | Run logs and the device catalogue (doc 12) must name real devices | The first real-device sign-off | None; the column stays `NOT RUN` |
| **Q13 (ANSWERED 2026-12-07: option (a), LAN mode, opt-in with a warning; see ADR-039)** | **How should a phone reach the share link in Phase 1, with no domain?** Goal 2 asks for a link viewable on iOS and Android, but `localhost` is unreachable from a phone. | This is a conflict between the answer to Q3 and the Phase 1 goal. It decides where `gayflo dev` and the preview server bind. | **Phase 1 phone demo (BLOCKING)** | See options below |

**Q13 options (the owner chose (a) at the start of Phase 4; built as `npm run dev -- --lan`):**
- **(a) Same-Wi-Fi LAN mode.** The preview server binds to the LAN only after an explicit flag and warning (T-22). The phone opens `http://<laptop-ip>:<port>/…`. It needs no domain, but both devices must be on the same network. Per-project subdomains don't exist, so isolation falls back to per-project *ports*, which is weaker than ADR-008.
- **(b) Use the sandbox's own preview host** (`https://<port>-<sandbox>.e2b.app`) for demos. It is reachable from a phone, but it is not a domain you control and not a production design. It would be labelled dev-only.
- **(c) Wait for Q3.**

I recommend **(a) for local use plus (b) for demos**. Both are dev-only. Neither changes the production design (ADR-008), and the plan never claims public sharing works.

---

## Part A — Open questions

| ID | Question | Why it matters | Blocks | Default if unanswered |
|---|---|---|---|---|
| Q1 | **Who is the first user?** Solo developers, small agencies, students/bootcamps, or internal team? | Drives auth (email vs. GitHub), pricing/quotas, docs tone, and how strict isolation must be on day one | Phase 1 auth + quotas design | NON-BLOCKING: GitHub-less email-link login, single-tenant quotas |
| Q2 | **Hosting target for production:** which cloud, and is a container runtime (Docker/Firecracker/gVisor/K8s) available? | Worker isolation is the largest security control. Process-level isolation is NOT acceptable for public multi-tenant use | **Phase 5 launch** (BLOCKING for public launch only) | Phases 1–4 run on the process runtime, local/invite-only |
| Q3 | **Domain and TLS:** is there a domain for the platform and a wildcard cert (`*.preview.<domain>`)? | Preview links must be on a separate registrable origin from the app (see T-03) | Phase 1 shareable links on public internet | NON-BLOCKING: dev uses `localhost` + `*.localtest.me`-style hosts; no public sharing |
| Q4 | **Real-device access:** which physical iPhone and Android model(s) will be used for the "test on at least one current iPhone and Android phone" gate, and who holds them? | The quality bar demands a real-device test per release. I cannot do that from this sandbox | **Every release gate** (BLOCKING for sign-off) | Release checklist is written; device column stays `NOT RUN` until a human fills it |
| Q5 | **Native preview scope:** is Expo Go (limited native modules, no Apple account) acceptable for Phase 1–3, with dev builds/EAS later? | Apple Developer Program ($99/yr) and EAS are required for ad-hoc iOS installs | Phase 2.5 native track | NON-BLOCKING: Expo Go only |
| Q6 | **Apple/Google accounts:** do you have (or will you create) Apple Developer and Google Play accounts? | Needed for store builds, TestFlight, signing | Production builds (post-Phase 5) | Out of scope until answered |
| Q7 | **Product name/brand:** is "Gayflo" final? Is there a logo, existing brand colour, or legal constraint? | Design brief proposes a palette; an existing brand overrides it | Phase 1 UI | NON-BLOCKING: proposed palette in 07 |
| Q8 | **AI assistants in scope:** which "web-based AI assistants" must work first (Claude, ChatGPT, Cursor, others)? Do they connect via remote MCP (HTTP) or local MCP (stdio)? | Remote MCP needs OAuth/token auth + public URL; local needs only the CLI | Phase 3 MCP transport | NON-BLOCKING: build both stdio and streamable-HTTP, token auth first | **Update 2026-12-07:** ChatGPT needs OAuth and both web assistants need a public HTTPS address (Q2/Q3); see `docs/phase-3/decisions-needed.md`, which recommends stdio + loopback bearer first, OAuth when hosted.
| Q9 | **Data residency / compliance:** GDPR, SOC 2, or country-specific rules (user is in Rwanda)? | Retention, region choice, DPA | Phase 5 | NON-BLOCKING: GDPR-grade defaults |
| Q10 | **Business model:** free tier, paid, self-hosted/OSS? | Quotas, abuse controls, licensing of the repo | Phase 5 | NON-BLOCKING: free, quota-limited |
| Q11 | **Licence for this repo:** MIT, Apache-2.0, proprietary? | Affects what dependencies we can bundle | First public push | NON-BLOCKING: no licence file added (all rights reserved) |
| Q12 | **Connected tools:** Linear, Notion, Supabase and Google Docs are connected to this session. Should I use them (e.g. create Linear issues per milestone, a Supabase project instead of self-managed Postgres)? | Supabase would change the data-layer decision (ADR-005) | ADR-005 final | NON-BLOCKING: not used; nothing written to external systems without your say-so |

### Questions that would have *changed the architecture* had I guessed

- **Q2** — guessing "Docker is available" would have put an unrunnable runtime in the critical path.
- **Q3** — guessing "same origin is fine" would have collapsed the preview/app origin boundary, enabling stored XSS to steal sessions.
- **Q12** — guessing "use Supabase" would have coupled auth, storage and realtime to a vendor before the requirement was confirmed.

---

### Questions added in Phase 2
| # | Question | Why it matters | Blocks | Default I used |
|---|---|---|---|---|
| Q14 | Should `Platform.OS` report `ios` / `android` for the selected device? | Apps branch on it; the web preview cannot run native-only branches (R-01) | Nothing | **Answered 2026-12-07 (owner): web only.** Stays `web` on every device; stated in the Stage details; no native builds (ADR-041) |
| Q15 | Foldables (iPhone Duo, Pixel 11 Pro Fold) are a v1 non-goal. Still excluded? | Catalogue scope | Nothing | Excluded |
| Q4b | (still open) Exact phone models and OS versions | M2's real-device criterion | **M2 real-device sign-off** | Criterion stays NOT RUN |

## Part B — Assumptions (each with reason and reversal)

| ID | Assumption | Reason | How to reverse |
|---|---|---|---|
| A1 | Stack as proposed (Expo + RN + TS; Next.js + Tailwind; Node/TS backend + WebSocket; Postgres; object storage; isolated workers) is **confirmed with two refinements**: web preview uses `react-native-web` + esbuild instead of Metro for Phase 1; local DB uses PGlite | Metro is heavy (seconds, hundreds of MB) for a 2 vCPU/3 GB box and per-project; esbuild bundles in tens of ms. No Postgres in sandbox. See ADR-001/003/005 | Swap the `Bundler` or `Db` interface implementation; no callers change |
| A2 | Package versions are those currently published on npm (checked 2026-12-07): `expo@58.1.1`, `react-native@0.88.1`, `react-native-web@0.21.4`, `next@16.5.0`, `tailwindcss@4.3.5`, `esbuild@0.28.2`, `fastify@5.12.8`, `ws@8.23.1`, `@modelcontextprotocol/sdk@1.32.2`, `@electric-sql/pglite@0.6.2`, `drizzle-orm@0.45.4`, `zod@4.6.7`, `vitest@5.1.2`, `playwright@1.65.2` | Verified by `npm view`. **Not verified:** that `react-native-web@0.21.4` renders every component of `react-native@0.88.1`; this is an explicit Phase 1 spike (R-02) | Pin exact versions in lockfile; spike result recorded in M1 |
| A3 | Web preview is **not** native rendering and is labelled as such | Honest representation; see README and R-01 | n/a — this is a principle |
| A4 | Phase 1–2 users are trusted (invite-only), because process-level isolation is not safe for hostile code | No Docker in sandbox; Q2 unanswered. Public launch is gated on container isolation (G5) | Provide container runtime; flip `WORKER_RUNTIME=container` |
| A5 | User projects are **single-package Expo-style TS projects** using a curated dependency allow-list (react, react-native, expo-* subset, a few pure-JS libs) | Per-project `npm install` is slow, unsafe (postinstall scripts), and disk-heavy. A curated, pre-bundled dependency set gives sub-second builds | Add a sandboxed install stage in Phase 5 |
| A6 | Live sync = WebSocket push of "bundle version N" + client re-fetch (full-reload by default, React Fast Refresh as a stretch goal) | Simple, deterministic, verifiable. HMR state-preservation is a risk (R-06) not a Phase 1 requirement | Add HMR transport behind the same channel |
| A7 | Auth for Phase 1: email magic link or local dev account; sessions are HttpOnly SameSite=Lax cookies on the app origin | Smallest secure option; no OAuth app registration needed (Q1) | Add OAuth providers via the `AuthProvider` interface |
| A8 | Share links are **unguessable capability URLs** (≥128-bit random), revocable, with optional expiry and optional password | Matches "shareable link" goal without requiring recipients to sign up | Add per-viewer ACLs |
| A9 | Object storage is S3-compatible; local dev uses a filesystem adapter | Egress is limited here; same interface in prod | Swap adapter |
| A10 | "Real time" means p95 **edit → visible change ≤ 1.5 s** on web preview, same region | Needs a number to be testable; chosen from perceived-instantaneous thresholds and esbuild cost | Re-baseline after M1 measurement |
| A11 | Docs "under 15 minutes" is measured as a timed walkthrough by someone who has **not** seen the project, on a machine with Node 22 and a phone | Only measurable definition | n/a |
| A12 | Browsers supported for the platform UI: last 2 versions of Chrome, Safari, Firefox, Edge. Preview viewer must work on iOS Safari 17+ and Android Chrome 120+ | Reasonable evergreen floor; confirmed in matrix 12 | Adjust after analytics |
| A13 | Device sizes in doc 12 come from published Apple/Google specs **as I recall them**, not fetched (Apple/Google hosts are not reachable from here). They are marked `UNVERIFIED` and must be checked against vendor docs before M2 ships | Honesty about the source | Verify in M2 spike |
| A13b | **Update (Phase 2):** doc 12 was re-checked on 2026-12-07 against the makers' spec pages and news; each fact now has a level and date. Insets are still not verified. | ADR-027 | Measure on a real phone (Q4b) |
| A14 | The agent may commit to this branch only; no PR is opened until you ask | Working rules of this session | Ask |
| A15 | Language: English UI and docs for v1 | Q1 unanswered; no i18n requirement given | Add i18n scaffolding later |
| A16 | The simulated status bar shows a fixed time (9:41) and a full battery | Live values add nothing to layout testing | Make it configurable |
| A17 | Font scale is not simulated (`fontScale` stays 1) | react-native-web has no system font-size setting to hook | Add a scale control if users ask |
| A18 | Landscape insets for Dynamic Island iPhones are top 20 / bottom 20 / sides 62; Android landscape assumes the cutout on the left | Third-party measurement for the 17 family; Android publishes none | Measure on real phones |
| A19 | Logs live for the workbench tab session | ADR-031; Phase 3 decides server storage | Store server-side |

---

## Decision log for pausing

| Branch of work | Status | Waiting on |
|---|---|---|
| Public sharing on the internet | **PAUSED** | Q3 (answered: no domain yet) |
| Public multi-tenant launch | **PAUSED** | Q2 (answered: undecided) |
| Real-device sign-off (M1 and M2) | **READY once Q4b answered** | Q4b |
| Device simulation (Phase 2): desktop browser, automated checks | **DONE** | — |
| Store builds / signing | **PAUSED** | Q5, Q6 |
| Use of Supabase / Linear / Notion / Google Docs | **DECLINED by owner** | — |
| Phase 1 phone demo (link reachable from a phone) | **PAUSED** | Q13 |
| Phase 1 local, invite-only core preview (editor, build, live reload in desktop browser) | **READY** after sign-off of this plan | — |
