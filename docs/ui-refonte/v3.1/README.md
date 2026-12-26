# V3.1 — research atlas, second design pass

Experimental branch only. The previous V3 was an improvement in usability but its desktop presentation still looked like a dark SaaS landing page: oversized slogan, generic three-card row and a low-contrast 3D cluster. This pass is a visual and information-architecture correction, not new alpha.

## What improved

- An editorial research index replaces the slogan/marketing hero. The optional atlas opens on the data, with a thin timeline of actual stage counts instead of repeated KPI cards.
- Selecting a step now changes the 2D chart's cohort using the same ledger history and status semantics as the funnel, including a genuine empty state at zero. The outcome breakdown is beside the chart on desktop and directly beneath on mobile. PF is the laboratory profit factor, not a forward result.
- The 3D view is an optional representation of the same ledger: brighter paths, red reject endpoints, real count labels at four gates, and explicit GSAP focus-camera transitions. It retains the static 2D fallback and reduced-motion behavior; no decorative performance series.
- The old three promotional screenshot cards have been replaced by lightweight links. The laboratory-to-observed-price comparison remains visible ahead of shortcuts; exact historical losses are not removed.

## Honest audit

Strength: distinctive, inspectable research path; small mobile consumes less scroll; stage selection now changes actual information, not just decoration. Desktop negative outcomes remain clearly visible without a warning banner monopolizing space. The agent comparator and direct-entry terminal remain the more important operational screens.

Weakness: still uses existing project typography and a custom shader with illustrative line geometry; it is not an audited brand design. 3D illustrates progression, not a spatial statistical relationship. Its added cognitive and GPU cost makes 2D the default. No verified market edge has emerged from this design work. Physical-device touch and performance checks, observed-user testing and Lin's visual judgment remain before any release.

## Validation and previews

- Full Node test suite, static snapshot fixture, and isolated Edge browser at 360×844, 390×844, 1440×1000. All displayed strategy counts are from the same existing public V2 cache, not fresh claims.
- Browser checks: full terminal and comparator; actual cohort selection (25 at simulation) and explicit empty state (0 in place); opt-in 3D, four count labels, selected-stage focus, reduced-motion fallback. No horizontal overflow and no uncaught runtime errors. No production modification.

| View | 360 | 390 | 1440 |
|---|---|---|---|
| Terminal | [preview](terminal-360.png) | [preview](terminal-390.png) | [preview](terminal-1440.png) |
| Agents | [preview](agents-360.png) | [preview](agents-390.png) | [preview](agents-1440.png) |
| Atlas | [preview](atlas-360.png) | [preview](atlas-390.png) | [preview](atlas-1440.png) |

[Optional 3D overview](atlas-3d-1440.png) · [Simulation focus](atlas-3d-simulation-1440.png)
