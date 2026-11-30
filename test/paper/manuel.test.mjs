// Bandeau Flash Macro / Alpha (filtre déterministe), portefeuille manuel (PnL, levier, équité, liquidation, stops,
// comparaison en phase de baisse) et repêchage effectif de la stratégie D2 de production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyFlash, buildFlash, nearDup, FLASH_QUERIES } from "../../lib/paper/flash.mjs";
import { emptyLeagues, rescueRelegated, stepLeagues, updateLedger } from "../../lib/paper/league_engine.mjs";

await import("../../public/portfolio_core.js");
const MB = globalThis.ManualBook;
const NOW = Date.UTC(2026, 10, 30, 12), H = 3600e3, iso = (t) => new Date(t).toISOString();

/* ---------------- bandeau Flash ---------------- */

test("Flash : événements structurants gardés (taux, énergie, liquidations, régulation, géopolitique, quant), clickbait et promotions rejetés, sans LLM", () => {
  const keep = { "Fed holds rates steady as inflation cools": "taux", "OPEC+ agrees to cut oil output by 1 million barrels": "énergie", "Crypto liquidations top $1.2 billion as BTC slides": "liquidations",
    "SEC approves spot Solana ETF after review": "régulation", "New sanctions on Russian oil exports announced": "géopolitique", "New backtest: funding rate mean reversion on perps": "quant" };
  for (const [t, cat] of Object.entries(keep)) assert.deepEqual(classifyFlash(t), { keep: true, cat }, t);
  for (const t of ["Top 10 stocks to buy before the year ends", "Why Nvidia is trending today on Wall Street", "Bitcoin price prediction: could soar 10x next year", "Join our VIP signals group, airdrop live now",
    "Micro Crude Oil JAN7 Price Trend Today | Quotes & News", "NVIDIA investor lawsuit settlement: proposal explained", "Taylor Swift announces a new world tour today"])
    assert.equal(classifyFlash(t).keep, false, t);
  assert.ok(nearDup("OPEC+ fails to agree on 2027 output targets amid quotas", "OPEC+ fails to agree on 2027 output targets as Iraq objects"));
  const items = [
    { id: "a", text: "Fed holds rates steady as inflation cools", src: "news", createdAt: iso(NOW - H), url: "u1" },
    { id: "b", text: "Fed holds rates steady as inflation cools", src: "news", createdAt: iso(NOW - H) },                        // doublon exact
    { id: "c", text: "Top 10 stocks to buy before the year ends", src: "news", createdAt: iso(NOW - H) },
    { id: "d", text: "OPEC+ fails to agree on 2027 output targets amid quotas. More text", src: "news", createdAt: iso(NOW - 2 * H) },
    { id: "e", text: "OPEC+ fails to agree on 2027 output targets as Iraq objects", src: "news", createdAt: iso(NOW - 3 * H) },   // quasi-doublon
    { id: "f", text: "Old: Fed cuts rates by 50bp in emergency move", src: "news", createdAt: iso(NOW - 60 * H) },                // > 48 h
    { id: "g", text: "Show HN: kalman filter pairs trading backtest on perps", src: "hn", createdAt: iso(NOW - 4 * H) },
  ];
  const f = buildFlash(null, items, { now: NOW });
  assert.deepEqual(f.items.map((x) => x.id), ["a", "d", "g"]);
  assert.deepEqual({ kept: f.stats.kept, clickbait: f.stats.clickbait, dup: f.stats.dup }, { kept: 3, clickbait: 1, dup: 2 });   // f (> 48 h) ignoré avant le test de doublon
  assert.equal(nearDup("Fed holds rates steady as inflation cools", "Old: Fed cuts rates by 50bp in emergency move"), false);   // un seul mot commun
  assert.equal(f.items[0].cat, "taux"); assert.equal(f.items[2].cat, "quant"); assert.equal(f.items[0].url, "u1");
  // fusion avec le bandeau précédent : rien n'est doublé, les éléments de plus de 48 h tombent
  const again = buildFlash(f, items, { now: NOW + 40 * H });
  assert.equal(again.items.length, 3); assert.equal(buildFlash(f, [], { now: NOW + 50 * H }).items.length, 0);
  assert.equal(FLASH_QUERIES.length, 5); assert.ok(FLASH_QUERIES.every((q) => /when:1d$/.test(q.q)));
});

/* ---------------- portefeuille manuel ---------------- */

test("portefeuille manuel : marge × levier, frais, PnL et équité ; renfort au prix moyen ; clôture partielle puis totale", () => {
  const b = MB.newBook(10_000, NOW);
  const o = MB.open(b, { key: "BTC", venue: "hl", name: "BTC", side: "long", lev: 5, amount: 1000, unit: "usd", notes: "swing hebdo" }, 100_000, NOW);
  assert.equal(o.ok, true); const p = o.position;
  assert.equal(p.qty, 0.05); assert.equal(p.margin, 1000); assert.equal(Math.round(p.fee * 100) / 100, 1.75);   // 5 000 $ × 0,035 %
  assert.equal(Math.round(b.cash * 100) / 100, 8998.25); assert.equal(MB.liqPrice(p), 82_000);                 // −18 % à 5× = 90 % de la marge
  assert.equal(Math.round(MB.equityOf(b, { BTC: 110_000 }) * 100) / 100, 10_498.25);                           // +10 % × 5 = +500 $
  // renfort : 500 $ de marge à 120 000 → entrée moyenne pondérée
  MB.add(b, p.id, 500, 120_000, NOW + H);
  assert.ok(Math.abs(p.entry - (100_000 * 0.05 + 120_000 * (2500 / 120_000)) / (0.05 + 2500 / 120_000)) < 1e-6); assert.equal(p.margin, 1500);
  // réduction de moitié à 120 000 : PnL réalisé sur la moitié, marge rendue
  const r = MB.reduce(b, p.id, 0.5, 120_000, NOW + 2 * H);
  assert.equal(r.ok, true); assert.equal(b.closed[0].partial, true); assert.ok(b.closed[0].pnl > 0); assert.equal(b.closed[0].durationH, 2);
  MB.reduce(b, p.id, 1, 120_000, NOW + 3 * H);
  assert.equal(b.positions.length, 0); assert.equal(b.closed.length, 2);
  const s = MB.stats(b, {});
  assert.ok(Math.abs(s.equity - b.cash) < 0.01); assert.ok(s.totalReturn > 0); assert.equal(s.trades, 2); assert.equal(s.winRate, 1);
  assert.ok(Math.abs(s.realized - (b.cash - 10_000)) < 0.02);
  // garde-fous : levier, liquidités, stop du mauvais côté, montant en % d'équité
  assert.match(MB.open(b, { key: "ETH", venue: "hl", side: "long", lev: 25, amount: 100, unit: "usd" }, 3000, NOW).error, /levier/);
  assert.match(MB.open(b, { key: "ETH", venue: "hl", side: "long", lev: 2, amount: 1e6, unit: "usd" }, 3000, NOW).error, /liquidités/);
  assert.match(MB.open(b, { key: "ETH", venue: "hl", side: "short", lev: 2, amount: 100, unit: "usd", stop: 2900 }, 3000, NOW).error, /stop/);
  const pc = MB.open(b, { key: "ETH", venue: "hl", side: "short", lev: 2, amount: 10, unit: "pct" }, 3000, NOW);
  assert.ok(Math.abs(pc.position.margin - s.equity * 0.1) < 0.01);
});

test("portefeuille manuel : liquidation plafonnée à la marge, stop-loss, take-profit, short ; Polymarket sans levier ; DD max subi", () => {
  const b = MB.newBook(10_000, NOW);
  const lg = MB.open(b, { key: "SOL", venue: "hl", side: "long", lev: 10, amount: 1000, unit: "usd" }, 200, NOW).position;     // liquidation à 182
  const st = MB.open(b, { key: "ETH", venue: "hl", side: "short", lev: 3, amount: 1000, unit: "usd", stop: 3300, tp: 2700 }, 3000, NOW).position;
  const pm = MB.open(b, { key: "PM:0xab|Yes", venue: "pm", name: "Fed cut?", side: "long", lev: 10, amount: 500, unit: "usd" }, 0.4, NOW).position;
  assert.equal(pm.lev, 1); assert.equal(MB.liqPrice(pm), null); assert.equal(pm.fee, 0); assert.equal(pm.qty, 1250);
  MB.markAll(b, { SOL: 190, ETH: 3100, "PM:0xab|Yes": 0.45 }, NOW + H);
  assert.ok(Math.abs(lg.worst - -0.5) < 1e-9);                                     // −5 % × 10 : −50 % de la marge
  const r = MB.markAll(b, { SOL: 150, ETH: 2650, "PM:0xab|Yes": 0.5 }, NOW + 2 * H);
  assert.deepEqual(r.closed.map((x) => x.reason).sort(), ["liquidation", "take-profit"]);
  const liq = b.closed.find((x) => x.reason === "liquidation"), tp = b.closed.find((x) => x.reason === "take-profit");
  assert.ok(liq.pnl >= -1000 - 10 && liq.pnl < -890); assert.equal(liq.exit, 182);   // fermée au prix de liquidation, perte ≤ marge
  assert.equal(tp.exit, 2700); assert.ok(tp.pnl > 0); assert.ok(tp.maxDD < 0);       // short gagnant, après un passage à −10 %
  assert.equal(b.positions.length, 1); assert.ok(Math.abs(MB.upnl(b.positions[0], 0.5) - 125) < 1e-9);   // 1 250 parts × +0,10
  // stop-loss d'un long
  const b2 = MB.newBook(10_000, NOW), p2 = MB.open(b2, { key: "BTC", venue: "hl", side: "long", lev: 2, amount: 1000, unit: "usd", stop: 95_000 }, 100_000, NOW).position;
  MB.markAll(b2, { BTC: 94_000 }, NOW + H);
  assert.equal(b2.closed[0].reason, "stop-loss"); assert.equal(b2.closed[0].exit, 95_000); assert.ok(Math.abs(b2.closed[0].pnlPct - (-0.1 - 2 * 0.00035 * 1.95)) < 0.002);
  assert.equal(MB.setStops(b, b.positions[0].id, { stop: 0.6 }).ok, false);           // stop au-dessus du prix d'un long
  assert.equal(MB.validate(JSON.parse(JSON.stringify(b))), true); assert.equal(MB.validate({ cash: 1 }), false);
  assert.equal(MB.newest({ updatedAt: iso(NOW) }, { updatedAt: iso(NOW + 1) }).updatedAt, iso(NOW + 1));
  assert.equal(p2.lev, 2);
});

test("benchmark : drawdown max et rendement pendant les phases de baisse de BTC (qui résiste le mieux aux crashs ?)", () => {
  const t = (k) => NOW + k * H;
  const btc = [[t(0), 100], [t(1), 104], [t(2), 98], [t(3), 96], [t(4), 103], [t(5), 106], [t(6), 99], [t(7), 105]];
  const ph = MB.downPhases(btc, 0.03);
  assert.deepEqual(ph.map((x) => [x.from, x.to, Math.round(x.drop * 1000) / 1000]), [[t(1), t(3), 0.077], [t(5), t(6), 0.066]]);
  const series = [{ name: "Manuel", pts: [[t(0), 10_000], [t(1), 10_100], [t(3), 10_150], [t(5), 10_300], [t(6), 10_350], [t(7), 10_400]] },
    { name: "Paper", pts: [[t(0), 10_000], [t(1), 10_200], [t(3), 9_700], [t(5), 10_000], [t(6), 9_500], [t(7), 9_900]] }];
  const ct = MB.crashTable(series, btc), by = Object.fromEntries(ct.rows.map((r) => [r.name, r]));
  assert.equal(by.Manuel.phases, 2); assert.ok(by.Manuel.avgPhase > 0); assert.equal(by.Manuel.maxDD, 0);
  assert.ok(by.Paper.avgPhase < 0); assert.ok(Math.abs(by.Paper.worstPhase - (9500 / 10_000 - 1)) < 1e-9); assert.ok(by.Paper.maxDD > 0.06);
  const rr = MB.returnsOf([[1, 200], [2, 210]]); assert.equal(rr[0][1], 0); assert.ok(Math.abs(rr[1][1] - 0.05) < 1e-12);
});

/* ---------------- repêchage effectif (état de production du 30/11/2026, 00:01 UTC) ---------------- */

test("repêchage effectif : bp-arxiv:2611.34209v1 (22 trades, DD 2,3 %, PSR 0,339) revient en D2 et dans le carnet, tracée avec au moins 2 points", () => {
  const BP = { name: "GraphFactorStatArb", thesis: "Arbitrage statistique sur facteurs de graphe.", universe: ["BTC", "ETH"], side: "both", horizon_hours: 24,
    blocks: [{ type: "linear_ml_score", weight: 1, params: { features: ["momentum", "zscore"], coefs: [1, -1], intercept: 0 } }], entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } };
  const prod = { id: "bp-arxiv:2611.34209v1", name: "GraphFactorStatArb", gen: "Gen-1", src: "arxiv", family: "stat_arb_leadlag", blueprint: BP, createdAt: iso(NOW - 3 * 24 * H), division: "OUT",
    outAt: iso(NOW - 26 * H), outReason: "D2 : PSR 0.339 < 0.35 après 22 trades", d1: { trades: 40, profitFactor: 1.3, at: iso(NOW - 3 * 24 * H) },
    d2: { since: iso(NOW - 2 * 24 * H), metrics: { trades: 22, profitFactor: 0.785, psr: 0.339, maxDrawdown: 0.023, totalReturn: -0.009 }, curve: [[NOW - 30 * H, 10_000], [NOW - 26 * H, 9910]] } };
  const ledger = updateLedger(null, { ...emptyLeagues(), entries: [prod] }, NOW - 25 * H);
  assert.equal(ledger.strategies[0].status, "D2_OUT");
  const st = stepLeagues(rescueRelegated({ ...emptyLeagues(), entries: [prod] }, ledger, { now: NOW }), { series: {} }, { now: NOW });
  const e = st.entries[0];
  assert.equal(e.division, "D2"); assert.equal(e.rescue.previous.trades, 22); assert.equal(e.d2.since, iso(NOW)); assert.equal(st.rescueV, 1);
  const L = updateLedger(ledger, st, NOW);
  assert.equal(L.strategies[0].status, "D2_ACTIVE"); assert.equal(L.strategies[0].dates.rescuedD2At, iso(NOW)); assert.equal(L.counts.D2_ACTIVE, 1);
  // tableau D2 : elle y figure ; courbe : un carnet neuf a besoin d'au moins 2 points (segment plat à 0 %)
  assert.ok(st.entries.filter((x) => x.division === "D2").some((x) => x.id === prod.id));
  assert.ok(e.d2.book.curve.length <= 1);
});
