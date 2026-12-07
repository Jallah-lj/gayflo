# 12 — Device and browser matrix

> **Status (2026-12-07, updated in Phase 2).** The catalogue is no longer from memory: the lineup was checked against news and the makers' spec pages on 2026-12-07, and the code (`packages/devices/src/catalogue.ts`) records a **provenance level and check date for every fact**. What is *not* verified is stated per row below. The table in section 1 is generated from the catalogue, so it cannot drift from the code.

## 1. Frame catalogue (portrait; logical points / dp)

Levels: **vendor** = read on the maker's own spec page; **derived** = computed from vendor facts (pixels ÷ scale); **secondary** = independent developer reference; **estimate** = our guess, shown as such in the UI. Insets columns: portrait top / bottom · landscape top / right / bottom / left.

| Device | Native pixels | Source | Logical size | Scale source | Insets | Insets source | Cutout |
|---|---|---|---|---|---|---|---|
| iPhone 17e | 1170 × 2532 px @ 460 ppi | [vendor](https://www.apple.com/iphone-17e/specs/) | 390 × 844 pt @3x | derived | 47 / 34 · 0 / 47 / 21 / 47 | estimate | notch |
| iPhone 17 | 1206 × 2622 px @ 460 ppi | [vendor](https://www.apple.com/iphone-17/specs/) | 402 × 874 pt @3x | derived | 62 / 34 · 20 / 62 / 20 / 62 | [secondary](https://useyourloaf.com/blog/iphone-17-screen-sizes/) | dynamic-island |
| iPhone Air | 1260 × 2736 px @ 460 ppi | [vendor](https://www.apple.com/iphone-air/specs/) | 420 × 912 pt @3x | derived | 62 / 34 · 20 / 62 / 20 / 62 | [estimate](https://useyourloaf.com/blog/iphone-17-screen-sizes/) | dynamic-island |
| iPhone 18 Pro | 1206 × 2622 px @ 460 ppi | [vendor](https://www.apple.com/iphone-18-pro/specs/) | 402 × 874 pt @3x | derived | 62 / 34 · 20 / 62 / 20 / 62 | estimate | dynamic-island |
| iPhone 18 Pro Max | 1320 × 2868 px @ 460 ppi | [vendor](https://www.apple.com/iphone-18-pro/specs/) | 440 × 956 pt @3x | derived | 62 / 34 · 20 / 62 / 20 / 62 | estimate | dynamic-island |
| Pixel 11 | 1080 × 2424 px @ 422 ppi | [vendor](https://store.google.com/product/pixel_11_specs) | 412 × 924 dp @2.625x | estimate | 40 / 24 · 24 / 0 / 24 / 40 | estimate | punch-hole |
| Pixel 11 Pro | 1280 × 2856 px @ 495 ppi | [vendor](https://store.google.com/us/product/pixel_11_pro_specs) | 410 × 914 dp @3.125x | estimate | 40 / 24 · 24 / 0 / 24 / 40 | estimate | punch-hole |
| Pixel 11 Pro XL | 1344 × 2992 px @ 486 ppi | [vendor](https://store.google.com/us/product/pixel_11_pro_specs) | 448 × 997 dp @3x | estimate | 40 / 24 · 24 / 0 / 24 / 40 | estimate | punch-hole |
| Galaxy S26 | 1080 × 2340 px | [vendor](https://www.samsung.com/latin_en/smartphones/galaxy-s26/specs/) | 360 × 780 dp @3x | derived | 36 / 24 · 24 / 0 / 24 / 36 | estimate | punch-hole |
| Galaxy S26 Ultra | 1440 × 3120 px | secondary | 412 × 891 dp @3.5x | estimate | 36 / 24 · 24 / 0 / 24 / 36 | estimate | punch-hole |

What is solid and what is not:
- **Solid (vendor):** native pixel counts for every phone except the Galaxy S26 Ultra (second-hand only: the Samsung page could not be fetched).
- **Derived:** iPhone logical sizes (vendor pixels ÷ 3). Android logical sizes come from reviewer and DevTools lists and agree with pixels ÷ scale to within rounding (a unit test checks this), but the *scale itself* is an estimate because Android density is user-adjustable.
- **Secondary:** safe-area insets for the iPhone 17 only. Landscape for Dynamic Island iPhones is top 20 / bottom 20 / sides 62 (Use Your Loaf, measured in Xcode). **This corrects the earlier version of this document**, which said ≈ 0 top / 21 bottom.
- **Estimate:** insets for the iPhone 17e (notch; copied from the same-sized notch iPhones), iPhone Air, iPhone 18 Pro and Pro Max (smaller island reported; insets copied from the 17), and **all Android insets** (Android publishes none). Bezel, cutout and corner geometry are always drawn approximately.
- **Not in the catalogue, on purpose:** foldables (iPhone Duo, Pixel 11 Pro Fold: non-goal, Q15), tablets, and the rumoured iPhone 18 / 18e (not released). The iPhone SE (3rd gen) is gone from the current lineup; the 17e replaces it. Pixel 10a is on sale but has no spec page fetched, so it is not included yet.
- Landscape rotation draws the cutout on the left; the simulated Android landscape insets assume that side.

**Closing the gap:** a measurement from a real phone (`env(safe-area-inset-*)` and `window.innerWidth/innerHeight/devicePixelRatio` on the share link) upgrades a row to **measured**. That needs the phones named in Q4b.

## 2. How the catalogue is protected
1. `packages/devices/test/catalogue.test.ts` fails if a fact has no `checkedOn` date, if a `vendor` fact does not cite a URL on `apple.com`, `store.google.com` or `samsung.com`, if frame geometry or insets are labelled `vendor`, if logical size is not pixels ÷ scale within rounding, or if the frame-size snapshot changes without a deliberate edit.
2. The Stage shows `About these numbers · weakest source: <level>` with each source and date, so the UI never presents an estimate as authoritative.
3. The e2e run selects every device in both orientations and checks that the *app itself* measures the catalogue's size, insets, pixel ratio and colour scheme.

## 3. Release test script (per release; blocks "tested on device" claims)

Run on **at least one current iPhone** and **one current Android phone** (Q4: which?). Record in `docs/qa/device-runs/<date>-<release>.md`: device model, OS version, browser/Expo Go version, tester, result per step.

| # | Step | Expected |
|---|---|---|
| 1 | Open share link from a QR scan | App loads ≤ 3 s on cellular |
| 2 | Edit a visible string in the workbench | Phone updates without manual refresh, ≤ 1.5 s |
| 3 | Introduce a syntax error | Phone keeps last good build; workbench shows error with line |
| 4 | Fix the error | Phone updates |
| 5 | Rotate the phone | Layout adapts; no clipped content in safe areas |
| 6 | Toggle OS dark mode | App follows via `useColorScheme` |
| 7 | Turn Wi-Fi off 10 s, back on | Viewer reconnects and shows the latest build |
| 8 | Revoke the link | Phone shows "link no longer available" within 5 s |
| 9 | Open a password-protected link with wrong then right password | Denied, then allowed |
| 10 | Screen reader (VoiceOver / TalkBack) on the viewer | Reads app content in logical order |
| 11 | (Native track, when it exists) Expo Go via QR | Same app renders natively; differences logged |

An unfilled run log means the release notes may not contain the words "tested on iPhone/Android".

## 4. Browser matrix (platform UI)
| Browser | Versions | Method |
|---|---|---|
| Chrome / Edge | latest 2 | Playwright automated |
| Firefox | latest 2 | Playwright automated |
| Safari macOS | latest 2 | Manual (needs a Mac) |
| iOS Safari (viewer) | 17+ | Real iPhone |
| Android Chrome (viewer) | 120+ | Real phone |

Playwright can emulate device viewports and touch, which is useful for CI but is **not** counted as a real-device test.

## 5. Addendum — environments I cannot test here
| Capability | Why not | Who/what resolves |
|---|---|---|
| Real iPhone/Android | No hardware or device cloud reachable | Owner (Q4) |
| Safari/WebKit on macOS | Linux sandbox (Playwright WebKit build is only an approximation) | Mac tester |
| VS Code extension install | No VS Code GUI here; can run extension tests headless via `@vscode/test-electron` only if downloads are allowed (`update.code.visualstudio.com` is not in the allow-list) | Owner's machine |
| Container isolation | No Docker | Q2 |
| External AI assistant integration | No outbound access to assistants | Owner/Q8 |
