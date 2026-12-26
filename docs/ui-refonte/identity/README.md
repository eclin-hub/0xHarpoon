# HARPOON / Instrument 01

Experimental identity study, based on the V3.1 research branch. Not a new alpha claim, not on main.

## Direction

A quantitative research vessel rather than another cyan dashboard. A graphite/forest instrument panel faces a warm archival research plate. Copper is reserved for links/selection, red for rejected/loss outcomes, green for positive figures. A sharp harpoon wordmark, cut corner, fine calibration ticks and tight condensed Archivo titles are repeated across the optional atlas, terminal, agents, leagues and registry. The entry point is still the functional terminal: no compulsory splash screen.

- **Sounder:** genuine radial cohort map. One ray per ledger strategy, angle by creation order, radius by furthest observed stage (outer gate = in selection now). The real fixture shows 195 → 25 → 6 → 0, including 178 rejects. Hover, touch or keyboard arrows/End inspect an actual strategy and open its exact complete registry entry. All numbers remain sourced from the data; no decorative market chart.
- **Proof plates:** high-contrast paper verdicts on the terminal, agent comparator, league progression and registry. Missing data stay ND, and the negative historical replays remain visible.
- **Mobile navigation:** compact single-row header, native in-page section dropdown (two interactions to any long panel), retained quick dock and searchable full menu. Agent rows still expose net, both comparators and status together.
- **Immersion:** enlarged optional live Three.js path view, copper/red threads, four clamped labels included in the visual test; short GSAP reveal and stage camera changes with reduced-motion and 2D fallback. The flowing geometry is illustrative, never sold as return evidence.

The three supplied repositories informed the design approach: [taste-skill](https://github.com/Leonxlnx/taste-skill) for a specific art direction and visual browser feedback, [GSAP skills](https://github.com/greensock/gsap-skills) for purposeful and bounded motion, [Three.js](https://github.com/mrdoob/three.js) for the existing optional spatial scene. No new framework, external fonts, video requests or network dependency for the presentation.

## Actual verification

- Static build reused the existing public cache dated 25/12/2026. Data, fees, trading rules, ranking, model outputs and strategy verdicts were not edited.
- Node suite plus a new test that checks one-to-one ray membership, cumulative stage counts, empty input and relegated status.
- Actual Edge screenshots at 360×844, 390×844, 1440×1000 across five routes. No horizontal page overflow and no uncaught runtime exceptions. Interactions: native section dropdown scroll to the chosen block, menu open/close, row expansion and Sources tab, all stage transitions and empty state, selector keyboard, exact-link registry then return to complete ledger, optional 3D with reduced-motion fallback. The chart labels are checked against canvas bounds.
- Reproduce with Node 22+ and Microsoft Edge: build a static snapshot with a previously collected public cache (`node scripts/snapshot.mjs --site --reuse`); confirm `site/paper/strategy_ledger.json` exists; then `node scripts/qa-identity.mjs`. Set `EDGE_EXE` if Edge is installed elsewhere. The script starts a new headless profile, serves only the local static snapshot, blocks HTTPS and captures screenshots. This is intentionally not a live-data benchmark.

| View | 360 | 390 | 1440 |
|---|---|---|---|
| Identity / atlas | [preview](signature-360.png) | [preview](signature-390.png) | [preview](signature-1440.png) |
| Terminal | [preview](terminal-360.png) | [preview](terminal-390.png) | [preview](terminal-1440.png) |
| Agents | [preview](agents-360.png) | [preview](agents-390.png) | [preview](agents-1440.png) |
| League index | [preview](leagues-360.png) | [preview](leagues-390.png) | [preview](leagues-1440.png) |
| Registry | [preview](ledger-360.png) | [preview](ledger-390.png) | [preview](ledger-1440.png) |

[Selected sounder ray](signature-ray-1440.png) → [Exact registry detail](ledger-ray-1440.png) · [3D](immersion-3d-1440.png) · [3D simulation focus](immersion-3d-simulation-1440.png) · [Mobile menu](menu-390.png) · [QA record](qa.json).

## Honest limits

This is a coherent, testable design direction, rather than a certified aesthetic grade. The content pages deliberately retain their data tables and existing logic; minor secondary pages have only inherited the shared visual system, not an individual full redesign. A physical phone, Safari, sustained GPU performance and Lin's actual workflow testing remain unverified. The snapshot is dated and some feeds are stale; no profitable strategy is established by this work.
