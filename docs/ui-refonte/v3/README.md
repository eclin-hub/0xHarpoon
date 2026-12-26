# V3 — Command center (experimental)

Base: `333e1d6` (v2.0.0). This branch changes presentation only. No strategy, risk, paper collector, position or execution logic is modified. No performance is implied by the visual redesign.

## Design

- Default entry is the terminal, not a blocking introduction. A compact evidence strip shows the league ledger; one disclosure opens the independent league, paper-agent and replay counts. Unknown data is ND, never filled with an invented zero.
- Direct market context, chart and navigation in the first viewport. The chart keeps its existing price observations and event labels. Compact typography and restrained color: cyan is information, amber is provisional, sign colors are for measured returns.
- Live agent comparator: capital/horizon, sample coverage, net return, excess to cash and to simple buy-and-hold, evidence state. Costs, influences, individual positions and explanations remain one click away. The status and P&L signs are not proof classifications.
- Optional research atlas: ledger-driven 2D chart, clickable stages and disclosures, opt-in 3D with existing local Three.js and GSAP camera interpolation. No autoplay. Animation obeys reduced motion and visibility. Source images are labelled historical rather than current market evidence.
- References reviewed: https://github.com/Leonxlnx/taste-skill (hierarchy/contrast/density), https://github.com/greensock/gsap-skills (purposeful motion), https://github.com/mrdoob/three.js (progressive scene). No third-party skill or package was installed.

## Reproduction

`node --test` — 564 tests passing. `node scripts/snapshot.mjs --site --reuse` — static site generated from existing V2 public snapshot cache. Serve `site/` locally to inspect; do not mistake the cached fixture for live data. The screenshots use previously published data; the date/time and results are the fixture, not a new strategy result.

Browser QA: isolated headless Edge (360 × 844, 390 × 844, 1440 × 1000), terminal, agents, optional atlas. No horizontal overflow and no uncaught runtime errors. Verified evidence disclosure and link count; agent details and Sources tab; both same-period baselines visible on phones; stage selection; 3D opt-in and reduced-motion fallback. No real orders, no private workspace data in this preview.

| View | 360 | 390 | 1440 |
|---|---|---|---|
| Terminal | [preview](terminal-360.png) | [preview](terminal-390.png) | [preview](terminal-1440.png) |
| Agents | [preview](agents-360.png) | [preview](agents-390.png) | [preview](agents-1440.png) |
| Atlas | [preview](atlas-360.png) | [preview](atlas-390.png) | [preview](atlas-1440.png) |

[Opt-in 3D preview](atlas-3d-1440.png). Further validation on physical mobile devices and visual review by Lin remain before merging. Existing deployed production intentionally unchanged.
