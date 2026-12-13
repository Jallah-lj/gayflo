---
title: Open it on an Android phone
summary: Start LAN mode, make a share link, scan it with the phone's camera, and test your app on the real screen.
order: 3
claims: PH-1, PH-2, PH-3, PH-4, PH-5, PH-6, PH-8, PH-9, PH-10
verified_version: 0.1.0
verified_date: 2026-12-07
verified_by: the author (not a newcomer)
verified_result: not-run
verified_note: The computer side was checked with a phone-shaped desktop browser reaching the preview by the computer's network address. No real Android phone was used and Chrome on Android has never run it. The steps on the phone itself are NOT verified.
---
This page gets your running app onto an Android phone over your Wi-Fi, so you can test it with a real finger on a real screen. **Budget: 5 minutes.**

> **What has not been checked.** Nobody has yet opened a Gayflo link on a real Android phone. Everything below that happens on the phone is written from how Android phones normally work, not from a test. Please report what differs.

## Before you start

- You finished the [quickstart](/docs/quickstart) and can open a project.
- The phone and the computer are on **the same Wi-Fi network**. A "guest" network, a hotel or school network, or a router with "client isolation" often stops devices from reaching each other.
- The phone has Chrome (or another current browser).

## 1. Start LAN mode on the computer

Stop `npm run dev` with Ctrl+C. From the Gayflo folder, start phone sharing on a trusted network.

```bash
npm run dev:lan
```

This shortcut runs the same command as `npm run dev -- --lan`. Look for your computer's Wi-Fi address in the output.

```text
preview  http://192.168.1.23:4100
```

and a paragraph that begins **Phones on the same Wi-Fi**. If your computer has several network adapters, Gayflo picks the one that looks like your home or office Wi-Fi (addresses starting `192.168.`), and lists the others. If it picked wrongly, find your computer's Wi-Fi address and name it yourself:

```bash
npm run dev -- --lan --lan-host 192.168.1.23
```

To find it: on Windows run `ipconfig` and read **IPv4 Address** under your Wi-Fi adapter; on macOS run `ipconfig getifaddr en0` (Wi-Fi is usually `en0`); on Linux run `hostname -I`.

On Windows, the first time, a window asks whether to let **Node.js** through the firewall. Allow **Private networks**.

**What LAN mode opens.** Only the preview server listens on your network. The app at `localhost:3000` and the API stay on your computer, so nobody else can sign in or edit. Someone on your network can open a share link only if they have the link, and the link contains a secret they cannot guess. But the link travels over plain `http`, so someone watching the network could read it. Use LAN mode on a network you trust and stop it when you are done.

## 2. Make a link

1. On the computer, open `http://localhost:3000` (not the network address) and open your project.
2. Click **Share**, pick a time, and click **Create link**.
3. Scan the **new** QR code below the link. If you see **This computer only**, refresh the page and check that you started LAN mode. An older code pointing to `127.0.0.1` or `localhost` sends the phone back to itself.

## 3. Open it on the phone

1. Open the **Camera** app and point it at the QR code. If your camera app does not read QR codes, open **Google Lens** or the Google app and scan from there.
2. Tap the link that appears.
3. Your browser opens and your app fills the screen.

If scanning does not work, type the link into Chrome by hand. The link starts with the network address you saw in step 1.

Chrome may show **Not secure**: the link is `http`, so that is expected.

## 4. What to try

- **Edit on the computer.** Change some text in `App.tsx`. The phone updates by itself, usually within a second.
- **Rotate the phone.** Turn on auto-rotate if it is off. The app lays out again for landscape.
- **Switch to Dark.** Turn on the phone's dark theme (in Settings, under Display; the exact place differs by maker). The app sees the phone's real colour scheme.
- **Watch the edges.** The app is given the phone's real window size, so check that nothing sits under the camera cut-out or the gesture bar. The frame in the workbench uses estimated safe areas for most devices; this is how you find out whether they are right.

## 5. Put it on the Home screen (optional)

1. In Chrome, open the menu (the three dots) and choose **Add to Home screen**. If Chrome offers **Install app**, that works too.
2. Open the new icon.

This part has **not been tried on a real Android phone**. The computer side is checked: the page offers a manifest and an icon, and the browser accepts them. What Chrome on the phone does is expected, not seen. In particular, Chrome normally installs a full-screen app only from an `https` address, and LAN links are plain `http`, so expect a shortcut that opens in a Chrome tab. A real install needs hosting, which Gayflo does not have yet.

What does not change:

- The icon is only a shortcut to the link. When the link expires or you click **Turn off**, the icon opens **This link isn't available**. For a link with a password, the password is asked again after 12 hours.
- The icon's address contains the link's secret. Anyone who can unlock your phone can open it. Delete the icon when you are done.
- It works only while `npm run dev -- --lan` is running and the phone is on the same Wi-Fi.
- The icon is named **Gayflo preview** whatever your project is called.

## 6. Stop

Click **Turn off** next to the link, then stop `npm run dev` with Ctrl+C and start it the normal way.

## If it does not open

- The page never loads: check that the phone is on the same Wi-Fi and that the address matches the one printed. See [the phone cannot open the link](/docs/troubleshooting#the-phone-cannot-open-the-link).
- The page says **This link isn't available**: it expired or you turned it off. Make a new one.
- Anything else: [Troubleshooting](/docs/troubleshooting).

## What this does not do

The phone shows your app **in the browser**, not as an installed Android app. Installing it from an app store is not part of Gayflo: it is a web application. See [Limits](/docs/limits) for what that means.
