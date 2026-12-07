# 07 — Design brief

## 1. Intent
Gayflo is a **workbench**, not a landing page. The user is mid-task: editing code, looking at a phone-shaped rectangle, reading a log. The interface should feel like a well-lit bench in a print shop: warm paper, black ink, one red proofing pencil. The product's subject is *a change travelling from a keystroke to a phone*, so the single recurring visual idea is **the proof mark**: a small vermilion tick that appears next to the thing that just changed (a saved file, a published build, a rendered revision).

## 2. What we are deliberately not doing
- No purple/indigo gradients, no glassmorphism, no glowing orbs, no gradient text.
- No stock hero illustration, 3D phone mock floating at an angle, or abstract blobs.
- No three-column feature-card grid with icon-in-circle. Pages are task layouts, not marketing templates.
- No emoji as iconography. No decorative animation.
- No lorem ipsum: every frame shows realistic app content (see §7).

## 3. Palette (one palette; light + night variants)

| Token | Light | Night | Use |
|---|---|---|---|
| `paper` | `#F3EFE6` | `#141517` | App background |
| `paper-2` | `#E7E1D3` | `#1C1D20` | Panels, editor gutter, device-bezel surround |
| `ink` | `#17181B` | `#ECE8DD` | Primary text, borders at full strength |
| `ink-2` | `#4A4A46` | `#A9A69C` | Secondary text |
| `ink-3` | `#5E5D56` | `#8C897F` | Tertiary/meta (≥ AA on both paper tones) |
| `rule` | `ink @ 14%` | `ink @ 16%` | Hairlines |
| `signal` | `#C8381C` | `#FF6A4A` | The one accent: primary action, proof mark, focus ring, live indicator |
| `ok` | `#1F6B45` | `#5FD08F` | Build ok, connected |
| `warn` | `#8A5A00` | `#F0B94A` | Warning, queued |
| `err` | same as `signal` + icon + text | | Errors are never colour-only |

Measured WCAG contrast (computed 2026-12-07): ink/paper 15.5; ink-2/paper 7.8; ink-3/paper 5.8 and on paper-2 5.1; signal/paper 4.5 (text ≥ 18 px or bold, or paired with icon/label — **not used for small body text**); night ink/paper 14.9; night signal 6.5; ok 5.6; warn 5.2; night ok 9.5; night warn 10.2. Semantic colours are never the only carrier of meaning.

Rules: signal covers **< 5 % of any screen**. Gradients: none. Shadows: none; depth comes from hairlines and a 2 px offset "pressed paper" edge on the device stage only.

## 4. Typefaces (one pairing)

| Role | Face | Source | Why |
|---|---|---|---|
| Display / headings, large numerals | **Instrument Serif** (regular + italic) | `@fontsource/instrument-serif` | Editorial warmth; distinctive vs. the sans-everywhere dev-tool look; used sparingly, ≥ 28 px |
| UI, body, code | **IBM Plex Sans** 400/500/600 and **IBM Plex Mono** 400/500 | `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` | One designed family for UI and code, so editor and chrome align on metrics; excellent legibility at 12–14 px |

Self-hosted via npm (egress to Google Fonts is blocked, and it avoids leaking viewer IPs). `font-display: swap`, Latin subset only, preload the two used weights. Budget: ≤ 120 KB fonts on the first load of the app shell.

Scale (px / line-height): `12/16` meta · `13/20` UI dense · `15/24` body · `18/28` lead · `28/32` serif h2 · `44/46` serif h1 · mono `13/20`.
Numerals in logs and timings use Plex Mono tabular figures.

## 5. Spacing scale
4-pt base; only these values appear: **2, 4, 8, 12, 16, 24, 32, 48, 64**.
Hairline = 1 px. Radius: **0** for panels, **6** for inputs/buttons, device-frame radii come from device data (doc 12). Touch targets ≥ 44 × 44 px on mobile viewport; ≥ 28 px high in dense desktop chrome with ≥ 4 px gap.

Layout grid (desktop workbench): 12-column, 16 gutter; workbench is a **three-pane split** — files (240) · editor (flex) · stage (min 380) — with draggable hairline dividers and keyboard-resizable (arrow keys, 16 px steps).

## 6. Motion
Motion is allowed only where it explains a **state change**; otherwise none.

| Where | What | Duration | Why |
|---|---|---|---|
| Proof mark | Tick draws in beside file/build when saved/published | 160 ms ease-out | Confirms the change landed |
| Stage reload | Old frame stays; new build crossfades in once rendered | 120 ms | Shows continuity; hides white flash |
| Build status | Slim 2 px line under the top bar: indeterminate while `building`, solid `ok`/`err` | n/a | Time passing |
| Panels | Log row appearance: none | 0 | Logs must be scannable |
| Orientation change | Frame rotates 90° and resizes | 240 ms ease-in-out | Makes the transformation understandable |

`prefers-reduced-motion: reduce` → all durations 0, indeterminate bar becomes static "building…" text. No parallax, no scroll-jacking, no hover-only reveals.

## 7. Device frames (see doc 12 for metrics)
- Drawn in SVG/CSS from data, not bitmaps: crisp at any zoom, themable, ~2 KB each.
- Faithful features: Dynamic Island / punch-hole camera, status bar, home indicator or Android gesture bar, corner radii, safe-area insets visible via an optional overlay (hatched `signal` @ 18 %).
- Neutral bezel in `ink` — no brand logos, no fake notches that don't exist on the device.
- **Realistic content is mandatory in every demo and doc screenshot:** a habit tracker ("Morning run · 3.2 km · 24:18"), a transit arrival board ("Line 4 · Kimironko → Nyabugogo · 6 min"), a grocery list, a settings screen with real labels. Never "Lorem ipsum" or "Item 1".
- A permanent small caption under the frame: `Web preview · react-native-web` (R-01). Native track gets `Native · Expo Go` when it exists.

## 8. Copy rules (R-01 enforcement)
- Say "web preview" for the framed rendering; "on device" only for a recorded real-device run.
- Don't say "works on iPhone" — say "opens in Safari on iPhone" or "runs in Expo Go on iPhone".
- Errors name the cause and next step: *"Build failed: `expo-camera` isn't available in web preview. Remove the import or mark this screen Native only."*
- Sentence case. No exclamation marks. No "Oops".

## 9. Screens, each tied to a task

| Screen | Task | Key content |
|---|---|---|
| **Projects** | Pick up where I left off | Plain table: name · last edit · last build state · share state. Primary action: *New project*. No cards. |
| **New project** | Start with something that runs | Three templates shown as *live miniature previews of the real template*, not icons |
| **Workbench** | Edit and see it | File tree · editor · stage with device selector; top bar: build line, share, device, theme, orientation |
| **Share** | Give someone a link | URL, QR (on-screen, high contrast), expiry, password, revoke, who/what can see (bundle is readable — T-18) |
| **Console / Network** (drawer) | Find out why it broke | Dense monospaced rows, level filter, copy row, request detail pane |
| **Tokens** | Let an agent in safely | Scope checkboxes (default narrow), project restriction, expiry, "shown once" confirmation, last-used column, revoke |
| **Activity** | Know what an agent did | Audit log with *Revert to this revision* |
| **Docs** | Get running in 15 min | Single column, 68 ch measure, step numbers, copy buttons, "verified on" stamp |
| **Share viewer** (phone) | See the app | The app full-bleed; a 24 px collapsible footer with *Hosted by Gayflo · Report* |

## 10. Wireframe — workbench (desktop ≥ 1200 px)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ gayflo / habit-tracker      ▬▬▬▬▬▬▬▬ building…     [iPhone 17 ▾] ◐  ⟲  Share │
├───────────┬───────────────────────────────────────┬──────────────────────────┤
│ src       │ 1  import { View, Text } from 'react- │      ┌───────────────┐     │
│  App.tsx ✓│ 2  export default function App() {    │      │  ◖  9:41   ◗  │     │
│  theme.ts │ 3    return (                         │      │ Morning run   │     │
│  screens/ │ 4      <View style={styles.screen}>   │      │ 3.2 km  24:18 │     │
│   Run.tsx │ 5        <Text>Morning run</Text>     │      │ ───────────── │     │
│           │                                       │      │ Streak  12 d  │     │
│           │                                       │      └───────────────┘     │
│           │                                       │  Web preview · rn-web      │
├───────────┴───────────────────────────────────────┴──────────────────────────┤
│ Console  Network                       [All ▾]  Clear                        │
│ 14:02:11.482  log   run saved (id=41)                                        │
└──────────────────────────────────────────────────────────────────────────────┘
```
(Device names above are placeholders; the actual list comes from doc 12 after verification.)

## 11. Accessibility commitments
Visible 2 px `signal` focus ring (offset 2); full keyboard path through the workbench including resizing panes; ARIA landmarks per pane; console rows are a `log` live region set to `off` by default (opt-in announce for errors); the device frame is `role="img"` with a text alternative, and the app inside it is reachable by Tab; target WCAG 2.2 AA; tested with axe plus a manual screen-reader pass on VoiceOver (macOS/iOS) per release.

## 12. Design acceptance (checked in Phase 1 and 2 PRs)
- [ ] Only palette tokens used (lint for raw hex in app CSS)
- [ ] Only spacing-scale values (Tailwind theme overridden, not extended)
- [ ] Only the specified fonts load (network tab check)
- [ ] No gradient, shadow, or emoji icon in the diff
- [ ] Reduced-motion variant verified
- [ ] Every screenshot contains realistic content
