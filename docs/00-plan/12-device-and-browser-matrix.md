# 12 — Device and browser matrix

> **Status: UNVERIFIED.** The sizes below are from my recollection of Apple/Google published specs. Apple and Google hosts are **not reachable** from this environment, so I could not check them (A13). They also may be out of date: today is 2026-12-07 and newer phones may exist that I don't know about. **Before M2 ships, a human or a networked session must verify every row against vendor documentation and record the link and date.** Until then the UI must not present these as authoritative.

## 1. Candidate frame catalogue (logical points / dp, portrait)

| Device | Width × Height | Safe area top / bottom (portrait) | Shape | Verified? |
|---|---|---|---|---|
| iPhone 16 | 393 × 852 | 59 / 34 | Dynamic Island | NO |
| iPhone 16 Plus | 430 × 932 | 59 / 34 | Dynamic Island | NO |
| iPhone 16 Pro | 402 × 874 | 62 / 34 | Dynamic Island | NO |
| iPhone 16 Pro Max | 440 × 956 | 62 / 34 | Dynamic Island | NO |
| iPhone 17 / 17 Pro | 402 × 874 | 62 / 34 | Dynamic Island | NO |
| iPhone 17 Pro Max | 440 × 956 | 62 / 34 | Dynamic Island | NO |
| iPhone Air | 420 × 912 | 62 / 34 | Dynamic Island | NO |
| iPhone SE (3rd gen) | 375 × 667 | 20 / 0 | Home button | NO |
| Pixel 9 | 412 × 923 | ≈ 48 / 24 (gesture bar) | Centre punch-hole | NO |
| Pixel 9 Pro XL | 448 × 998 | ≈ 48 / 24 | Centre punch-hole | NO |
| Galaxy S25 | 360 × 780 | ≈ 36 / 24 | Centre punch-hole | NO |
| Galaxy S25 Ultra | 412 × 891 | ≈ 36 / 24 | Centre punch-hole | NO |
| Small Android baseline | 360 × 640 | 24 / 0 | none | NO |

**Landscape:** swap width/height; iPhone safe area becomes ≈ 0 top / 21 bottom with ≈ 59–62 left/right insets for Dynamic Island models. Also unverified.

Gaps I know about: no foldables or tablets in v1 (non-goal); no iPhone/Pixel/Galaxy models released after my knowledge — **ask the owner for the current flagship list** (Q4).

## 2. Verification procedure for the catalogue (M2 task)
1. For each iPhone, check Apple's *Human Interface Guidelines → Layout → Specifications* and the *Tech Specs* page; record logical points and safe-area insets.
2. For each Android device, check Google/Samsung spec pages (resolution + density → dp) and measure insets on a real device or the Android Studio device definition.
3. Commit to `packages/devices/catalogue.json` with `source` URL and `checkedOn` fields; a test refuses entries without them.
4. UI shows a small `Specs checked <date>` link per device.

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
