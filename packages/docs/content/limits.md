---
title: Limits and what the web preview is not
summary: What Gayflo runs, what it only imitates, and the numbers you will hit.
order: 7
claims: LM-1, LM-2, LM-3, LM-4, LM-5, LM-6, LM-7, LM-8, LM-9, LM-10
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: partial
verified_note: Each number below is tied to the line of code that sets it, and the behaviour was exercised by the automated tests and the end-to-end run. Nothing here was compared with a real phone.
---
Read this page before you trust the preview with a decision.

## What you are looking at

Gayflo builds your React Native code for the **web** with `react-native-web` and runs it in a browser, inside a frame the size of a phone. It is not an iOS or Android app running on a phone or in a simulator.

What that means:

- `Platform.OS` is `web` on every device, including when you pick an iPhone or a Pixel. Code that branches on `ios` or `android` always takes the web path.
- **Native modules do not exist.** No camera, notifications, sensors, file system or biometric login.
- The frame, the screen size and the colour scheme are simulated. The safe areas (notch, Dynamic Island, gesture bar) are **estimates** for most devices. The line **About these numbers** under the phone says which are exact.
- The font scale is always 1. A user's larger-text setting is not simulated.
- The frame's status bar always reads 9:41 with a full battery, and `expo-status-bar` draws nothing.
- Only plain colour-scheme media queries (`prefers-color-scheme: dark` and `light`) follow the simulated scheme.
- Scrolling, touch feel, text rendering and performance on a real phone will differ. Open the app [on a real phone](/docs/iphone) for the parts that matter.

There is **no native app, no Expo Go link, no TestFlight or Play Store build**. Gayflo is a web application and is not published to a store. A share link can be put on a phone's home screen, but that is still the web page, and it stops working when the link does.

## What your code may import

Only these:

`react`, `react/jsx-runtime`, `react/jsx-dev-runtime`, `react-dom`, `react-dom/client`, `react-native`, `react-native-safe-area-context`, `expo-status-bar`

Anything else fails the build with `… isn't supported in web preview yet. Supported imports: …`. You cannot add npm packages.

The workbench's **Dependencies** panel scans the current source files and shows which imports the preview detected, where they are used, and which assets are present. It is an audit only: it does not install packages. PNG, JPEG and SVG assets can be uploaded and imported; fonts and native asset packages are not supported by this local preview yet.

## Project limits

| What | Limit |
|---|---|
| Files per project | 500 |
| One file | 2 MB |
| Whole project | 20 MB |
| File types | `.ts`, `.tsx`, `.js`, `.jsx`, `.json`, `.md`, `.txt`, `.css`, `.svg`, `.png`, `.jpg`, `.jpeg` |
| Folder depth | 8 |
| One build | 10 seconds, then it stops with **Build timed out** |
| Project name | 2 to 39 lowercase letters, digits or dashes |

## Browsers

Tested: desktop Chromium (Chrome, Edge). **Not tested:** Safari, Firefox, and any real phone. Tested on Linux only; Windows and macOS are not confirmed.

## Share links

- Anyone with a link can run the app and read its compiled code, but not your source files, and cannot change anything.
- You choose how long a link lasts (1 hour to 30 days, or never) and may add a password. **Turn off** cuts it at once.
- A link made for a tool by a key has no password and lasts 24 hours, 7 days at most.
- On your own computer a link works only on your computer, unless you start [LAN mode](/docs/iphone#1-start-lan-mode-on-the-computer). LAN mode uses plain `http`.

## Keys

| What | Limit |
|---|---|
| Active keys per person | 25 |
| Lifetime | 7 days by default, at most 90 |
| Changes per key | 60 a minute |
| Reads per key | 600 a minute |
| Console logs kept per project | the latest 2,000 |
| Network logs kept per project | the latest 1,000 |
| How long logs are kept | 24 hours |

## Sign-in

There is no email delivery in this version. The six-digit code is shown on the sign-in page itself, so Gayflo is meant for your own computer, not for a server other people use. The code lasts 10 minutes and allows five attempts.

## Not built yet

OAuth and a public https address (needed for Claude on the web and ChatGPT), hosting, a worker that isolates untrusted code, store builds, a marketplace release of the VS Code extension and a published CLI package. See the phase notes in the repository for the plan.
