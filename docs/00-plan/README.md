# Gayflo — Phase 0 plan

**Status:** complete, awaiting sign-off and an answer to **Q13** (see [08-assumptions-and-questions.md](./08-assumptions-and-questions.md))
**Branch:** `arena/7747a2aa-gayflo` (base `c60b515`)
**Phase in progress:** 0 — Plan. No product code is written until this phase's checkpoint is accepted.

---

## What Gayflo is

A cloud workspace where a developer writes **one TypeScript React Native codebase** and gets:

1. an instant **web preview** of the app,
2. a **device-framed simulator** view with real device metrics, logs and network,
3. **native preview on real iOS/Android hardware** (Expo Go / dev build),
4. **AI-agent, VS Code and CLI** access to the same project,
5. **shareable links** that a reviewer can open on any phone without installing anything.

## What Phase 0 delivers

| Doc | Contents | Answers |
|---|---|---|
| [01-requirements.md](./01-requirements.md) | Personas, jobs, `RF-*` functional and `NFR-*` non-functional requirements, per-phase acceptance criteria, 15-minute onboarding budget, explicit non-goals | *What must be true for this to be done?* |
| [02-architecture.md](./02-architecture.md) | Context/container/component diagrams, preview pipeline, bundling strategy, live-reload protocol, worker isolation, deployment topologies, degradation behaviour | *How does it work, and where does it break?* |
| [03-data-model.md](./03-data-model.md) | ERD, table-by-table schema, constraints, indexes, retention, migration policy | *What is stored, and for how long?* |
| [04-threat-model.md](./04-threat-model.md) | Assets, trust boundaries, attacker profiles, STRIDE table, prompt-injection threat, security-control → test mapping | *What can go wrong, and what stops it?* |
| [05-risk-register.md](./05-risk-register.md) | 20 scored risks, mitigations, early-warning triggers, owners | *What is most likely to kill this?* |
| [06-milestones.md](./06-milestones.md) | M0–M5 scope, exit criteria, verification scripts, demos, effort | *In what order, and how do we know it's done?* |
| [07-design-brief.md](./07-design-brief.md) | Palette, type pairing, spacing scale, motion spec, device-frame metrics, wireframes, anti-patterns | *What does it look like, and why not the default look?* |
| [08-assumptions-and-questions.md](./08-assumptions-and-questions.md) | Every assumption with its reason; every open question with a blocking flag and default | *What did I have to assume?* |
| [09-decisions.md](./09-decisions.md) | ADR-001…ADR-016: stack confirmation, rejected alternatives, consequences | *Why this choice and not the obvious one?* |
| [10-security-gates.md](./10-security-gates.md) | Gate G0–G5: evidence required to leave each phase | *What must pass before we ship?* |
| [11-repo-structure.md](./11-repo-structure.md) | Monorepo layout, dependency rules, scripts, testing pyramid, CI | *Where does code go?* |
| [12-device-and-browser-matrix.md](./12-device-and-browser-matrix.md) | Supported devices, logical sizes, safe areas, per-release test script | *What do we actually test on?* |

## How to read this, in order

1. **08** (assumptions + unanswered questions) — this is where the risk of building the wrong thing lives.
2. **01** and **02** — what the product must do and how the system is shaped.
3. **04** + **10** — because the platform *executes untrusted user code*; security is architecture here, not a later pass.
4. **07** — the visual direction, so Phase 1 is not retrofitted into a template look.
5. **06** — the milestone contract that the next four phases are measured against.

## The single most important honesty constraint in this plan

"One codebase → iOS + Android" is delivered in **two distinct tracks**, and the product must never blur them:

- **Preview track (Phase 1–2):** the same React Native source is bundled for the **web** via `react-native-web` and rendered inside device-accurate frames. A "shareable link viewable on iOS and Android" is a URL opened in Safari/Chrome on those phones. This is real, fast, and verifiable in this environment — but it is **not** native rendering.
- **Native track (Phase 2.5–3):** the same source is served through **Expo** to a real device (Expo Go or a dev build) over a tunnel, and production binaries come from EAS/local builds.

Anything that renders only on one track must be labelled in the UI and in the docs (`Web-safe`, `Native only`), and the docs may not claim native behaviour for a web-preview screenshot. This is risk **R-01** and the single biggest source of "we shipped a lie" failure in this category. See [05-risk-register.md](./05-risk-register.md#r-01).

## Environment facts that shaped the plan (measured, not assumed)

| Fact | Measured value | Consequence |
|---|---|---|
| Node / npm | v22.22.3 / 10.9.8 | Node 22 APIs allowed; npm workspaces, no pnpm needed |
| Docker | **absent** | Phase 1–2 worker runs as a privilege-dropped child process behind a `WorkerRuntime` interface; container runtime lands in Phase 5 |
| PostgreSQL | **absent** | Local dev uses **PGlite** (Postgres compiled to WASM, same SQL) behind Drizzle; production uses real Postgres |
| CPU / RAM | 2 vCPU / 3 GB | Build budget is milliseconds, not seconds: esbuild in-process, no Metro, no per-project node_modules |
| Egress | npm, GitHub, PyPI only | No Google Fonts, no CDN, no Expo cloud, no device cloud. Fonts ship via `@fontsource`; native-device testing needs user hardware (Q4) |
| Disk | 20 GB free | Artifacts capped at 50 MB/project/14 days; preview bundles are ephemeral and regenerated |

## Checkpoint contract

Every phase ends with a written checkpoint of the same shape:

```
BUILT      what exists now (files, endpoints, screens)
VERIFY     exact commands / clicks a reviewer runs to confirm it
REMAINS    what was deferred, and why
RED        what does not work yet, stated plainly
```

Phase 0's checkpoint is [06-milestones.md § M0](./06-milestones.md#m0--plan).
