# 0xHarpoon

Multi-market research terminal with paper-trading experiments and after-cost strategy diagnostics. Built to make research decisions inspectable, not to promise returns.

[Open the terminal](https://eclin-hub.github.io/0xHarpoon/) · [Agentic paper page](https://eclin-hub.github.io/0xHarpoon/agentic-trading.html) · [Experiment ledger](https://eclin-hub.github.io/0xHarpoon/ledger.html) · [Prop Firms Lab](https://eclin-hub.github.io/0xHarpoon/prop-lab.html)

![Research inputs enter a rule and cost model, then pass through replay and comparison before a research decision.](docs/portfolio/research-loop.svg)

## Quick start

Requires Node.js 20+. The core uses no installed npm dependencies.

```sh
git clone https://github.com/eclin-hub/0xHarpoon.git
cd 0xHarpoon
npm test
node server.mjs
```

Open `http://localhost:8787`. The local server can fetch upstream market data; the unit suite does not require brokerage credentials. Use the hosted demo if you just want to inspect the interface.

## Correction, 23 December 2026

Until 23 December 2026 the bot, trading fictional money, misread some Polymarket contracts. "hit (LOW)" was taken for a rise, on NVIDIA and also on other assets such as gold, silver or oil. An NVIDIA revenue figure was taken for a share price. Without an official date, expired contracts could be pushed back by a year, and a contract such as "December 21-27" was read as ending on its first day. Signals and buy or sell proposals displayed before that date were therefore wrong. Past records and trades are kept as they were. No trade found in the archived leagues was directly on the "hit (LOW)" or revenue contracts, but at least two fictional NVIDIA trades, on 15 and 22 December, were opened from a signal read backwards. The full effect on the leagues, and the effect on the main book retired on 11 December, have not been measured.

## How the research works

- **Research intake:** the D1 inbox catalogues papers and technical sources. SSRN metadata comes via Crossref and is deduplicated by DOI. A title, abstract, or AI proposal is not an implemented strategy or evidence of an edge.
- **Strategy evaluation:** the league separates candidate screening from paper observation. Cost, exposure, and coverage affect which comparisons are interpretable. Paper results are simulated, not brokerage fills.
- **Prospective 6 × 6 experiment:** the isolated challenger match starts six incumbent and six D1-qualified rules with $10,000 virtual capital each, at a common start. It uses shared price observations and reports missing coverage. It cannot place orders, promote a challenger, or write to the official D2/D3 books.
- **Prop Firms Lab:** a separate synthetic experiment, not part of D1/D2. A simulated challenge pass, first payout and combined P&L are different outcomes. Provider profiles apply only documented, product-specific constraints; the generic permissive EUR profile is fictional.

## Reproduce an audit

Start with a [documented rejection case](docs/portfolio/liquidity-audit-case.md): a high paper profit factor and a separate failed liquidity replay, with their cohorts shown separately.

The D2 synthetic battery takes a local league snapshot. Freeze the public input by commit rather than using a moving branch:

```sh
curl -L --fail -o leagues.json https://raw.githubusercontent.com/eclin-hub/0xHarpoon/ebe2ae9999302cd775162b5d87fac1bae3918e4d/paper/leagues.json
node scripts/audit_d2_match.mjs leagues.json
```

This replays two synthetic seed blocks. It is not the prospective match or a historical estimate of live performance. If the roster has not qualified, the script reports that rather than inventing opponents.

The repository also includes the [research blueprint](docs/ALPHA_RESEARCH_BLUEPRINT.md), plus the [deployment workflow](.github/workflows/update.yml). The former standalone LLM-driven portfolio is legacy research; its [specification](SPEC.md) and [progress notes](PROGRESS.md) are historical, not instructions for the current Pages leagues.

## Limits

Upstream data can arrive late or be missing. Historical replays, paper marks, quoted prices and realized execution are not interchangeable. Strategy selection can overfit, and fees, liquidity and correlated exposures can change the conclusion. No result here demonstrates future returns or authorizes a live order.
