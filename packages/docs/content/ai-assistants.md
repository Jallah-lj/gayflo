---
title: Connect an AI assistant
summary: Give Claude Code, Cursor, VS Code Copilot, Codex or Gemini CLI a limited, revocable key so it can read and edit your project.
order: 4
claims: AI-1, AI-2, AI-3, AI-4, AI-5, AI-6, AI-7, AI-8, AI-9
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: partial
verified_note: Every Gayflo step was followed by automation, and the MCP server was driven with the MCP SDK's own client over stdio. No real assistant (Claude Code, Cursor, Copilot, Codex, Gemini CLI) has connected yet; where each one keeps its settings comes from their documentation as read on 2026-12-07.
---
An assistant can read your files, change them, rebuild the preview and read the app's logs, and **only what you allow**. You give it a **key**. The key lists what it may do and which projects it may touch, switches itself off after a while, and you can revoke it at any moment. **Budget: 10 minutes.**

## What works today

| Assistant | Works now? | How |
|---|---|---|
| Claude Code | Yes, on your computer | runs the Gayflo MCP server as a local command |
| Cursor | Yes, on your computer | same |
| VS Code with GitHub Copilot | Yes, on your computer | same, or the [VS Code extension](/docs/vscode) |
| Codex | Yes, on your computer | same |
| Gemini CLI | Yes, on your computer | same |
| Claude on the web, ChatGPT | **No** | They connect from the internet and need a public https address and OAuth sign-in. Gayflo has neither yet. |

"Yes" means the Gayflo side is tested with the MCP SDK's own client. It does **not** mean that anyone has connected each of these products: they are listed because they run local commands and read the standard `mcpServers` settings.

## 1. Make a key

1. Open **http://localhost:3000**, sign in, and click **Connect tools** (at the top of the project list).
2. Click **New key**.
3. **Name** it after what will use it, for example `claude-code`.
4. Choose **What it may do**. Start with the **Editor** preset: read projects, edit files, rebuild the preview, read console and network logs. **Reviewer** reads only. **Editor with sharing** adds creating share links. **Delete files** is off unless you tick it.
5. Under **Which projects**, choose **Only these** and tick one project. **All my projects** also covers projects you create later; choose it only for a tool you trust with everything.
6. Leave **Switches itself off after** at **7 days (recommended)**, or choose 1, 30 or 90.
7. Click **Create key**. The key (it starts `gfl_`) appears once. Click **Copy**, keep it somewhere safe for the next step, and click **I have saved it**. Gayflo keeps only a fingerprint, so a lost key cannot be recovered: make a new one.

A key can never create or delete projects, make other keys, set share passwords, or change your account. Those stay with you.

## 2. Install the command line

In the Gayflo folder:

```bash
npm link --workspace @gayflo/cli
gayflo --version
```

The second command should print `0.1.0`. If `gayflo` is not found, use `npm run gayflo -- --version` instead, in every command below.

## 3. Log in with the key

```bash
gayflo login
```

Paste the key when asked. Nothing is shown as you type. Gayflo checks it with the server before saving it, then prints who you are and what the key may do. Check with:

```bash
gayflo token
```

The key is saved in `%APPDATA%\gayflo\config.json` on Windows and `~/.config/gayflo/config.json` elsewhere, readable only by you.

## 4. Tell your assistant about Gayflo

`gayflo mcp` prints the setting. It contains **no key**: the assistant starts Gayflo's server on your computer, which uses the login from step 3.

| Assistant | Run | Then |
|---|---|---|
| Claude Code | `gayflo mcp --client claude-code` | run the `claude mcp add …` line it prints |
| Cursor | `gayflo mcp` | paste into `.cursor/mcp.json` (this project) or `~/.cursor/mcp.json` (all projects), then restart Cursor |
| VS Code Copilot | `gayflo mcp --client vscode` | paste into `.mcp.json` at the workspace root, or `~/.copilot/mcp-config.json` |
| Codex | `gayflo mcp --client codex` | paste the block into `~/.codex/config.toml` |
| Gemini CLI | `gayflo mcp` | paste into `.gemini/settings.json` or `~/.gemini/settings.json` |

These locations come from each product's documentation as read on 2026-12-07. They change; if your assistant says it cannot find the setting, check its own docs for "MCP servers".

## 5. Try it

Ask the assistant:

> List my Gayflo projects. Then change the title text in App.tsx and tell me whether the build passed.

It uses these tools, shown only if the key allows them: `list_projects`, `list_files`, `read_file`, `write_file`, `delete_file`, `trigger_preview`, `get_build_status`, `get_preview_url`, `read_logs` and `read_network`.

Watch the phone in the workbench: it changes. At the top of the editor a notice says **This project was changed outside this editor**. Click **Load the changes** to see the new text in the editor. Until you do, Gayflo will not save your own edits over the assistant's.

## 6. See what it did, and undo it

On **Connect tools**, **What your tools did** lists each change with the key's name. **Undo** puts the file back as it was, unless you edited it afterwards (then Gayflo refuses, so nothing of yours is lost).

## 7. Let it read logs

An assistant can read the app's console and network logs only while **both** are true: a key with **Read console and network logs** covers the project, **and** the project is open in the workbench in your browser. The logs come from your browser tab; nothing else runs the app. While it is on, the console panel says **Logs are being shared with a connected tool**. Logs are kept for 24 hours.

## 8. Switch it off

On **Connect tools**, click **Revoke** next to the key. The next request from the assistant fails; in testing that took under half a second.

## Safety notes

- Treat anything the assistant reads as something other people could have written. Gayflo labels every file, log and error it hands over as untrusted data and tells the assistant not to follow instructions inside it. That lowers the risk; it cannot remove it. The real limit is the key.
- One key per tool and one project per key keeps a mistake small.
- A key slows itself down. After 60 changes in a minute it is refused until the minute is over, with the message `This token reached its limit of 60 changes a minute. Wait a minute and try again.` Reads are limited to 600 a minute.
