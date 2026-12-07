# Phase 2 — Device simulation: plan (written before building)

> **Status: executed.** Results, deviations and what remains are in [README.md](./README.md). Two changes from this plan: the catalogue is a typed TypeScript module instead of `catalogue.json`, and the Galaxy S26+ and Pixel 10a were left out (no vendor page fetched).

Scope is RF-10 to RF-16 (`docs/00-plan/01-requirements.md`) and milestone M2. Nothing from Phase 3 (tokens, MCP, CLI, VS Code) is started.

## 1. What I verified first (2026-12-07)

The M2 exit criterion requires a catalogue "verified against vendor specs". Doc 12 listed phones from memory and was stale: today's lineup is iPhone 17e, 17, Air, 18 Pro, 18 Pro Max (and the foldable iPhone Duo) and Pixel 11 / 10a, Galaxy S26.

| Fact | Source | Level |
|---|---|---|
| Native pixel resolution and ppi: iPhone 17, 17e, Air, 18 Pro, 18 Pro Max | apple.com/…/specs pages, fetched today | **vendor** |
| Native resolution: Pixel 11 | store.google.com/product/pixel_11_specs | **vendor** |
| Native resolution: Galaxy S26 | samsung.com/latin_en/smartphones/galaxy-s26/specs | **vendor** |
| Scale factor (iPhone @3x), Android density (420 dpi → 2.625, 360-wide at 3.0), logical size | derived: pixels ÷ scale; scale from reviewers and DevTools device lists | **derived** |
| Safe-area insets, iPhone 17 / Pro family and Air | two independent developer references (Use Your Loaf measured in Xcode; 1440px.com) | **secondary** |
| Safe-area insets, iPhone 17e, iPhone 18 Pro (smaller Dynamic Island), all Android | none I can cite | **estimate**, shown as such |
| Apple's own layout page | its device table is script-rendered and did not load | not used |

Consequence: the catalogue stores a **provenance level per fact** (`vendor`, `derived`, `secondary`, `estimate`), and the UI shows the weakest level on screen. A test fails if a `vendor` fact has no URL on a vendor domain or any fact lacks a `checkedOn` date. The "frame matches the verified catalogue" criterion is therefore met only for sizes (derived from vendor pixels); **insets stay unverified until measured on a real phone (Q4b)**.

## 2. Design (with reasons)

| Decision | Reason |
|---|---|
| New `packages/devices`: `catalogue.json`, schema, `resolveEnvironment(device, orientation, scheme)` | One source of truth for frames, injection and tests; pure functions are easy to test. |
| Preview iframe is sized to the device's **logical** size and scaled with CSS `transform` | The app really lays out at 402×874 (so `Dimensions`, media queries and flex behave truthfully); scaling only changes how large it looks. |
| Dark mode: patch `matchMedia('(prefers-color-scheme: dark)')` in the app frame **before** the vendor bundle loads | react-native-web's `Appearance` reads that query once at load (verified in its source). |
| Pixel ratio: override `window.devicePixelRatio` in the app frame | `Dimensions` and `PixelRatio` read it. |
| Safe areas: vendor bundle replaces `SafeAreaView` and adds `react-native-safe-area-context` | RNW's `SafeAreaView` uses CSS `env()`, which is always 0 in a desktop iframe and cannot be overridden from outside. |
| Environment travels workbench → preview shell → app frame by `postMessage`, accepted only from a verified parent origin | Keeps the sandbox: the app frame still has an opaque origin and no `allow-same-origin`. |
| Console and network are captured **inside the app frame**, batched every 100 ms, relayed by the shell **only to a handshake-verified workbench**, never from share viewers | Viewer logs could contain a viewer's data; only the author's own workbench receives them. |
| Header values for `authorization`, `cookie`, `set-cookie`, `x-api-key` are redacted before leaving the app frame | Logs can be exported (RF-16); an exported file must not contain credentials. |
| Ring buffers: 2,000 console and 1,000 network events in the workbench, at most 200 events per 100 ms batch from the app, UI repaint throttled | Meets "1,000 events/s must not freeze the UI" by bounding work, and shows how many events were dropped. |
| `Platform.OS` stays `web` | Pretending to be `ios` or `android` would make apps take native-only branches that this web preview cannot run (R-01). See Q14. |
| Frames are flat SVG/CSS: bezel, Dynamic Island / notch / punch-hole, status bar with time and battery, home indicator | Design brief: no gradients or shadows; realistic content, no stock imagery. |

## 3. Assumptions (A16 onward)

- **A16** The simulated status bar shows a fixed time (9:41) and full battery, because live values add nothing to layout testing.
- **A17** Font scale is not simulated (`fontScale` stays 1): react-native-web has no system font-size setting to hook. Listed as a limit.
- **A18** Landscape insets for Dynamic Island iPhones follow the secondary source (top 20, bottom 20, left/right 62).
- **A19** Logs live for the workbench tab session (survive preview reloads and file switches, not a page reload). Server-side log storage is a Phase 3 decision (the MCP `read_logs` tool needs it).

## 4. Questions

| # | Question | Blocks? | Default I will use |
|---|---|---|---|
| Q14 | Should `Platform.OS` report `ios` / `android` per selected device? | No | Stay `web` (see above). |
| Q15 | Foldables (iPhone Duo, Pixel Pro Fold) are a v1 non-goal. Still excluded? | No | Excluded. |
| Q4b | Exact iPhone and Android models and OS versions for the real-device comparison | **Blocks the M2 real-device criterion** | Automated checks only; criterion stays open. |

## 5. Order of work

1. `packages/devices` and tests. 2. Bundler: safe-area and env modules, toolchain bump. 3. Preview shell: environment, console and network capture, handshake. 4. Workbench: device picker, frames, orientation, scheme, panels, export. 5. e2e (including a probe app that prints the values it receives and a 1,000 events/s stress), docs, checkpoint.
