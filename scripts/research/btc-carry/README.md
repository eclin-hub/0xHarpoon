# BTC basis and funding replay

Research-only implementation; no orders or credentials. Start with `python -m unittest -v`.
The engine reads local ZIPs by default. Populate a local archive explicitly via:

~~~sh
python replay.py --archive archives --fetch-public-archives > replay.json
python replay.py --archive archives > replay-offline.json
~~~

Sources: Binance Data Vision monthly BTCUSDT spot and linear perp daily trade-price bars, perp hourly mark-price bars, and settled funding records; US Treasury daily 3-month par yields. The Treasury proxy accrues the prior published rate on ACT/365, including calendar weekends; it is not a recorded cash account. No raw archives should be committed. Output includes archive SHA-256 digests and funding/mark gap counts.

The cash gate only looks at the last settled rate strictly before the UTC trade-day open. New exposure enters after the boundary settlement; closed exposure receives the settlement before exit. Equal BTC units, 100% initial short collateral plus reserve, and costs on both entry and both exit legs. Net account equity includes observed spot and perp price changes and funding, never just funding received. Spot/perp open and hourly mark-open prices are proxies; closes, spreads, fills and liquidation cannot be established. The rough short collateral lower bound is not exchange maintenance margin or protection. Reported drawdown uses only daily sampled net equity. The June 29, 2026 and February 24, 2023 hourly gaps in monthly mark ZIPs are resolved from official daily ZIPs. The 2026 replay ends at Nov 30 00:00 UTC; it does not pretend to cover the last Nov 30 session without a December boundary funding archive. The matched USD risk-free reference applies only to the separate idle-cash benchmark; USDT and collateral earn no modeled yield.
