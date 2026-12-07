# Phase 4 plan: documentation site

## Scope the owner chose (2026-12-07)

- **Phone access (Q13):** LAN mode, opt-in, with a warning. (ADR-039)
- **iOS and Android pages:** viewing and testing on the phone only. Open the preview, what works and what does not. No native builds, no Expo Go, no store accounts. Only things that have been checked appear on the pages.
- **Who tests:** someone other than the author. Until results arrive, each page says "the author (not a newcomer)" in its stamp.

## Requirements covered

| Requirement | How |
|---|---|
| RF-24 pages: quickstart, iOS, Android, AI agents, CLI reference, troubleshooting, limits and web-vs-native, same design system | `packages/docs/content/*.md`, rendered by `apps/web/app/docs/*` with the app's tokens |
| RF-25 "verified on" stamp per page | Front matter keys `verified_*`, rendered in a box at the foot of every page; `verify:docs` refuses an over-claiming stamp |
| RF-26 CLI reference generated from the command definitions, with a diff test | `scripts/gen-cli-ref.mts`, `packages/cli/src/reference.ts`, test in `packages/docs/test/docs.test.ts` |

## Exit criteria (doc 06, M4) and where each stands

| Criterion | State |
|---|---|
| Every page followed from scratch by a person who did not write it, timed; quickstart at most 15:00 | **NOT MET.** `tester-checklist.md` is ready. |
| Each page carries a stamp | Met (9 of 9). |
| Each claim linked in a claims table to a test, output or screenshot | Met in form: `claims.md`, 60 rows. Evidence quality varies by status (`ran`, `unit`, `seen`, `read`, `NOT VERIFIED`). |
| Broken-link and snippet-execution checks in CI | Scripts met (`verify:docs`). The CI file `.github/workflows/ci.yml` is written but **has never run on GitHub**. |
| CLI reference diff test | Met. |
| Demo: a newcomer reaches the phone preview using only the docs | **NOT MET.** |

## Decisions made on the way

- **Docs as Markdown in the repo, rendered by the web app (ADR-040).** One design system, no second build.
- **Stamp is data.** The words on the page cannot say "passed" unless the data does, and the data cannot say "pass" while a claim is unverified.
- **No "add to Home Screen" section.** It was not tested, so the iPhone and Android pages say it is not covered rather than describing it.
- **A busy port now says so.** The first thing a newcomer meets when a second copy is running was a stack trace; `npm run dev` now prints a plain message and how to use other ports. (Not in the plan; found while writing Troubleshooting.)
- **Two help texts corrected** while writing the reference: `gayflo login` named the button to press (it now says **Connect tools**, **New key**, as the app does) and `gayflo mcp` listed VS Code under the default output although it has its own `--client vscode`.
