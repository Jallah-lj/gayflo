---
title: Troubleshooting
summary: The messages you may meet, what they mean, and what to do about each.
order: 8
claims: TS-1, TS-2, TS-3, TS-4, TS-5, TS-6, TS-7, TS-8, TS-9, TS-10, TS-11, TS-12, TS-13
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: partial
verified_note: Every message quoted here was checked against the program's source, and the ones marked "seen" were produced on purpose and copied from the screen. Windows and macOS messages are not covered.
---
Find the message you see. If yours is not here, report the **first few lines** of the error, plus your operating system and `node --version`.

## Starting Gayflo

### Port 3000 (the app) is already in use

Another copy of Gayflo, or another program, is using the port. The message (seen) ends with a way to use other ports:

```bash
WEB_PORT=3001 npm run dev
```

In PowerShell write `$env:WEB_PORT=3001; npm run dev`. The same works for `API_PORT` and `PREVIEW_PORT`. Open the address the new run prints.

### Preview is disabled: its host name matches this app's host name

The app and the preview must not share a host name, or the preview's code could reach your session. Open **http://localhost:3000**, not `127.0.0.1:3000`. `npm run dev` redirects `127.0.0.1` to `localhost` for you; if you still see this message, you are running an older copy: `git pull`, then start again.

### spawn npx ENOENT

An old copy on Windows. Update (`git pull`) and run `npm ci` again.

### The sign-in code does not work

The code lasts 10 minutes and allows five attempts. Click **Use a different email** and start again to get a new code.

## The phone

### The phone cannot open the link

Go down this list:

1. If **Share** says **This computer only** or an old QR code starts with `127.0.0.1` or `localhost`, the phone is trying to connect to itself. Stop the server with Ctrl+C, run `npm run dev:lan` in the Gayflo folder, refresh the project and choose **Share** → **Create link**. Scan the new code.
2. Is the phone on the **same Wi-Fi** as the computer? Not mobile data, not a guest network.
3. Does the link start with the address printed after `preview` when you started? If not, you made the link before restarting: make a new one.
4. On Windows, did you allow Node.js through the firewall for **Private networks**? If you chose Cancel, open **Windows Security**, **Firewall & network protection**, **Allow an app through firewall**, and tick Node.js for Private.
5. Add `/healthz` to the preview address printed in the terminal, for example `http://192.168.1.23:4100/healthz`. Open that address on both devices. If only the computer shows `{"ok":true,…}`, check the network profile, firewall and router for settings that block devices from reaching each other.
6. Did the link expire or did you click **Turn off**? A dead link shows **This link isn't available**. Make a new one.

### LAN mode picked the wrong address

Computers with WSL, VirtualBox, Docker or a VPN have extra network adapters that a phone cannot reach. Gayflo puts Wi-Fi first and treats the usual virtual ranges (such as `192.168.56.x` from VirtualBox) as last choices, but it cannot know your network. The block printed at start lists every address it found. Use the one that `ipconfig` (Windows) shows under your Wi-Fi adapter, and name it yourself:

```bash
npm run dev -- --lan --lan-host 192.168.1.23
```

### I see "Cross-Origin-Opener-Policy header has been ignored" in the browser console

Harmless. The browser says so because the link is plain `http` on a network address. It changes nothing about how the app runs.

## The command line

### gayflo is not recognised / command not found

`npm link` did not put it on your PATH. Run it through npm instead, from the Gayflo folder, with `--` before the arguments:

```bash
npm run gayflo -- --version
```

### Not logged in. Run "gayflo login", or set GAYFLO_TOKEN.

Run `gayflo login` and paste a key. Create keys under **Connect tools**.

### This token is not valid. It may have expired or been revoked.

The key was revoked, or its time ran out (7 days by default). Make a new key and run `gayflo login` again.

### This token cannot do that. It needs the "project:write" scope.

The key does not allow that action. Keys cannot be changed: make a new one with the right choices (for example, the **Editor** preset for editing), then `gayflo login` again.

### This token reached its limit of 60 changes a minute. Wait a minute and try again.

A tool, or a loop, changed files too fast. Wait a minute. If a tool is looping, stop it.

### This folder is not linked to a project.

Run `gayflo init <project>` in an empty folder, or `gayflo link <project>` in a folder that already has the files.

### Cannot reach the Gayflo server at http://127.0.0.1:4000

Gayflo is not running, or is on another address. Start `npm run dev`, or pass `--server <address>`, or set `GAYFLO_API`.

## The editor and the preview

### Build failed · 1 error

Read the underlined line in the editor, or open the message in the list under the editor. The phone keeps showing the last version that built. Fix the error and it updates.

### … isn't supported in web preview yet. Supported imports: …

Your code imports a package the web preview does not have. Only the packages in [Limits](/docs/limits#what-your-code-may-import) can be imported.

### This project was changed outside this editor

A tool, the command line or another tab changed the project while this editor was open. Click **Load the changes** to bring them in. Until you do, your edits are not saved over them.

### The tool reads logs but they are empty

Logs reach a tool only while a key with **Read console and network logs** covers the project **and** the project is open in the workbench in your browser. Open the project and wait about ten seconds.

### Building the first version… never ends

The first build normally takes a second or two. If it stays, click **Reload preview** under the phone. If **Build timed out** is shown, a build took more than 10 seconds; simplify the project.
