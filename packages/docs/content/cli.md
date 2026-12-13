---
title: Command line reference
summary: Every gayflo command and option, generated from the program's own help.
order: 6
claims: CL-1, CL-2, CL-3, CL-4
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: partial
verified_note: The reference below is generated from the program's help text and a test fails if the page and the program disagree. The commands were run as real processes in tests; not tried on Windows or macOS.
---
`gayflo` works with a project from your terminal: upload your files, see the build result, read logs, and print the setting an AI tool needs.

## Install and sign in

From the Gayflo folder:

```bash
npm link --workspace @gayflo/cli
gayflo login
```

Without `npm link`, run every command as `npm run gayflo -- <command>` from the Gayflo folder.

You need a **key** first: in Gayflo, **Connect tools**, **New key**. The command line calls it a **token**; they are the same thing.

## A typical session

```bash
mkdir my-app
cd my-app
gayflo init my-app
gayflo dev --push
```

`init` downloads the project into the folder and links it. `dev --push` uploads each file when you save it and prints the build result. Press Ctrl+C to stop.

- `gayflo dev` with no option lists what differs between the folder and the project and changes **nothing** until you pick `--push` (the folder wins) or `--pull` (the project wins).
- Files you delete in the folder are not deleted in Gayflo.
- `node_modules`, folders and files whose names start with a dot, and files over 2 MB are never uploaded.

## Output for scripts

Add `--json` to any command for one JSON document on the output. Exit codes: 0 done, 1 failed, 2 wrong usage.

## Reference

The rest of this page is produced by `npm run gen:cli-ref` from the program's own help, so it cannot disagree with it.

[//]: # (generated:begin)

## All commands

```text
gayflo 0.1.0: build and preview React Native apps from your terminal

Usage: gayflo <command> [options]

  login                 Save an API token (create one in Gayflo under Connect tools)
  init <project>        Link this folder to a project and download its files
  link [project]        Link this folder to a project without moving any files
  dev                   Keep this folder and the project in sync while you edit
  logs                  Print the console (or --kind network) logs from the running app
  open                  Open the project in your browser
  mcp                   Print the setting that connects an AI tool (Claude Code, Cursor, VS Code, Codex, Gemini CLI)
  token                 Show what the saved token may do ("token revoke" switches it off)
  logout                Forget the saved token on this computer

Options:
  --json                Machine-readable output (one JSON document)
  --server <url>        Gayflo server (default http://127.0.0.1:4000, or GAYFLO_API)
  -h, --help            Help for a command
  -v, --version

The token comes from GAYFLO_TOKEN if set, otherwise from "gayflo login".
Exit codes: 0 done, 1 failed, 2 wrong usage.
Run "gayflo <command> --help" for the options of one command.
```

## gayflo login

```text
gayflo login [--token-stdin] [--server <url>]

Saves a token so the other commands can use it. Create the key in Gayflo (Connect tools > New key), then either:
  gayflo login                 paste it when asked (nothing is shown as you type)
  echo $TOKEN | gayflo login --token-stdin
Avoid --token <value>: it ends up in your shell history. The token is checked with the server before it is saved.
The file is %APPDATA%\gayflo\config.json on Windows and ~/.config/gayflo/config.json elsewhere.
```

## gayflo init

```text
gayflo init <project> [--force] [--dir <folder>]

Links the folder (default: the current one) to the project and downloads its files. Existing files are kept unless --force.
A token cannot create projects: create the project in Gayflo first.
```

## gayflo link

```text
gayflo link [project]

Writes .gayflo/project.json (no secret in it) so this folder is tied to a project. With no name, links the only project the token can see.
```

## gayflo dev

```text
gayflo dev [--push | --pull] [--share] [--no-watch]

Uploads changes as you save and prints the build result after each one.
  At start, files that differ between this folder and the project are listed. Nothing is overwritten until you choose:
  --push   this folder wins    --pull   the project wins
  --share  also print a public 24-hour preview link (needs the share:manage scope)
Files you delete locally are not deleted in Gayflo.
```

## gayflo logs

```text
gayflo logs [--kind console|network] [--tail <n>] [--follow]

Prints what the running app logged. Logs arrive only while the project is open in the Gayflo workbench, and only while a token with logs:read exists.
```

## gayflo open

```text
gayflo open [--print]

Opens the project in your browser (you need to be signed in to Gayflo there). --print only shows the address.
```

## gayflo mcp

```text
gayflo mcp [--client <name>]

Prints what to paste into your AI tool so it can use this Gayflo account through the saved login. No token is written into it.
  (default)       the portable "mcpServers" JSON: Claude Code (.mcp.json), Cursor (.cursor/mcp.json), Gemini CLI (settings.json)
  --client vscode         the same for VS Code Copilot (.mcp.json, or ~/.copilot/mcp-config.json), with the fields it expects
  --client claude-code    the "claude mcp add" command
  --client codex          the block for ~/.codex/config.toml
Run "gayflo login" first. The tool only gets what the token's scopes allow.
```

## gayflo token

```text
gayflo token [revoke]

Shows the name, scopes, projects and expiry of the saved token. "token revoke" switches this token off for good.
```

## gayflo logout

```text
gayflo logout [--revoke]

Removes the saved token from this computer. With --revoke the token is also switched off on the server.
```

[//]: # (generated:end)
