# Claims table (Phase 4)

Every statement on a documentation page that a reader could act on is a **claim**. Each page lists its claim ids in its front matter, and this table says what each id means and what backs it. `npm run verify:docs` fails if a page names an id that is not here, if a row names a page that does not hold it, or if a path in the Evidence column does not exist.

**How to read Status**

| Status | Meaning |
|---|---|
| `ran` | An automated check drives the real product (or the real program) and fails if the claim stops being true. |
| `unit` | An automated test of the code that decides it. Not a run of the whole product. |
| `seen` | Produced by hand once, in a real run, and copied from the screen. Nothing re-checks it. |
| `read` | Checked by reading the code or the vendor's page. Nothing runs. It can go stale silently. |
| `NOT VERIFIED` | Nobody has checked it. The page says so. |

None of these is a check by a newcomer following the page. That is the separate, human check in `tester-checklist.md`, and it has **not happened yet**.

`walk` = `scripts/docs-walk.mts` (`npm run docs-walk`). `e2e` = `scripts/e2e.mts` (`npm run e2e`). `lan` = `scripts/lan-check.mts` (`npm run lan-check`).

| Id | Page | Claim | Evidence | Status |
|---|---|---|---|---|
| IX-1 | index | Every page has a Verified box with version, date, who, and result; every link between pages works | `packages/docs/test/docs.test.ts`, `scripts/docs-walk.mts` | ran |
| QS-1 | quickstart | Needs Node.js 22.18 or newer, Git, and Chrome or Edge | `package.json` (engines), `docs/00-plan/12-device-and-browser-matrix.md` | read |
| QS-2 | quickstart | The clone, checkout and `npm ci` steps install with no errors | `docs/phase-3/README.md` (fresh-clone check) | seen |
| QS-3 | quickstart | `npm run dev` prints a block that starts `Gayflo dev` with `app http://localhost:3000`; opening `127.0.0.1` redirects to `localhost`; a port in use gives a plain message | `scripts/dev.mts` | seen |
| QS-4 | quickstart | Sign in with any email; the page shows "Development mode: no email is sent", **Fill it in** and **Sign in** work | `scripts/docs-walk.mts` (quickstart 4) | ran |
| QS-5 | quickstart | **New project**, **Start from** with the three named starting points, **Create and open**, then "Published revision 1" | `scripts/docs-walk.mts` (quickstart 5) | ran |
| QS-6 | quickstart | Editing changes the phone in 0.3 to 0.6 seconds with no save button; a broken bracket gives "Build failed · 1 error" while the phone keeps the last good app; fixing it recovers | `scripts/docs-walk.mts` (quickstart 6) | ran |
| QS-7 | quickstart | Device offers five iPhones and five Android phones; Landscape and Portrait; Light and Dark change the phone but not the page; Show logs; About these numbers | `scripts/docs-walk.mts` (quickstart 7) | ran |
| QS-8 | quickstart | **Share**, **Create link**, a QR code, **Your links**; a second window runs the app; **Turn off** makes the link answer "This link isn't available" | `scripts/docs-walk.mts` (quickstart 8), `scripts/e2e.mts` | ran |
| QS-9 | quickstart | A normal link works on the same computer only | `packages/core/test/net.test.ts` | unit |
| PH-1 | iphone, android | `npm run dev -- --lan` prints the preview address and a "Phones on the same Wi-Fi" paragraph; `--lan-host` names the address | `packages/core/test/net.test.ts`, `scripts/lan-check.mts` | ran |
| PH-2 | iphone, android | In LAN mode only the preview listens on the network; the app and API stay on loopback | `packages/core/test/net.test.ts` (devBinds) | unit |
| PH-3 | iphone, android | Share links are made with the network address, and show a QR code | `scripts/lan-check.mts`, `scripts/docs-walk.mts` | ran |
| PH-4 | iphone, android | A phone-shaped browser opens the link by the network address and edits arrive live | `scripts/lan-check.mts` (390 ms) | ran |
| PH-5 | iphone, android | On the phone the app is given the phone's real window size and colour scheme | `scripts/lan-check.mts` | ran |
| PH-6 | iphone, android | **Turn off** ends the link; **This link isn't available** is the page shown | `scripts/docs-walk.mts` (quickstart 8) | ran |
| PH-7 | iphone | The steps on a real iPhone: Camera banner, Safari, Display & Brightness, Dynamic Island and home indicator | none | NOT VERIFIED |
| PH-8 | android | The steps on a real Android phone: camera or Google Lens scan, Chrome "Not secure", auto-rotate, dark theme setting | none | NOT VERIFIED |
| PH-9 | iphone, android | A share page offers a valid web manifest (full-screen mode) and PNG icons, only for a valid link; the browser's own parser accepts them; the HTML still holds no link secret | `apps/preview/test/preview.test.ts`, `scripts/lan-check.mts` | ran |
| PH-10 | iphone, android | On a real phone, **Add to Home Screen** is offered and the icon opens the preview full screen (iPhone), or only as a shortcut over plain http (Android Chrome) | none | NOT VERIFIED |
| AI-1 | ai-assistants | Local assistants work through the Gayflo MCP server; Claude on the web and ChatGPT cannot connect | `packages/mcp/test`, `docs/00-plan/09-decisions.md` | unit |
| AI-2 | ai-assistants | **Connect tools**, **New key**, the named presets, **Which projects**, **Switches itself off after**, **Create key**, **Copy**, **I have saved it** | `scripts/docs-walk.mts` (ai-assistants 1) | ran |
| AI-3 | ai-assistants | `npm link --workspace @gayflo/cli` makes `gayflo`, and `gayflo --version` prints `0.1.0` | `packages/cli/test/bin.test.ts` | unit |
| AI-4 | ai-assistants | `gayflo login` checks the key before saving it, and `gayflo token` shows what it may do | `packages/cli/test/cli.test.ts` | unit |
| AI-5 | ai-assistants | `gayflo mcp` prints a setting with no key in it for each assistant; the file locations are what each vendor documents | `packages/cli/test/cli.test.ts`, vendor pages read 2026-12-07 | read |
| AI-6 | ai-assistants | A change by a tool shows on the phone and the editor says "This project was changed outside this editor" with **Load the changes** | `scripts/e2e.mts` (CLI edit step) | ran |
| AI-7 | ai-assistants | **What your tools did** lists each change and **Undo** restores the file | `scripts/e2e.mts` (activity step) | ran |
| AI-8 | ai-assistants | Logs reach a tool only while a key with logs access covers the project and the project is open | `scripts/e2e.mts` (logs step) | ran |
| AI-9 | ai-assistants | **Revoke** stops the tool within a second; a key is limited to 60 changes and 600 reads a minute | `scripts/e2e.mts` (revoke step), `apps/api/test` | ran |
| VS-1 | vscode | `npm run build:vsix` builds `dist/gayflo-0.1.0.vsix` | `scripts/build-vsix.mts` | ran |
| VS-2 | vscode | The command titles and status bar texts quoted on the page exist in the extension | `packages/docs/test/docs.test.ts` | unit |
| VS-3 | vscode | Save uploads, errors reach Problems, the status bar shows the build, hidden files and files over 2 MB are never uploaded | `packages/vscode/test` (against a stand-in for VS Code) | unit |
| VS-4 | vscode | Installing the extension in a real VS Code, and Copilot picking up the tools | none | NOT VERIFIED |
| CL-1 | cli | The reference is generated from the program's own help and fails a test if they differ | `packages/docs/test/docs.test.ts`, `scripts/gen-cli-ref.mts` | unit |
| CL-2 | cli | `gayflo init` then `gayflo dev --push` uploads on save and prints the build | `packages/cli/test/cli.test.ts` | unit |
| CL-3 | cli | `gayflo dev` alone changes nothing; local deletes are not propagated; `node_modules`, dotfiles and files over 2 MB are skipped | `packages/cli/test/cli.test.ts` | unit |
| CL-4 | cli | `--json` gives one document, and exit codes are 0, 1 and 2 | `packages/cli/test/cli.test.ts` | unit |
| LM-1 | limits | `Platform.OS` is `web` and the font scale is 1 | `packages/bundler/test/platform.test.ts` | unit |
| LM-2 | limits | Only the eight listed imports are allowed; anything else fails with a readable message | `packages/bundler/src/index.ts`, `scripts/e2e.mts` (unsupported import step) | ran |
| LM-3 | limits | Safe areas are estimates for most devices and the page under the phone says which | `docs/00-plan/12-device-and-browser-matrix.md`, `scripts/docs-walk.mts` | read |
| LM-4 | limits | Frame, status bar and scheme are simulated; only plain `prefers-color-scheme` queries follow the simulated scheme | `scripts/e2e.mts` (device probe steps) | ran |
| LM-5 | limits | 500 files, 2 MB a file, 20 MB a project, depth 8, the seven file types | `packages/core/src/limits.ts` | read |
| LM-6 | limits | A build stops after 10 seconds with "Build timed out" | `packages/core/src/limits.ts`, `apps/web/app/projects/[id]/page.tsx` | read |
| LM-7 | limits | Only desktop Chromium on Linux has been tested | `docs/00-plan/12-device-and-browser-matrix.md` | read |
| LM-8 | limits | Share link rules: durations, optional password, **Turn off**, no source files, 24 hours for tool links | `scripts/e2e.mts` (share steps), `packages/core/src/limits.ts` | ran |
| LM-9 | limits | Key limits: 25 active, 7 days default and 90 at most, log buffers and retention | `packages/core/src/limits.ts`, `apps/api/test` | unit |
| LM-10 | limits | Sign-in code lasts 10 minutes and allows five attempts; no email is sent | `packages/core/src/limits.ts`, `scripts/docs-walk.mts` | read |
| TS-1 | troubleshooting | A busy port prints a plain message and how to pick another port | `scripts/dev.mts` | seen |
| TS-2 | troubleshooting | "Preview is disabled" comes from opening `127.0.0.1`; the redirect prevents it | `apps/web/components/Stage.tsx` | read |
| TS-3 | troubleshooting | `spawn npx ENOENT` was a Windows bug fixed in an earlier update | `docs/phase-3/README.md` | read |
| TS-4 | troubleshooting | The sign-in code lasts 10 minutes and allows five attempts | `packages/core/src/limits.ts` | read |
| TS-5 | troubleshooting | The checklist for "the phone cannot open the link" (flags, same Wi-Fi, address, firewall, health address, expired link) | `scripts/lan-check.mts` (health address, expired link), `apps/preview/src/pages.ts` | read |
| TS-6 | troubleshooting | `--lan-host` picks another address | `packages/core/test/net.test.ts` | unit |
| TS-7 | troubleshooting | The COOP console message on plain http is harmless | `scripts/lan-check.mts` | ran |
| TS-8 | troubleshooting | `npm run gayflo -- --version` works without `npm link` | `package.json` (script gayflo) | read |
| TS-9 | troubleshooting | The exact CLI messages (not logged in, invalid token, missing scope, rate limit, not linked, cannot reach) | `packages/cli/test/cli.test.ts`, `apps/api/src/tokens.ts` | unit |
| TS-10 | troubleshooting | "Build failed", the unsupported import message, and "Building the first version…" | `scripts/docs-walk.mts`, `scripts/e2e.mts` | ran |
| TS-11 | troubleshooting | "This project was changed outside this editor" and **Load the changes** | `scripts/e2e.mts` (CLI edit step) | ran |
| TS-12 | troubleshooting | Tools read logs only while the project is open | `scripts/e2e.mts` (logs step) | ran |
| TS-13 | troubleshooting | **Reload preview** is under the phone | `apps/web/components/Stage.tsx` | read |
