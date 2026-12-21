# Case study: a strong paper result did not survive a liquidity audit

[Evidence: frozen public league snapshot, 21 December 2026](https://raw.githubusercontent.com/eclin-hub/0xHarpoon/ebe2ae9999302cd775162b5d87fac1bae3918e4d/paper/leagues.json). Locate entry `bp-gh:Deegan4/alphapolybot`.

## Hypothesis

A short-horizon move in Polymarket BTC/ETH odds might unwind. A mean-reversion rule was adapted from a repository lead. This is not a reproduction of an academic paper.

## Two different samples

| Evidence | Trades | Observed result |
| --- | ---: | --- |
| Archived paper observation | 26 | Profit factor 2.093 |
| Separate historical liquidity audit | 30 | Net profit factor 0.473; average spread paid about 2.5 probability points |

The samples are different: subtracting the two profit factors would not measure the effect of costs on a fixed cohort. The audit used reconstructed execution costs, not brokerage fills. The results are historical records, not an independently rerun replay.

## Decision and next test

The registry marks the candidate **OUT**. To test its cost sensitivity independently, freeze the same trade IDs and marks, report gross and after-cost metrics on the same eligible cohort, and count trades excluded for missing cost or quote data. If critical inputs are missing, report insufficient evidence rather than treating missing costs as zero. Never use this case to infer an out-of-sample or live return.
