# Phase 4: documentation site

Status: **built and checked by the author. NOT followed by anyone else. NOT followed on a real iPhone or Android phone. NOT run on Windows or macOS.** The plan is [plan.md](./plan.md). Decisions: ADR-039 (LAN mode) and ADR-040 (docs as Markdown). Threats: T-48 and T-49 (doc 04).

## Built

1. **The docs site**, at `http://localhost:3000/docs` (no sign-in needed). Nine pages in the app's own design (paper, ink, one red accent, Instrument Serif headings): index, quickstart, iPhone, Android, AI assistants, VS Code, command line reference, limits and what the web preview is not, troubleshooting. The login page links to the quickstart; the project list and workbench link to the docs; **Connect tools** links to the assistants page.
2. **A "Verified" box on every page**: version, date, who followed it, result (`pass`, `partial`, `not-run`) and a note. Today every box says **the author (not a newcomer)**. None says `pass`.
3. **The CLI reference is generated** from the program's help text (`npm run gen:cli-ref`). A test fails when the page and the program differ.
4. **LAN mode** (`npm run dev -- --lan`) so a phone on the same Wi-Fi can open a share link. Only the preview server listens on the network. The page about it states plainly that the link is plain `http`.
5. **A claims table**, `docs/phase-4/claims.md`: 60 claim ids, each with the evidence and a status.
6. **Checks:** `npm run verify:docs` (links, code blocks, claims), `npm run docs-walk` (the quickstart and key-creation steps in a browser, with the pages' own words), `npm run lan-check` (9 checks), unit tests in `packages/docs/test`.
7. **Fixes found by writing the pages:** a busy port gave a stack trace, now a plain message; two CLI help texts were wrong.

## Verify it

| Claim | Command | Expected |
|---|---|---|
| Types, lint, tests | `npm run typecheck`, `npm run lint`, `npm test` | clean; 25 files, **357** tests |
| The CLI reference matches the program | `npm run gen:cli-ref -- --check` | `cli.md matches the CLI.` |
| Links, code blocks and claims are consistent | `npm run verify:docs` | `verify:docs: 9 pages, 28 links, 18 code blocks, 11 commands run, 60 claims (ran 31, read 13, seen 3, unit 16, NOT VERIFIED 5)` |
| The pages' labels and numbers match the product | `npm run docs-walk` (needs the headless Chromium, Linux) | every step `ok`; screenshots in `e2e/out/docs-*.png` |
| The phone path works from a phone-shaped browser | `npm run lan-check` | 9 checks pass |
| Nothing else broke | `npm run e2e` | 38/38 |
| **Read the pages yourself** | `npm run dev`, open `http://localhost:3000/docs` | |

Measured today (Linux, headless Chromium): edit to new text on screen 0.4 to 0.6 s in the docs walk (0.26 to 0.39 s through the share link in LAN mode). A person's own time is what the checklist measures, and it is not measured yet.

## What remains

1. **The test that matters: someone other than the author follows each page, timed.** Use [tester-checklist.md](./tester-checklist.md). Quickstart target 15:00; above 20:00 the product is simplified before the docs are polished. **NOT DONE.**
2. **A real iPhone and a real Android phone.** The phone steps (Camera, Safari or Chrome, rotation, dark mode, edges) are written from how phones usually behave. Claims PH-7, PH-8 and PH-10 (Add to Home Screen) are `NOT VERIFIED`. (Q4b: which models?)
3. **A real VS Code and a real assistant.** VS-4 is `NOT VERIFIED`; the assistant file locations come from vendor pages and were not tried in the products.
4. **Windows and macOS.** The quickstart is written for all three and tested on Linux. The Windows firewall prompt is described, not seen.
5. **The CI file has never run.** `.github/workflows/ci.yml` runs typecheck, lint, tests, the reference check and `verify:docs`. It does not run the browser checks.
6. **The quickstart has a temporary `git checkout arena/7747a2aa-gayflo` line** that goes away when the branch is merged to `main`.
7. **Not documented because not built:** native builds, Expo Go, store accounts, add-to-Home-Screen (not tried), hosting, sign-in by email, Claude on the web or ChatGPT (need a public https address and OAuth).

## Red flags

- The "Verified" boxes are the author's own. They exist so a reader can see exactly that.
- `read` claims (13) are checked by reading code or vendor pages and can go stale without any test failing.
- In the sandbox, the app and API on the machine's network address *answered*, because of a port forwarder; the "only the preview is exposed" claim rests on the bind addresses (`devBinds`), not on a test from a second device.
