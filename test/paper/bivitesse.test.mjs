// Production 48 h : équipe Polymarket muette en D2, relégation trop rapide, entrée d'idées, équipes Quant Vault,
// moteur bi-vitesse (tick rapide sans LLM).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fastTick, runFastTick, marksFor } from "../../lib/paper/fast_tick.mjs";
import { updatePmHistory, backfillPmHistory, asHistory, emptyPmHistory } from "../../lib/paper/pm_history.mjs";
import { normalizePriceHistory } from "../../lib/pm.mjs";
import { scoreAt, newBook, stepBook, blockSignal, SIM } from "../../lib/paper/blueprint_eval.mjs";
import { updateLiveMarket, stepLeagues, relegationReason, silentCheck, emptyLeagues, admitBlueprints, updateLedger, LEAGUE } from "../../lib/paper/league_engine.mjs";
import { quantVaultLibrary, QUANT_VAULT_TEAMS } from "../../lib/paper/quant_vault.mjs";
import { compileBuilders, prefilterBuilders, BUILDERS_CONFIG } from "../../lib/paper/x_scraper.mjs";
import { validateBlueprint, FAMILIES } from "../../lib/paper/blueprint.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 10, 29, 12), H = 3600e3, iso = (t) => new Date(t).toISOString();
const CID = "0x" + "ab".repeat(32), KEY = `${CID}|Yes`, PMK = `PM:${KEY}`;
// cote réaliste : longs paliers immobiles, puis petits pas de 1 point
const odds = (n) => Array.from({ length: n }, (_, k) => [NOW - (n - k) * H, Math.round((0.42 + (k % 24 < 12 ? 0 : 0.01 * Math.sin(k / 2))) * 1000) / 1000]);
const PM_BP = { name: "ProxiMarket", thesis: "Retour à la moyenne des cotes.", universe: [PMK], side: "both", horizon_hours: 24,
  blocks: [{ type: "bollinger_zscore", weight: 0.6, params: { period: 20, z: 2 } }, { type: "rsi", weight: 0.4, params: { period: 14, low: 30, high: 70 } }], entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } };
const series = (closes, kind = null) => ({ t: closes.map((_, k) => NOW - (closes.length - k) * H), c: [...closes], h: [...closes], l: [...closes], funding: closes.map(() => 0), xVel: closes.map(() => 1), xBias: closes.map(() => 0), pm: closes.map(() => 0), ...(kind ? { kind } : {}) });

/* ---------------- 1. Polymarket en D2 ---------------- */

test("pm_history : cote horaire gardée 14 jours, fusion de market_history, amorçage CLOB sous 48 points", async () => {
  const hist = { pm: { [KEY]: { cid: CID, outcome: "Yes", title: "Fed cut?", token: "123", coin: "BTC", view: 1, pts: odds(10) } } };
  let ph = updatePmHistory(null, hist, { now: NOW });
  assert.equal(ph.pm[KEY].pts.length, 10); assert.equal(ph.pm[KEY].token, "123");
  ph = updatePmHistory(ph, { pm: { [KEY]: { ...hist.pm[KEY], pts: [[NOW + 10 * 60e3, 0.43], [NOW + 20 * 60e3, 0.44]] } } }, { now: NOW + 20 * 60e3 });
  assert.equal(ph.pm[KEY].pts.length, 11); assert.equal(ph.pm[KEY].pts.at(-1)[1], 0.44);   // une cote par heure : la dernière lue
  const calls = [];
  const bf = await backfillPmHistory(ph, async (tok) => { calls.push(tok); return odds(160).map(([t, p]) => [t - 2 * H, p]); }, { keys: [PMK], now: NOW + 20 * 60e3 });
  assert.deepEqual(calls, ["123"]); assert.deepEqual(bf.filled, [KEY]); assert.ok(bf.ph.pm[KEY].pts.length >= 48, `${bf.ph.pm[KEY].pts.length} points`);
  assert.equal((await backfillPmHistory(bf.ph, async () => { throw new Error("pas d'appel"); }, { keys: [PMK], now: NOW })).filled.length, 0);   // déjà ≥ 48
  const old = updatePmHistory({ ...emptyPmHistory(), pm: { [KEY]: { ...hist.pm[KEY], pts: [[NOW - 15 * 24 * H, 0.3]] } } }, null, { now: NOW });
  assert.equal(old.pm[KEY], undefined);                                                   // > 14 jours : effacé
  assert.deepEqual(normalizePriceHistory({ history: [{ t: 1764417600, p: 0.42 }, { t: 1764421200, p: 0 }] }), [[1764417600000, 0.42], [1764421200000, 0]]);   // zéro gardé : frontière
});

test("série Polymarket des ligues : reconstruite depuis l'historique (kind pm), indicateurs en points de probabilité → ProxiMarket trade", () => {
  const ph = { pm: { [KEY]: { cid: CID, outcome: "Yes", pts: odds(120) } } };
  const short = { series: { [PMK]: series(odds(20).map(([, p]) => p)) } };              // série courte d'avant (20 barres)
  const L = updateLiveMarket(short, { history: asHistory(ph, null), now: NOW, assets: [PMK] });
  const s = L.series[PMK];
  assert.equal(s.kind, "pm"); assert.ok(s.c.length >= 119, `${s.c.length} barres`);
  // cote immobile : ATR plancher (0,5 pt) au lieu de 0, z-score et momentum calculables
  const flat = series(Array(60).fill(0.42), "pm");
  assert.ok(Math.abs(blockSignal({ type: "bollinger_zscore", params: { period: 20 } }, flat, 59)) < 1e-9);
  assert.notEqual(blockSignal({ type: "momentum", params: { lookback: 12 } }, flat, 59), null);
  // volatility_regime sur une issue à 0,05 : ATR absolu (1 pt) sous 5 pts → ouvert ; l'ancien ratio ATR/prix (20 %) le fermait
  const low = series(Array.from({ length: 40 }, (_, k) => 0.05 + (k % 2 ? 0.01 : 0)), "pm");
  assert.deepEqual(blockSignal({ type: "volatility_regime", params: { max_atr_pct: 0.05 } }, low, 39), { gate: 1 });
  assert.deepEqual(blockSignal({ type: "volatility_regime", params: { max_atr_pct: 0.05 } }, { ...low, kind: undefined }, 39), { gate: 0 });
  // polymarket_edge sur la cote elle-même (2 barres), plus sur pm[] (toujours 0 pour une série Polymarket)
  const jump = series([...Array(30).fill(0.4), 0.43, 0.47], "pm");
  assert.ok(blockSignal({ type: "polymarket_edge", params: { min_move: 0.05 } }, jump, 31) > 0);
  // carnet D2 sur la vraie série : des trades, au lieu de 0
  const b = newBook(10_000);
  for (let i = 1; i < s.c.length; i++) stepBook(b, PM_BP, L.series, () => i, s.t[i], SIM);
  assert.ok(b.trades.length > 0, "ProxiMarket ouvre et ferme des positions");
  assert.ok(b.trades.every((t) => t.entry > 0 && t.entry < 1));
});

test("stratégie muette en D2 depuis 24 h : diagnostic et seuil recalibré sur les scores observés, 2 fois au plus à 24 h d'écart", () => {
  const s = series(odds(120).map(([, p]) => p), "pm"), live = { series: { [PMK]: s } };
  const bp = { ...PM_BP, entry: { score_above: 0.95 } };
  const e = { id: "pm1", name: "ProxiMarket", gen: "Gen-1", src: "x", family: "mean_reversion", blueprint: bp, division: "D2", assets: [PMK],
    d2: { since: iso(NOW - 25 * H), book: newBook(10_000), metrics: { trades: 0 } } };
  const st = { ...emptyLeagues(), entries: [e] };
  const d = silentCheck(st, e, live, NOW);
  assert.match(d.cause, /recalibré \(entrée 0\.95 → /); assert.ok(e.blueprint.entry.score_above < 0.95 && e.blueprint.entry.score_above >= 0.05);
  assert.equal(e.recalib.length, 1); assert.equal(e.recalib[0].assets, 1); assert.match(st.log[0].msg, /0 trade en 24 h en D2, recalibrée/);
  assert.equal(silentCheck(st, e, live, NOW + 2 * H), null);                               // moins de 24 h après
  // historique trop court : diagnostic sans recalibrage
  const e2 = { ...e, id: "pm2", recalib: undefined, blueprint: bp, d2: { ...e.d2, book: newBook(10_000) } };
  const d2 = silentCheck(st, e2, { series: { [PMK]: series([0.4, 0.41, 0.4], "pm") } }, NOW);
  assert.match(d2.cause, /historique insuffisant/); assert.equal(e2.blueprint.entry.score_above, 0.95);
  // jeune (< 24 h) : rien
  assert.equal(silentCheck(st, { ...e2, d2: { ...e2.d2, since: iso(NOW - 5 * H) } }, live, NOW), null);
});

/* ---------------- 2. relégation D2 ---------------- */

test("relégation D2 : observation de 45 trades clos ou 7 jours ; avant, seul DD > 16 % élimine", () => {
  const E = (trades, pf, dd, days, extra = {}) => ({ d2: { since: iso(NOW - days * 24 * H), metrics: { trades, profitFactor: pf, maxDrawdown: dd } }, ...extra });
  assert.equal(relegationReason(E(22, 0.98, 0.02, 3), NOW), null);                         // -0,10 % après 22 trades : gardée
  assert.match(relegationReason(E(22, 0.98, 0.17, 3), NOW), /^DD 17\.0 % > 16 %/);         // risque grave : tout de suite
  assert.match(relegationReason(E(45, 0.9, 0.05, 3), NOW), /^PF 0\.9 < 1 après 45 trades/);
  assert.match(relegationReason(E(12, 0.8, 0.05, 7.1), NOW), /PF 0\.8 < 1 après 12 trades et 7\.1 jours/);
  assert.equal(relegationReason(E(60, 1.05, 0.08, 10), NOW), null);
  assert.equal(relegationReason(E(0, null, 0, 8), NOW), null);                               // muette, pas encore recalibrée 2 fois
  assert.match(relegationReason(E(0, null, 0, 8, { recalib: [{}, {}] }), NOW), /aucun trade en 8\.0 jours malgré 2 recalibrages/);
  assert.deepEqual(LEAGUE.d2.relegate, { graceTrades: 45, graceDays: 7, minPF: 1, maxDD: 0.16, maxDDpm: 0.2, falseStart: { minTrades: 20, maxPF: 0.8 } });   // 20 % : profil Polymarket
});

test("relégation D2 : faux départ (PF < 0,8 et gain net négatif après 20 trades) pendant l'observation", () => {
  const E = (trades, pf, net, days = 2) => ({ d2: { since: iso(NOW - days * 24 * H), metrics: { trades, profitFactor: pf, maxDrawdown: 0.02 } }, verdict: net == null ? undefined : { meanNetBp: net } });
  assert.match(relegationReason(E(20, 0.17, -8.9), NOW), /^faux départ : PF 0\.17 < 0\.8 et -8,9 pb nets par trade après 20 trades/);
  assert.match(relegationReason(E(37, 0.773, -3.1), NOW), /^faux départ/);
  assert.equal(relegationReason(E(19, 0.2, -10), NOW), null);      // trop peu de trades
  assert.equal(relegationReason(E(30, 0.85, -2), NOW), null);      // PF au-dessus du seuil
  assert.equal(relegationReason(E(30, 0.7, 1.5), NOW), null);      // gain net positif : gardée
  assert.equal(relegationReason(E(30, 0.7, null), NOW), null);     // pas encore de verdict
});

/* ---------------- 3. idées et équipes Quant Vault ---------------- */

test("Quant Vault : 18 équipes déterministes valides (5 Gen-3 dont Chimera et LevyPathLeadLag, 1 Gen-4 Dionysos), 8 modules, toutes les familles, admises une fois avec leur badge", () => {
  const lib = quantVaultLibrary(NOW);
  assert.equal(lib.length, 18); assert.ok(lib.every((x) => validateBlueprint(x.blueprint).ok));
  assert.deepEqual([...new Set(QUANT_VAULT_TEAMS.map((t) => t.module))], ["Kalman / DFM", "Facteurs cachés & covariance", "GJR-GARCH volatilité", "Bêta / contagion", "Cône de volatilité & frontière 3D", "Fama-MacBeth cross-section", "Hybrides Gen-3", "Signature de chemin (Lévy)"]);
  assert.deepEqual([...new Set(lib.map((x) => x.family))].sort(), [...FAMILIES].sort());
  assert.ok(lib.some((x) => x.blueprint.universe.includes("ALL_PM")));                       // des équipes Polymarket
  assert.deepEqual(lib.map((x) => x.id), quantVaultLibrary(NOW + H).map((x) => x.id));        // identifiants stables
  const bench = () => ({ trades: 20, profitFactor: 1.3, winRate: 0.5, maxDrawdown: 0.1, sharpe: 1, psr: 0.8, stressSurvivalRate: 0.8 });
  let st = admitBlueprints(emptyLeagues(), lib, { now: NOW, bench });
  assert.equal(st.entries.length, 18); assert.ok(st.entries.every((e) => e.src === "vault" && /^Quant Vault · /.test(e.badge)));
  assert.equal(admitBlueprints(st, lib, { now: NOW + 25 * H, bench }).entries.length, 18);    // jamais rejouées
  assert.equal(updateLedger(null, st, NOW).strategies[0].source.startsWith("Quant Vault · "), true);
});

test("bouts d'idées : filtre à 45 caractères ; deepseek-flash croise deux fragments en un Blueprint, badges et extraits réunis", async () => {
  assert.equal(BUILDERS_CONFIG.minChars, 45);
  const frags = [
    { id: "hn:1", src: "hn", author: "a", url: "u1", text: "Funding z-score above 2 on HYPE perps tends to mean revert within a day." },
    { id: "medium:2", src: "medium", author: "b", url: "u2", text: "Only trade when ATR volatility regime is calm, exit after 24h max." },
    { id: "x:3", src: "x", author: "c", url: "u3", text: "short funding arb" },
  ];
  const { kept, stats } = prefilterBuilders(frags);
  assert.equal(stats.short, 1); assert.deepEqual(kept.map((p) => p.badge), ["HackerNews · Quant", "Medium / TDS · Quant"]);
  const BP = { name: "Funding calme", thesis: "Retour du funding extrême en régime calme.", universe: ["HYPE"], side: "both", horizon_hours: 24,
    blocks: [{ type: "linear_ml_score", weight: 0.7, params: { features: ["funding"], coefs: [-2], intercept: 0 } }, { type: "volatility_regime", weight: 1, params: { max_atr_pct: 0.03 } }],
    entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } };
  const scorer = async () => ({ model: "deepseek-flash", scores: [{ i: 0, score: 5 }, { i: 1, score: 4 }], blueprints: [{ i: 0, combine: [1], score: 7, blueprint: BP }] });
  const r = await compileBuilders([], { builders: { queue: kept, seen: {} } }, scorer, { now: NOW });
  assert.equal(r.stats.compiled, 1); assert.equal(r.stats.combined, 1);
  const bp = r.library[0];
  assert.equal(bp.source.badge, "HackerNews · Quant + Medium / TDS · Quant"); assert.equal(bp.testability, 7);
  assert.match(bp.source.excerpt, /Funding z-score .*＋ Only trade when ATR/); assert.deepEqual(bp.source.combined.map((x) => x.postId), ["medium:2"]);
  assert.equal(r.cache.builders.seen[kept[1].fp].combined, true); assert.equal(r.cache.builders.queue.length, 0);
});

/* ---------------- 4. tick rapide sans LLM ---------------- */

test("tick rapide : 0 appel LLM ; stops D2 au prix courant ; barre horaire et signaux D2 si due ; choc > 2,5 % signalé", async () => {
  const btc = series(Array.from({ length: 80 }, (_, k) => 90_000 + 300 * Math.sin(k / 3)));
  const live = { series: { BTC: btc } };
  const book = newBook(10_000);
  book.positions.BTC = { dir: 1, qty: 0.01, entry: 90_000, fee: 0.3, stop: 89_000, tp: 95_000, bars: 2, t0: NOW - 2 * H, equity0: 10_000 };
  const BPT = { name: "T", thesis: "t", universe: ["BTC"], side: "both", horizon_hours: 24, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.3 }, exit: { stop_atr: 2, max_hold_hours: 24 } };
  const leagues = { ...emptyLeagues(), entries: [{ id: "t1", name: "T1", gen: "Gen-1", src: "x", family: "trend_breakout", blueprint: BPT, division: "D2", d2: { since: iso(NOW - 48 * H), book, metrics: null } }] };
  const markets = { BTC: { coin: "BTC", mark: 87_000, funding: 0 }, ETH: { coin: "ETH", mark: 3000, funding: 0 } };
  // 1) barre horaire pas encore due (dernière barre il y a 20 min) : seulement les stops
  const live1 = { series: { BTC: { ...btc, t: btc.t.map((t) => t + H - 20 * 60e3) } } };
  const r1 = fastTick({ portfolio: initialPortfolio(iso(NOW - 10 * H)), extra: { markets }, leagues, live: live1, now: NOW });
  assert.deepEqual(r1.closed.map((x) => [x.id, x.T, x.reason]), [["t1", "BTC", "stop"]]); assert.equal(r1.stepped, false);
  assert.equal(r1.live.series.BTC.c.length, 80);                                             // aucune barre ajoutée
  assert.equal(r1.shock.hit, true); assert.deepEqual(r1.shock.coins, ["BTC"]);              // 87 000 contre ~90 000 : > 2,5 %
  // 2) barre due (dernière il y a 1 h) : barre horaire + signaux déterministes D2
  const r2 = fastTick({ portfolio: initialPortfolio(iso(NOW - 10 * H)), extra: { markets: { ...markets, BTC: { ...markets.BTC, mark: btc.c.at(-1) } } }, leagues, live, now: NOW });
  assert.equal(r2.stepped, true); assert.equal(r2.live.series.BTC.c.length, 81); assert.equal(r2.shock.hit, false);
  assert.equal(r2.leagues.entries[0].d2.book.lastT, NOW);
  // CLI : aucun appel réseau vers un LLM, écritures limitées (pas de courbe d'équité, pas de votes)
  const seen = [], orig = globalThis.fetch;
  globalThis.fetch = async (u) => { seen.push(String(u)); throw new Error("réseau interdit"); };
  try {
    const writes = [], appends = [], out = [];
    const files = { leagues: "leagues.json", leagueMarket: "league_market.json", history: "market_history.json", pmHistory: "pm_history.json", ledger: "strategy_ledger.json", trades: "trades_history.jsonl" };
    const data = { "leagues.json": leagues, "league_market.json": live1 };
    const store = { readJson: async (f) => data[f] ?? null, writeJson: async (f) => writes.push(f), appendJsonl: async (f) => appends.push(f), savePortfolio: async () => writes.push("portfolio") };
    const res = await runFastTick({ store, FILES: files, portfolio: initialPortfolio(iso(NOW - 10 * H)), now: NOW, enrich: async () => ({ markets, hlBooks: {}, pmBooks: {}, resolutions: {}, errors: [] }),
      env: { GITHUB_OUTPUT: "out.txt" }, appendOutput: async (f, line) => out.push([f, line]), mainBook: true });
    assert.equal(res.summary.llmCalls, 0); assert.deepEqual(seen, []);
    assert.ok(!writes.includes("equity_curve.jsonl") && !appends.includes("model_votes.jsonl"));
    assert.ok(writes.includes("leagues.json") && writes.includes("portfolio") && writes.includes("strategy_ledger.json"));
    assert.deepEqual(out, [["out.txt", "shock=true\n"]]);
    // livre principal retiré (défaut, CONFIG.mainBook) : ligues avancées, portefeuille ni valorisé ni réécrit, aucun trade du livre
    writes.length = 0; appends.length = 0;
    const pf = { ...initialPortfolio(iso(NOW - 10 * H)), positions: [{ venue: "hl", coin: "BTC", side: "long", stop: 99_000 }] };
    let asked = null;
    const ret = await runFastTick({ store, FILES: files, portfolio: pf, now: NOW, enrich: async (q) => { asked = q; return { markets, hlBooks: {}, pmBooks: {}, resolutions: {}, errors: [] }; } });
    assert.equal(ret.summary.mainBook, "retiré"); assert.deepEqual(asked.coins, []); assert.equal(ret.trades.length, 0);
    assert.strictEqual(ret.portfolio, pf);
    assert.ok(writes.includes("leagues.json") && !writes.includes("portfolio") && !appends.includes("trades_history.jsonl"));
  } finally { globalThis.fetch = orig; }
  assert.deepEqual(marksFor(["BTC", PMK], markets, { pm: { [KEY]: { pts: [[NOW, 0.41]] } } }), { BTC: 87_000, [PMK]: 0.41 });
});
