# Phase 2 — Device simulation

Status: **built and automatically tested in headless desktop Chromium; NOT compared with a real iPhone or Android phone** (blocked on Q4b). Safe-area insets for most devices are **estimates**, and the UI says so.

The plan, written before building, is [plan.md](./plan.md). Scope is RF-10 to RF-16 and milestone M2.

## Use it

```bash
npm ci
npm run dev        # http://localhost:3000, sign in, create a project
```

Open a project. The right-hand column is now a device:

- **Device** picker: five iPhones (17e, 17, Air, 18 Pro, 18 Pro Max) and five Android phones (Pixel 11, 11 Pro, 11 Pro XL, Galaxy S26, S26 Ultra).
- **Landscape / Portrait** rotates the frame. The app re-lays out live; it is not reloaded.
- **Light / Dark** changes the colour scheme the app sees (`useColorScheme`, `Appearance`, `prefers-color-scheme`). It is separate from your browser's theme.
- **About these numbers** shows, per fact, where it came from, how sure we are and when it was checked.
- **Show logs** opens Console and Network under the editor: levels, filter, expandable requests, **Clear**, **Export JSON**.

Your choice is remembered in this browser. Share links are unchanged: a phone that opens one *is* the device, so it gets its own real size, scheme and insets, and never sends logs anywhere.

### In your app

```tsx
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme, useWindowDimensions } from 'react-native';
```

- `react-native-safe-area-context` is now a supported import (`SafeAreaProvider`, `SafeAreaView`, `useSafeAreaInsets`, `useSafeAreaFrame`, `SafeAreaInsetsContext`, `SafeAreaFrameContext`). `SafeAreaView` from `react-native` also uses the simulated insets.
- `Platform.OS` is `web` on every device (Q14).
- Limits you will notice: `fontScale` is always 1; only plain `(prefers-color-scheme: dark|light)` media queries follow the simulated scheme; the status bar always reads 9:41 with a full battery.

## Verify it

| Claim | Command | Expected |
|---|---|---|
| Types are sound | `npm run typecheck` | no output (now also covers `apps/preview`) |
| Unit and integration tests | `npm test` | 12 files, **192** tests pass |
| Design tokens respected | `npm run lint` | `design tokens: 19 files clean` |
| Everything end to end in a real browser | `node scripts/setup-browser.mjs` once, then `LD_LIBRARY_PATH=/tmp/al2023x/lib npm run e2e` | `30/30 steps passed` |

Checked from a fresh `git clone` (`npm ci`, 192 tests, lint, typecheck, and `E2E_SCHEME=dark npm run e2e` 30/30) on 2026-12-07; the light-scheme run is 30/30 too. Stop `npm run dev` before `npm run e2e` (two Next dev servers cannot share a directory).

## M2 exit criteria

| Criterion | Result | Evidence |
|---|---|---|
| RF-10 frames for current iPhones and Androids | **met** (desktop browser) | e2e selects all 10 devices; 29 catalogue tests |
| RF-11 orientation with correct resize | **met** | e2e: 20 device × orientation combinations; the iframe is exactly the catalogue's width and height and the app measures it |
| RF-12 insets visible through standard APIs | **met for the simulation; the *values* are partly estimates** | e2e: a test app prints `useSafeAreaInsets()`, `Dimensions`, `devicePixelRatio` and the 20 combinations match the catalogue |
| RF-13 dark mode through `useColorScheme` | **met** | e2e: scheme flips live with no reload (the app's load timestamp is unchanged) |
| RF-14 console panel | **met** | e2e: log, info, warn, error, objects, `%s` formatting, uncaught errors and unhandled rejections; filter by level and text |
| RF-15 network panel | **met** | e2e: `fetch` (POST with body, 404, refused connection) and `XMLHttpRequest`: method, URL, status, duration, sizes, headers, truncated bodies |
| RF-16 logs persist, clear, export | **met as scoped (A19)** | e2e: Export JSON checked for content and credentials; Clear. Logs survive rebuilds and file switches, **not** a page reload, and are not stored on the server |
| Frame sizes match the verified catalogue (snapshot test) | **sizes met; insets not verified** | `catalogue.test.ts` inline snapshot; insets are `secondary` or `estimate` |
| Test app shows the selected device's values | **met** | e2e (above) |
| 1,000 events/s does not freeze the UI | **met in this environment, with a visible cost** | see below |
| Real-device comparison of safe area and dark mode | **NOT RUN** | Q4b |

### Load test (2026-12-07; 2 vCPU / 3 GB sandbox; headless Chromium 158; log panel open, the heaviest case)

The test app logs on a timer for 3 s; the test measures how late a 20 ms timer on the workbench page fires (a frozen page fires it very late).

| Case | Result |
|---|---|
| Idle, panel open | p95 0 ms late, max 9 ms |
| **1,000 events/s** (app produced 3,107; the panel counted 3,109, which includes two framework lines) | **p95 109 ms, max 168 ms** late; 1,109 oldest rows discarded by the ring buffer |
| 5,000 events/s (above the 2,000/s cap) | p95 109 ms, max 172 ms late; 8,951 events reported as dropped at the rate cap |

Read these honestly: the page never froze (max under 200 ms, no run over the 500 ms limit the test enforces), but it is **not smooth** during a flood: timers run about 100 ms late. Playwright was listening to every console message at the same time, and the app and workbench shared one process, so a real browser should do better, but I did not measure that. Do not quote these numbers for a phone.

## Security evidence (gate G2)

| G2 item | Status | Evidence |
|---|---|---|
| Payload size caps and rate limits; ring buffers bounded (T-37) | tested | `sanitizeEvents` unit tests; both floods in e2e |
| Logs treated as untrusted, rendered as text (T-38) | tested | e2e: `<img onerror>` and `<script>` in a log line stay text; the page title is unchanged |
| Bridge validates origin and message schema; forged `postMessage` ignored (T-35) | tested | e2e: the app sends forged events, `ready`, `env` and `hello` to the workbench and the shell; nothing appears and the environment does not change. Unit tests for `sanitizeEnv` and `sanitizeEvents` |
| Credential headers redacted (T-36) | tested, **stricter than the gate** | e2e export: `Authorization`, `X-Api-Key` request and response values are `[redacted]`, no secret string is in the file. There is no toggle to show them |
| A foreign site cannot frame the preview (T-39) | tested | e2e: a page on another origin ends on an error page, never on the share URL |
| Catalogue checked against vendor documents | **partly** | links and date for every fact; Galaxy S26 Ultra pixels are second-hand; insets are unverified |

## What I changed beyond the plan

- Fixed a stale claim in doc 12: landscape insets for Dynamic Island iPhones are top 20 / bottom 20 / sides 62, not ≈ 0 top / 21 bottom. Replaced the model list with today's lineup (the iPhone SE is gone; the 17e replaces it).
- Vendor bundle toolchain bumped `gf1` → `gf2` (new module, `SafeAreaView` replaced). Old cached bundles are not reused. Vendor bundle is now 1,171 KB (was 1,169 KB); the app-frame script is 8.3 KB.
- Added threats T-35 to T-39 (doc 04), ADR-026 to ADR-031 (doc 09), A16 to A19 and Q14/Q15 (doc 08).
- `apps/preview` is now part of `npm run typecheck`.

## What remains

- **Q4b:** name the phones, then run the release script in doc 12 §3 and measure real insets with `env(safe-area-inset-*)`. Until then M1 and M2 each have one open criterion.
- Insets for the iPhone 17e, Air, 18 Pro, 18 Pro Max and every Android phone are estimates. The Galaxy S26 Ultra pixel count is second-hand (the Samsung page could not be fetched). Pixel 10a and Galaxy S26+ are not in the catalogue.
- Not tested: Safari or WebKit, Firefox, any phone browser. No manual keyboard or screen-reader pass. The log tabs are buttons with the `tab` role but do not yet support arrow keys; axe reports 0 violations, which does not cover that.
- Not built: foldables (Q15), `fontScale`, a configurable status bar, server-side log storage (Phase 3).
- Known cosmetic limit: bezel, cutout and corner shapes are drawn approximately; the iPhone 17e notch and the 18 Pro island sizes are estimates.

**Next phase (3, AI and developer connectivity) is not started.** It needs your decisions on token scopes, retention of logs for `read_logs`, and Q8 (which AI assistants).
