# Tester checklist: following the docs from scratch

You are testing the **pages**, not yourself. If you get stuck, the page failed. Do not ask the author for help during a run: write down where you got stuck and what you expected, then continue only if you can do so from the page alone.

## Before you start

- You must **not** be the person who wrote the pages or the code.
- Use a computer that has never run Gayflo (no `node_modules`, no earlier clone).
- Have a timer that shows minutes and seconds. Start it when you open the page; stop it when the page's last step is done, or when you give up.
- Do **not** skim ahead. Do exactly what the page says, in order.
- Open the page in the browser at `http://localhost:3000/docs` once Gayflo runs. Before that, read the same file in `packages/docs/content/` on GitHub.

## For each page

| Page | Needs | Target | What counts as pass |
|---|---|---|---|
| Quickstart (`quickstart.md`) | A fresh computer, Node 22.18+, Git, Chrome or Edge | **15:00** | You see your edited app change on the phone, and open a share link in a private window |
| iPhone (`iphone.md`) | The quickstart done; a real iPhone on the same Wi-Fi | 5:00 | The app opens on the iPhone and an edit made on the computer appears there |
| Android (`android.md`) | The quickstart done; a real Android phone on the same Wi-Fi | 5:00 | Same, on the Android phone |
| AI assistants (`ai-assistants.md`) | The quickstart done; Claude Code, Cursor, Copilot, Codex or Gemini CLI installed | 10:00 | The assistant lists your project and changes a file; you see it on the phone and can Undo it |
| VS Code (`vscode.md`) | The quickstart done; VS Code | 10:00 | A saved file uploads and the status bar shows the build |
| CLI (`cli.md`) | The quickstart done | 5:00 | `gayflo init` and `gayflo dev --push` work as described |
| Limits (`limits.md`) | none | 5:00 | Read it. Find one thing that was a surprise, and one number you can check |
| Troubleshooting (`troubleshooting.md`) | Cause a problem on purpose: start `npm run dev` twice | 5:00 | You find the message you see and the fix works |

## Record, as you go

For every step: **time since start**, and one of **OK**, **stuck**, **wrong** (the page says X, the screen shows Y), **unclear** (you did it, but had to guess). Copy any error text exactly, including the first lines.

| Page | Tester name | Date | Computer and system | Phone (model, system) | Total time | Result | Where you got stuck or what was wrong |
|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |

## After the run: record it on the page (the author does this, or you do)

1. In the page's front matter in `packages/docs/content/`, set `verified_by` to your name, `verified_date` to the date, `verified_version` to the Gayflo version (`gayflo --version`), `verified_result` to `pass`, `partial` or `not-run`, and `verified_note` to one or two sentences: what you did, on what, how long it took, and what you did **not** do.
2. In `docs/phase-4/claims.md`, change the status of the claims you checked on a real device from `NOT VERIFIED` to `seen` and name your test as the evidence.
3. Run `npm run verify:docs`. It refuses `pass` while a claim is still `NOT VERIFIED`.
4. A step marked **wrong** or **stuck** is a defect in the page or the product. Fix it and have someone follow the page again; do not just change the stamp.

## Decision rule

If the quickstart takes **more than 20:00** for a person who did not write it, stop polishing the docs: the product is made simpler first (the risk-driven reordering rules in `docs/00-plan/06-milestones.md`).
