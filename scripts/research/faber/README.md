# Faber monthly ETF benchmark · portable offline adapter

This is **research code only**, not a 0xHarpoon strategy engine or broker integration. No network, authentication, deployment or trading code is included. This bundle contains no vendor observations, private price cache or credentials.

## Reproduce

Python 3.10+ standard library:

```powershell
python test_faber_benchmark.py
python faber_benchmark.py --archive ./authorized-2009-2025.json --evaluation ./authorized-2026-Jan-Nov.json
```

Inputs are separate JSON objects mapping each of SPY, EFA, IEF, GLD, DBC to increasing daily records. Every record must contain **date** (ISO regular-session date), **openTime** and **time** (UTC epoch milliseconds of bucket open and observed/available daily mark), **open**, **close** (positive USD prices), and **dividend** (cash distribution per share in matching units, zero if none). Include 2009–2010 warmup, all sessions through 2025, and a separate 2026 file ending 30 Nov 2026; no 2026 training rows. Use a venue calendar before ingestion: the adapter checks exact shared dates and weekdays, not exchange holiday completeness. Extra JSON fields are ignored. Do not execute with Python optimizations disabling assertions.

## Source and execution

* [Meb Faber, SSRN 962461](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=962461); [author-hosted paper](https://mebfaber.com/wp-content/uploads/2016/05/SSRN-id962461.pdf), methodology pp. 21–22. This adaptation uses ETF proxies, 10 completed month-end total-return marks including the latest, previous state on exact equality, next recorded open, 45/90 bp on filled notional, $10 minimum filled ticket, $1,000 initial NAV, and zero-yield cash. The paper instead used signal-close fills, Treasury-bill cash returns and excluded transaction costs. No leverage/shorting.
* The included **aggregate receipt** independently records the original research output and hashes. The original source was Yahoo Finance public ETF historical chart observations (canonical symbol example: [SPY historical data](https://finance.yahoo.com/quote/SPY/history/)), regular USD session opens and closes, plus event distributions. Yahoo chart prices can be split-normalized; these are vendor historical marks, not independently proven trade execution prices. Input availability was recorded conservatively as end of UTC session date, not the exchange's exact close/publication clock. Dividend-adjusted signal is built causally; ex-date receivables are counted in NAV but not spent. Do not use globally dividend-adjusted opens and then credit dividends again. Confirm corporate actions/pay dates and use an authorized provider or exported data for your own execution model.
* Exact data is not shipped. The offline tool will consume your own authorized equivalent file; no request code, login workaround, or anti-bot circumvention is included. Vendor revisions and input serialization can change hashes. Old windows have already been examined; Jan–Nov 2026 is a locked chronological evaluation for this rule, not a globally pristine regime.
* Comparator: same ETFs equal monthly, plus equal ETF static mix and cash with allocation calibrated on 2011–2018 realized volatility only, kept fixed later. This does not guarantee equal volatility after transfer. Net is mark-to-market, no forced final sale, no taxes or FX, no interest. Benchmark returns are evidence for research only.

Suggested 0xHarpoon integration: call this runner only from an explicit research-only offline task using supplied JSON. Ingest the output aggregate for display; do not wire it to live market order code or preserve raw data in public assets.
