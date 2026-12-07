---
title: Your first app in 15 minutes
summary: Install Gayflo, sign in, create an app, change it, watch it update, and share it.
order: 1
claims: QS-1, QS-2, QS-3, QS-4, QS-5, QS-6, QS-7, QS-8, QS-9
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: partial
verified_note: Followed command by command in a clean copy by a script and by browser automation on Linux. Not followed by a person who did not write it. Not tried on Windows or macOS.
---
You will have a running phone app in your browser, edit it, and open it in a second window. Budget: **15 minutes**, most of it waiting for `npm ci`.

| Step | What | Expected time |
|---|---|---|
| 1 | Check what you need | 1 min |
| 2 | Get the code and install | 3 min |
| 3 | Start Gayflo | 1 min |
| 4 | Sign in | 1 min |
| 5 | Create the app | 1 min |
| 6 | Change it and watch | 2 min |
| 7 | Try devices, rotation, dark mode, logs | 3 min |
| 8 | Share it | 2 min |

## 1. What you need

- **Node.js 22.18 or newer.** Check with `node --version`.
- **Git.**
- **Google Chrome or Microsoft Edge.** Safari and Firefox have not been tested.
- A terminal: Terminal on macOS and Linux, PowerShell on Windows.

Gayflo has been tested on Linux. Windows and macOS are not yet confirmed. If a step fails on your computer, [Troubleshooting](/docs/troubleshooting) lists the messages seen so far, and the first error lines are the useful thing to report.

## 2. Get the code and install

```bash
git clone https://github.com/Jallah-lj/gayflo.git
cd gayflo
git checkout arena/7747a2aa-gayflo
npm ci
```

You should see `added … packages` at the end of `npm ci` and no errors. Warnings about deprecated packages are normal.

> **Temporary step.** The `git checkout` line is needed only until the branch is merged into `main`. After that, drop it.

## 3. Start Gayflo

```bash
npm run dev
```

Leave this window open. After a few seconds it prints a block that starts with `Gayflo dev` and lists three addresses. The one to open is the first:

```text
app      http://localhost:3000
```

Open **http://localhost:3000** in Chrome or Edge. Use `localhost`, not `127.0.0.1`: the preview must live on a different host name from the app, so if you open the app at `127.0.0.1` Gayflo sends you to `localhost` by itself.

## 4. Sign in

1. Type any email address and click **Continue**. There is no password.
2. A grey box says **Development mode: no email is sent** and shows your six-digit code. Click **Fill it in**, then **Sign in**.

The code lasts 10 minutes and you get five tries. No email is sent in this version: the code on screen is the sign-in.

## 5. Create the app

1. Click **New project**.
2. Name it, for example `morning-run`. Use lowercase letters, digits and dashes, 2 to 39 characters. This name is also what the command line uses.
3. Under **Start from**, choose **Run log** (one screen), **Run tracker with tabs**, or **Transit board** (a list that opens a detail screen).
4. Click **Create and open**.

You land in the workbench: files on the left, the editor in the middle, a phone on the right. After a second or two the phone shows your app and the line under it says **Published revision 1**.

## 6. Change it and watch

1. Click `App.tsx` in the file list.
2. Find the text `Morning run` (in **Run log**) and change it to anything else.
3. Stop typing.

The phone changes in well under a second. On the author's test machine it took between 0.3 and 0.6 seconds from the change to the new text on screen. Gayflo saves for you; there is no save button.

Now break it on purpose: delete a closing bracket. The line at the bottom of the editor changes from **Published revision …** to **Build failed · 1 error**, the editor underlines the problem, and the phone keeps showing the last version that worked. Put the bracket back and it recovers.

## 7. Try the phone

Above the phone:

- **Device** picks one of five iPhones or five Android phones. The frame, the size the app sees and the safe areas follow the choice.
- **Fit** (the size menu) makes the phone as large as the space allows. Choose **Fit width** to fill the width of the space, or **100%**, **125%** or **150%** for a fixed size: the area scrolls down if the phone is taller than the window. Drag the divider left of the phone to give it more room.
- **Landscape** / **Portrait** rotates it. The app re-lays-out; it is not reloaded.
- **Light** / **Dark** sets the colour scheme the app sees. This changes the phone, not the page around it.
- **Show logs** (under the editor) opens the console and network logs of the running app.

The bottom line under the phone, **About these numbers**, tells you which sizes are exact and which are estimates. Read it once: some safe-area values are estimates until they are measured on real phones.

## 8. Share it

1. Click **Share**, choose how long the link lasts, optionally set a password, and click **Create link**.
2. Copy the link. It is shown once.
3. Open it in a private window. The app runs there, full screen, and follows your edits live.

Anyone with the link can run the app and read its compiled code. They cannot see your source files or edit anything. Click **Turn off** next to a link to cut it off: the viewer is disconnected at once.

This link works on your computer only. To open it on a phone, follow [iPhone](/docs/iphone) or [Android](/docs/android).

## Where to next

- [Open it on a phone](/docs/iphone)
- [Connect an AI assistant](/docs/ai-assistants)
- [What the preview is not](/docs/limits)
