# Gayflo

A cloud platform to build, preview and test iOS and Android apps from one codebase, in real time. Gayflo is a **web application**: the preview runs in the phone's browser (and a share link can be added to the Home Screen). It is not published to any app store, and it does not build native apps (ADR-041).

**Current state: Phases 0 to 4 are built. Phase 4 (docs site) is checked by its author only: nobody else has followed the pages yet.**

| Phase | What | Checkpoint |
|---|---|---|
| 0 | Plan | [docs/00-plan/README.md](docs/00-plan/README.md) |
| 1 | Core preview: projects, editor, live reload, share link | [docs/phase-1/README.md](docs/phase-1/README.md) |
| 2 | Device simulation: frames, orientation, safe areas, dark mode, console and network | [docs/phase-2/README.md](docs/phase-2/README.md) |
| 3 | AI and developer connectivity: scoped keys, MCP server, `gayflo` CLI, VS Code extension | [docs/phase-3/README.md](docs/phase-3/README.md) |
| 4 | Documentation site (at `/docs` in the app), LAN mode for phones, claims table | [docs/phase-4/README.md](docs/phase-4/README.md) |

Not yet tested on a real iPhone or Android phone (open question Q4b), with a real external AI assistant, or in a real VS Code install. The checkpoints say exactly what was and was not verified.

```bash
npm ci
npm run dev     # http://localhost:3000
npm test        # 357 tests
# then open http://localhost:3000/docs, or read packages/docs/content/*.md
```

**Platforms.** Developed and tested on Linux with Node 22. The dev stack (`npm run dev`) and `npm test` are meant to work on Windows and macOS too, but that is **not verified by the author**: a Windows launch error (`spawn npx ENOENT`) was reported and fixed on 2026-12-07 by starting child processes with Node directly instead of `npx`. `npm run e2e` and `npm run bench:latency` use a Linux-only headless Chromium and are Linux-only (use WSL2 on Windows). If something fails on your machine, please report the first error lines.

**Test on a phone.** On a trusted Wi-Fi network, stop the local server and run `npm run dev:lan`. Refresh the project at **http://localhost:3000**, choose **Share → Create link**, then scan the new QR code on the same Wi-Fi. Only the preview listens on the network. The editor and API stay local.

**Troubleshooting.** *"Preview is disabled: its host name matches this app's host name"*: open the app at **http://localhost:3000**, not `127.0.0.1:3000`. The preview deliberately runs on `127.0.0.1` so the preview and the app never share cookies (threat T-03). `npm run dev` now redirects `127.0.0.1:3000` to `localhost:3000` automatically.

Start at [docs/00-plan/README.md](docs/00-plan/README.md). Read [08 — assumptions and open questions](docs/00-plan/08-assumptions-and-questions.md) first.
