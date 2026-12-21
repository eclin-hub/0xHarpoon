# SSRN replication docket

The research inbox discovers papers; this docket records which methods were actually extracted and what the tests can establish. An SSRN listing is not evidence of an edge. A prototype may clarify a paper's claim without reproducing the paper's data, universe, execution, or estimators.

Nothing here creates a strategy in a league, submits orders, changes paper state, or triggers automation. Report all reserved tests, including negative results. Keep published paper findings separate from local measurements.

[Primary-source reading shortlist on execution and model risk](OPEN_TEXT_SHORTLIST.md).

## 1. Tactical asset allocation — Meb Faber

[SSRN 962461](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=962461) · [DOI](https://doi.org/10.2139/ssrn.962461)

**Extracted rule.** At month end, compare each asset's price with its own ten-month moving average. Hold qualifying sleeves; otherwise hold cash. This is a time-series filter, not a ranking between assets.

**Fixed comparison.** On a declared sleeve universe, reserve a chronological evaluation period before inspecting output. Use only month-end marks available at decision time; make the new holding effective after the decision. Report traded turnover and after-cost CAGR, Sharpe, and maximum drawdown alongside the same passive sleeve portfolio and cash.

**Local result: fee-sensitive, no alpha claim.** Modern ETF proxy, January–November 2026, 229 common sessions. This is not the paper's historical index study. The volatility-matched comparator is a static allocation in the same ETF/cash universe fitted on development data, not a match fitted to evaluation returns.

| One-way cost | Faber net | Equal monthly net | DEV-fitted static net | Faber / equal / static max drawdown | Faber orders |
| --- | ---: | ---: | ---: | --- | ---: |
| 45 bp | +4.466% | +4.380% | +3.141% | 6.497% / 10.264% / 7.260% | 21 |
| 90 bp | +3.538% | +3.812% | +2.843% | 6.687% / 10.282% / 7.304% | 21 |

Zero-return cash was 0%. Evaluation volatility was 10.05% for the rule versus 7.97% for the DEV-fitted static comparator; an ex-ante volatility match need not hold out of sample. The 45 bp lead over equal monthly was 0.086 percentage points and reversed at 90 bp. Earlier observations were less favorable. Cumulative returns shown here are not annualized; no stable excess return or promotion is established.

[Offline adapter and test instructions](../../scripts/research/faber/README.md) · [Aggregate receipt and input digests](../../scripts/research/faber/aggregate_receipt.json).

## 2. Volatility management — Alan Moreira and Tyler Muir

[Accepted version, SSRN 2659431](https://ssrn.com/abstract=2659431) · [Working-paper mirror, SSRN 2773438](https://ssrn.com/abstract=2773438) · [NBER 22208](https://www.nber.org/papers/w22208)

**Extracted rule.** Set next month's factor exposure inversely to realized variance from the previous month; take less exposure when that variance rises. Any normalization, cap, and execution schedule must be fixed from training data and documented.

**Local test, not a full replication.** US market-factor proxy from the French daily factor file, not a tradable ETF series; capped prior-variance sizing; one full session delay; 30 bp one-way cost. The reserved window is January 2018 through December 2025 (96 months). Drawdown is measured at month ends, not intramonth.

| Evaluation arm | CAGR | Sharpe | Max month-end drawdown |
| --- | ---: | ---: | ---: |
| Volatility-timed proxy | 6.81% | 0.487 | 9.23% |
| Static 72.16% train-exposure allocation | 11.15% | 0.698 | 18.28% |
| Static 57.84% matched to evaluation target (descriptive) | 9.58% | 0.698 | 14.73% |
| Fully invested broad-equity benchmark | 14.06% | 0.697 | 24.92% |
| Cash comparator | 2.78% | Not reported | Not reported |

The timed target averaged 57.84% in evaluation, below the static train-exposure target. The lower drawdown is not an isolated timing effect. The timed proxy lagged the fixed train-exposure comparator on CAGR and Sharpe. No timing edge is established; the evaluation-exposure match is descriptive, not an investable ex-ante control. The annualized arithmetic paired difference versus this matched static arm was −2.68 percentage points; a descriptive 5,000-draw circular block bootstrap with six-month blocks gave [−6.50, +1.01] points. The interval includes zero and is not confirmatory.

## 3. Market intraday momentum — Lei Gao, Yufeng Han, Sophia Zhengzi Li, and Guofu Zhou

[SSRN 2440866](https://ssrn.com/abstract=2440866) · [Published article](https://doi.org/10.1016/j.jfineco.2018.05.009)

**Extracted signal.** The opening half-hour return is measured from the preceding session's close to the end of today's first half hour. Test whether it predicts the final half-hour return. Measuring open-to-10:00 instead omits the overnight component and changes the hypothesis.

**Fixed comparison.** Start with SPY and regular U.S. sessions, using timezone-aware exchange calendars; exclude early closes by a declared rule. Freeze the signal interpretation before opening a chronological evaluation sample. Separate predictability from an executable last-half-hour strategy, with actual decision/entry timestamps, bid–ask and fill assumptions, cash and an unconditional last-half-hour comparator. Document which overnight, holiday and execution conventions differ from the paper.

**Result. BLOCKED — data.** The published article is accessible through the university library. A suitable licensed historical SPY intraday price or tick dataset has not been obtained. Daily SPY OHLC cannot identify the opening and closing half-hour returns or the execution quotes. BTC is neither a symbol nor calendar substitute; synthetic examples demonstrate the checks only. No result or promotion.

## 4. Crypto carry — Maik Schmeling, Andreas Schrimpf, and Karamfil Todorov

[BIS Working Papers 1087](https://www.bis.org/publ/work1087.htm) · [SSRN 4268371](https://ssrn.com/abstract=4268371)

**Research contrast.** A matched spot/dated-futures basis has a contractual expiry anchor; perpetual swaps settle funding repeatedly and lack that fixed expiry convergence. An analysis using perpetual funding alone is not a dated-futures cash-and-carry replication.

**Fixed comparison.** Before evaluation, pin venue and instrument mappings, funding or settlement timestamps, contract expiries/rolls, matched spot prices, fees and slippage for both legs, financing assumptions, and missing-data behavior. Compare like-for-like variants on the same held-out timestamps. Report leg and combined marked-to-market P&L separately; do not infer executable capacity or returns.

**Measured adaptation: perpetual funding, not dated-futures carry.** Binance public BTCUSDT spot and linear perpetual; equal BTC units, hypothetical USDT reserve of about three times the opening spot quote (about 126,851 USDT for the 2024–25 run). The gate uses the last funding settlement strictly before the UTC trade-day opening, not a future rate. Net results include both legs' marks, settled funding and explicit cost on each leg-side fill.

| UTC window | Metric | Always held | Prior positive funding gate | Cash reference |
| --- | --- | ---: | ---: | --- |
| 2024-01-01 to 2026-01-01 (731 days) | CAGR, 10 bp/fill | +5.12% | +0.65% | 0% idle USDT |
| 2024-01-01 to 2026-01-01 | CAGR, 5 bp/fill | +5.17% | +2.58% | 0% idle USDT |
| 2024-01-01 to 2026-01-01 | CAGR, 20 bp/fill | +5.02% | −3.12% | 0% idle USDT |
| 2026-01-01 to 2026-11-30 00:00 (333 days) | Cumulative net, 10 bp/fill | +0.83% | −2.23% | +3.95% USD 3-month Treasury proxy |

At 10 bp/fill in 2024–25, the always-held variant had 4 fills (funding +13,525.71 USDT, price/basis P&L +70.33, fill costs −259.85); the gate had 156 (funding +11,542.37, price/basis P&L +55.03, costs −9,942.26). Annual resets were +6.26% vs +3.69% in 2024 and +1.78% vs −1.64% in 2025. In 2026 the always-held variant had 4 fills, the gate 112. The 2026 window ends at the recorded funding boundary and its returns are not annualized.

The gate did not improve net results on these windows. The separate USD Treasury proxy uses lagged published yields; it is not an achievable USDT cash rate. Neither sleeve earns modeled collateral yield. Historical daily marking and hourly mark samples cannot establish absence of liquidation, fill feasibility, or capacity. No order book, observed spread replay, venue/margin stress, depeg or USDT/USD conversion risk is modeled.

[Source-only BTC replay and verification instructions](../../scripts/research/btc-carry/README.md).

## 5. Fundamentals of perpetual futures — Songrun He, Asaf Manela, Omri Ross, and Victor von Wachter

[SSRN 4301150](https://ssrn.com/abstract=4301150)

**Extracted distinction.** The paper derives perpetual pricing relationships and bounds with trading costs. The perpetual contract has no fixed expiry, so a price gap does not guarantee convergence. This is a market-microstructure paper, not a financial-statement fundamentals signal. A screen based only on quoted funding is a narrower proxy than a test of the paper's price bounds. Fixed contract-specific funding streams, matched spot and perpetual marks, both legs' execution costs, and a declared unwind rule are required. **Result. PENDING.** No paper-bound replication or performance result is asserted here.

## Reproduce the research locally

- [Moreira–Muir factor proxy](../../scripts/research/moreira-muir/README.md): local data ZIP supplied separately by the operator.
- [BTC carry proxy](../../scripts/research/btc-carry/README.md): reads local public archives by default; acquisition requires an explicit flag.
- [Bibliographic matching CLI](../../scripts/ssrn-discovery-sources.mjs): a separate Crossref metadata utility, not a scraper, full-text extractor, or strategy generator. Run `node --test test/ssrn-discovery-sources.test.mjs` to validate it offline. Source data archives and retrieved payloads are not committed.

## Check whether the available data fit a declared method

Run without network, inputs, orders, or league changes:

~~~sh
node --test test/research-method-fit.test.mjs
node scripts/research/method-fit.mjs docs/research/fixtures/method-fit-exact.json
node scripts/research/method-fit.mjs docs/research/fixtures/method-fit-cost-adaptation.json
node scripts/research/method-fit.mjs docs/research/fixtures/method-fit-daily-blocked.json
node scripts/research/method-fit.mjs docs/research/fixtures/method-fit-btc-blocked.json
~~~

All four examples are synthetic **declarations**, not datasets. The checker compares instrument maps, calendar and bar frequency, observation/availability/decision/fill clocks, fields and units, execution assumptions, and account settings. Machine output `exact` means the complete declared capabilities match the declared method. It does not verify the paper, dataset, implementation, or return. `explicit_adaptation` means each changed parameter is explicitly allowed and justified, and the altered requirements match the declared data. It is not a replication claim. `blocked` means the declaration or available capability is missing/incompatible; no proxy is selected automatically.

Exit codes: 0 exact or explicit adaptation; 1 blocked; 2 unreadable or invalid JSON input. A user with library article access may still lack the licensed intraday data. Leave missing parameters visible and unresolved rather than fitting a new strategy to whatever data happen to be available.
## Bibliographic catalogue

The [192-reference shortlist](catalogue/LIRE-MOI.md) is available as [CSV](catalogue/bibliographie.csv) or [JSON](catalogue/bibliographie.json), with a [manifest](catalogue/manifest.json) and pinned Crossref metadata. These references are not articles read. Search relevance is not verified by a title tag; full-text access is not checked. The catalogue queries three journals and is separate from the SSRN paper replication docket.

From the repository root, regenerate the result from pinned metadata without network:

~~~sh
node scripts/crossref-catalogue.mjs --out docs/research/catalogue
node --test test/crossref-catalogue.test.mjs
~~~

A fresh capture needs an explicit online flag and a **new** temporary destination. For example, in PowerShell:

~~~powershell
$dest = Join-Path $env:TEMP ("harpoon-catalogue-" + [guid]::NewGuid().ToString("N"))
node scripts/crossref-catalogue.mjs --online --out "$dest" --until 2026-12-21
~~~

This issues at most 15 Crossref metadata queries, not article downloads. Match the manifest when replaying the committed snapshot. Partial dates are tested only at the precision Crossref supplies. Online captures may change as sources update.

## Receipt checklist

For each measured row record: paper/version and section; source and dataset digest; instrument mapping; training/evaluation UTC boundaries; frozen rule and parameters; signal availability and fill clocks; cost and benchmark conventions; sample sizes and missing coverage; gross/net metrics; and exact command plus code revision. A different data panel, lag, or cost model is a separate sensitivity run, not a replacement for the first result.
