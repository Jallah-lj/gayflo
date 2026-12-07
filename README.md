# Gayflo

A cloud platform to build, preview and test iOS and Android apps from one codebase, in real time.

**Current state: Phases 0, 1 and 2 are built; Phase 3 (AI and developer connectivity) has not started.**

| Phase | What | Checkpoint |
|---|---|---|
| 0 | Plan | [docs/00-plan/README.md](docs/00-plan/README.md) |
| 1 | Core preview: projects, editor, live reload, share link | [docs/phase-1/README.md](docs/phase-1/README.md) |
| 2 | Device simulation: frames, orientation, safe areas, dark mode, console and network | [docs/phase-2/README.md](docs/phase-2/README.md) |

Not yet tested on a real iPhone or Android phone (open question Q4b). Both checkpoints say exactly what was and was not verified.

```bash
npm ci
npm run dev     # http://localhost:3000
npm test        # 192 tests
```

Start at [docs/00-plan/README.md](docs/00-plan/README.md). Read [08 — assumptions and open questions](docs/00-plan/08-assumptions-and-questions.md) first.
