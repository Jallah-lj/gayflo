---
title: Use VS Code
summary: Install the Gayflo extension to upload on save, see build errors in Problems, read app logs, and give Copilot the Gayflo tools.
order: 5
claims: VS-1, VS-2, VS-3, VS-4
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: not-run
verified_note: The extension is built and packaged and its code runs against a stand-in for the VS Code API. It has never been installed in a real VS Code.
---
> **Not yet installed in real VS Code by anyone.** The package builds, its contents are checked, and the code is tested against a stand-in for VS Code. Please report what happens on your machine.

## 1. Build and install

In the Gayflo folder:

```bash
npm run build:vsix
code --install-extension dist/gayflo-0.1.0.vsix
```

The first command prints `Built …/gayflo-0.1.0.vsix`. If `code` is not found, open VS Code, press Ctrl+Shift+P, run **Extensions: Install from VSIX…** and choose `dist/gayflo-0.1.0.vsix`.

## 2. Save a key and link a folder

1. In Gayflo, make a key with the **Editor** preset on one project (see [Connect an AI assistant](/docs/ai-assistants)).
2. In VS Code press Ctrl+Shift+P and run **Gayflo: Save API key**. Paste the key. It goes into your system keychain.
3. Open an empty folder, press Ctrl+Shift+P and run **Gayflo: Link this folder to a project**, then choose the project.
4. Run **Gayflo: Download the project's files into this folder**.

If you already ran `gayflo login`, the extension uses that key until you save a different one in VS Code.

## 3. Work

- **Save a file** and it uploads. The status bar at the bottom shows the build: **Gayflo: build ok**, **Gayflo: 1 error** or **Gayflo: building…**.
- **Build errors** appear in the Problems panel at the right line.
- **Gayflo: Show app logs** prints the console and network logs of the running app (the project must be open in the workbench).
- **Gayflo: Open the project in the browser** opens the workbench.
- **Copilot.** The extension offers the Gayflo tools to Copilot. Whether your version of Copilot picks them up has not been checked; if you do not see them in Copilot's tool list, use the `.mcp.json` setting from [Connect an AI assistant](/docs/ai-assistants) instead.

The extension only runs in a folder you trust. It never uploads hidden files, `node_modules`, build output or files over 2 MB.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `gayflo.pushOnSave` | on | upload a file each time you save it |
| `gayflo.server` | empty | the Gayflo address; empty uses `GAYFLO_API`, your `gayflo login`, or `http://127.0.0.1:4000` |
