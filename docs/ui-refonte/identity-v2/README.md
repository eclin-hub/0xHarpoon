# HARPOON / Instrument 02 — the instrument becomes useful

Second finish of the experimental [Instrument 01](../identity/README.md), same branch. Main and release remain unchanged.

## Material changes

- **Phone:** the market panel now fits the asset selector, four time windows and three catalyst layers without a horizontal belt. All remain functional (asset, window, per-source filter, SONAR and live toggles). The optional atlas hero is shorter, and the terminal section picker still takes two actions to reach a long block. Coarse-pointer touch targets reach 44 px for market window/layer buttons.
- **Sounder lens:** choose all, historical simulation, historical selection, current selection, remaining/rejected. The stage controls synchronize the lens and graph; no filtering rewrites original stages, timestamps or counts. The previous exact ledger deep links remain.
- **Read two trajectories:** select any two real strategies using the native, grouped selectors or touch/keyboard the rays in comparison mode. The A/B markers identify the two endpoints. The table shows each actual status, stage, PF, and trade counts at laboratory and observed-price stages; unavailable information is ND, measured zero is zero. No ranking is inferred between unequal samples.
- **Optical motion:** a single controlled 1.45 s GSAP sweep of the existing ledger, stop button, no new data or automatic infinite animation. Motion stops when hidden or off-screen, and is omitted under reduced motion. The existing opt-in 3D inspection remains.
- **Coherent visual progression:** the four stage tracks are proportional to actual counts; the observed-price evidence shows the exact PF values on a common scale with the PF=1 threshold, not a fictional equity curve. The examples are explicitly selected from observed-price failures and the gap is not claimed to be only fee attribution.

## Evidence

From the same public fixture (25/12/2026): 195 rays, 25 historical simulations, 6 selections, 0 current selections, 178 rejects. The browser test checks the entire lens, and verifies a real pair whose observed PF is 1.13 versus ND, not a fabricated contrast. Trading rules, accounting, market data and strategy verdicts were not edited.

- 568 automated tests, including two new pure lens/comparison tests.
- 15 Edge views at 360×844, 390×844, 1440×1000, no page overflow or uncaught exceptions. Exact comparison and registry deep-link/reset tested at all widths, all markets/buttons measured within their panel, asset ETH and 14-day window and news-off toggled then restored, section picker and agent details checked.
- Actual emulated touch taps tested on a 390px mobile/coarse-pointer viewport: a ray selected the original record; the 14-day market window responded, 44 px height. Reduced motion stopped the sweep and 3D. Missing ledger independently simulated: all numbers ND and controls disabled. Physical Safari and endurance GPU performance remain unverified.

| View | 360 | 390 | 1440 |
|---|---|---|---|
| Identity / atlas | [preview](signature-360.png) | [preview](signature-390.png) | [preview](signature-1440.png) |
| Terminal | [preview](terminal-360.png) | [preview](terminal-390.png) | [preview](terminal-1440.png) |
| Agents | [preview](agents-360.png) | [preview](agents-390.png) | [preview](agents-1440.png) |
| Comparison | [preview](comparison-360.png) | [preview](comparison-390.png) | [preview](comparison-1440.png) |
| Market controls | [ETH/14d](market-controls-360.png) | [ETH/14d](market-controls-390.png) | [terminal](terminal-1440.png) |

[A/B pinned on the sounder](comparison-pins-1440.png) · [Sweep in action](sweep-1440.png) · [Observed-price proof](observed-proof-1440.png) · [3D](immersion-3d-simulation-1440.png) · [Touch sounder](signature-touch-390.png) · [Touch market controls](market-touch-390.png) · [QA record](qa.json).

Reproduce via the local cached static snapshot and `node scripts/qa-identity.mjs` (Node 22+, Edge; existing public fixture in site/paper). No live-source refresh is part of this test. No evidence of profitable alpha is claimed.
