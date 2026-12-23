// Polymarket : profil de risque des ligues (stop en points de probabilité, pari ≤ 10 %, relégation anticipée à 20 %) et
// catalogue relayé par le runner pour « Mon Portefeuille » (Polymarket bloqué en France par l'ANJ).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PM_PROFILE, isPolymarket, isPmStrategy, pmStopTp } from "../../lib/paper/risk.mjs";
import { newBook, stepBook, checkStops, enforceCaps, SIM } from "../../lib/paper/blueprint_eval.mjs";
import { relegationReason, LEAGUE } from "../../lib/paper/league_engine.mjs";
import { normalizeGammaRow, buildPmCatalog, refreshPmCatalog, GAMMA_ACTIVE } from "../../lib/paper/pm_catalog.mjs";

const NOW = Date.UTC(2026, 10, 30, 12), H = 3600e3, iso = (t) => new Date(t).toISOString();
const KEY = "PM:0x" + "cd".repeat(32) + "|Yes";
const pmSeries = (closes) => ({ kind: "pm", t: closes.map((_, k) => NOW + k * H), c: [...closes], h: [...closes], l: [...closes], funding: closes.map(() => 0), xVel: closes.map(() => 1), xBias: closes.map(() => 0), pm: closes.map(() => 0) });
const BP = { name: "Dérive des cotes", thesis: "Une issue qui gagne des points continue.", universe: [KEY], side: "both", horizon_hours: 72,
  blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.2 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 72 } };

test("profil Polymarket : stop à 16 points (0,69 → 0,53), objectif proportionnel plafonné à 0,95 / 0,05, jamais hors de [0,01 ; 0,99]", () => {
  assert.deepEqual({ stopPts: PM_PROFILE.stopPts, maxNotional: PM_PROFILE.maxNotional, relegateMaxDD: PM_PROFILE.relegateMaxDD }, { stopPts: 0.16, maxNotional: 0.1, relegateMaxDD: 0.2 });
  const l = pmStopTp(0.69, 1, { atrStop: 0.01, rr: 1.5 });
  assert.ok(Math.abs(l.stop - 0.53) < 1e-9); assert.ok(Math.abs(l.tp - 0.93) < 1e-9); assert.ok(Math.abs(l.stopDist - 0.16) < 1e-9);
  assert.ok(Math.abs(pmStopTp(0.85, 1, { rr: 1.5 }).tp - 0.95) < 1e-9);                     // plafonné à la borne
  assert.ok(Math.abs(pmStopTp(0.69, 1).tp - 0.95) < 1e-9);                                    // sans objectif : la borne
  const s = pmStopTp(0.2, -1, { rr: 1.5 });
  assert.ok(Math.abs(s.stop - 0.36) < 1e-9); assert.ok(Math.abs(s.tp - 0.05) < 1e-9);         // short : objectif vers 0,05
  assert.equal(pmStopTp(0.1, 1).stop, 0.01); assert.ok(Math.abs(pmStopTp(0.1, 1).stopDist - 0.09) < 1e-9);
  assert.ok(Math.abs(pmStopTp(0.5, 1, { atrStop: 0.2 }).stop - 0.3) < 1e-9);                 // stop ATR du Blueprint plus large : gardé
  assert.equal(pmStopTp(0.97, 1).tp, null);                                                    // déjà au-delà de 0,95 : pas d'objectif
  assert.ok(isPolymarket(KEY) && isPolymarket("pm_btc_100k") && isPolymarket("ALL_PM") && isPolymarket({ kind: "pm" }) && !isPolymarket("BTC"));
  assert.ok(isPmStrategy(BP) && isPmStrategy({ universe: ["ALL_PM"] }) && !isPmStrategy({ universe: ["ALL_PM", "BTC"] }));
});

test("D2 : position Polymarket entrée vers 0,69 ; un repli à 0,60 ne la coupe pas, la sortie n'a lieu qu'au stop de 0,53 ; pari ≤ 10 % du capital", () => {
  const up = Array.from({ length: 61 }, (_, k) => Math.round((0.5 + (0.19 * k) / 60) * 1000) / 1000);   // 0,50 → 0,69
  const market = { [KEY]: pmSeries([...up, 0.6, 0.6, 0.58]) }, b = newBook(10_000);
  stepBook(b, BP, market, () => 60, market[KEY].t[60], SIM);
  const pos = b.positions[KEY];
  assert.ok(pos, "position ouverte"); assert.equal(pos.dir, 1); assert.ok(Math.abs(pos.entry - 0.695) < 1e-9);   // 0,69 + demi-tick
  assert.equal(pos.spr, 0.01);
  assert.ok(Math.abs(pos.stop - (pos.entry - 0.16)) < 1e-9); assert.ok(pos.tp > 0.9 && pos.tp <= 0.95);
  assert.ok(pos.qty * pos.entry <= 0.10 * 10_000 + 1e-6, `notionnel ${pos.qty * pos.entry}`);   // plafond 10 % (15 % pour un perp)
  // repli à 0,60 puis 0,58 : toujours ouverte (l'ancien stop ATR, 2 × 0,005, aurait coupé à 0,68)
  for (const i of [61, 62, 63]) stepBook(b, BP, market, () => i, market[KEY].t[i], SIM);
  assert.ok(b.positions[KEY] || b.trades.every((t) => t.reason !== "stop"), "pas de stop sur le repli");
  // tick rapide au prix courant : 0,60 ne déclenche rien, 0,52 déclenche le stop de 0,53, exécuté à 0,52
  const b2 = newBook(10_000); b2.positions[KEY] = { ...pos, bars: 0 };
  assert.deepEqual(checkStops(b2, { [KEY]: 0.6 }, NOW), []);
  const out = checkStops(b2, { [KEY]: 0.52 }, NOW);
  assert.equal(out[0].reason, "stop"); assert.ok(Math.abs(out[0].exit - (0.52 - pos.spr / 2)) < 1e-9);   // à la cote observée (déjà sous le stop), moins un demi-spread
  // carnet ouvert sous l'ancienne règle (15 %) : ramené à 10 % pour Polymarket, 15 % pour un perp
  const b3 = newBook(10_000);
  b3.positions[KEY] = { dir: 1, qty: 1500 / 0.69, entry: 0.69, fee: 0, stop: 0.68, tp: null, bars: 1, t0: NOW, equity0: 10_000 };
  b3.positions.BTC = { dir: 1, qty: 1500 / 100_000, entry: 100_000, fee: 0, stop: 98_000, tp: null, bars: 1, t0: NOW, equity0: 10_000 };
  enforceCaps(b3, { family: "trend_breakout" }, { [KEY]: pmSeries([0.69]), BTC: { c: [100_000] } }, 0, NOW, SIM);
  assert.ok(Math.abs(b3.positions[KEY].qty * 0.69 - 1000) < 1); assert.ok(Math.abs(b3.positions.BTC.qty * 100_000 - 1500) < 1);
});

test("relégation anticipée D2 : 20 % pour une stratégie purement Polymarket, 16 % sinon ; observation de 45 trades / 7 jours inchangée", () => {
  const E = (bp, trades, pf, dd, days) => ({ blueprint: bp, d2: { since: iso(NOW - days * 24 * H), metrics: { trades, profitFactor: pf, maxDrawdown: dd } } });
  const HL = { ...BP, universe: ["BTC", "ETH"] }, MIX = { ...BP, universe: ["ALL_PM", "BTC"] };
  assert.equal(relegationReason(E(BP, 10, 0.9, 0.18, 2), NOW), null);                                  // Polymarket : 18 % toléré
  assert.match(relegationReason(E(BP, 10, 0.9, 0.21, 2), NOW), /^DD 21\.0 % > 20 % après 10 trades \(profil Polymarket\)/);
  assert.match(relegationReason(E(HL, 10, 0.9, 0.18, 2), NOW), /^DD 18\.0 % > 16 %/);                  // perps : 16 %
  assert.match(relegationReason(E(MIX, 10, 0.9, 0.18, 2), NOW), /> 16 %/);                             // univers mixte : profil standard
  assert.equal(relegationReason(E(BP, 30, 0.8, 0.05, 3), NOW), null);                                  // observation : PF non jugé
  assert.match(relegationReason(E(BP, 46, 0.8, 0.05, 3), NOW), /PF 0\.8 < 1/);
  assert.equal(LEAGUE.d2.relegate.maxDDpm, 0.2); assert.equal(LEAGUE.d2.relegate.maxDD, 0.16);
});

/* ---------------- catalogue relayé pour « Mon Portefeuille » ---------------- */

const GAMMA = [
  { id: "501", conditionId: "0xaa", question: "Will the Fed cut rates in December?", slug: "fed-dec", endDate: "2026-12-10T00:00:00Z", volume24hr: "125000.5", liquidity: "40000", oneDayPriceChange: 0.03,
    outcomes: '["Yes","No"]', outcomePrices: '["0.69","0.31"]', clobTokenIds: '["111","222"]' },
  { id: "502", conditionId: "0xbb", question: "Resolved market", outcomes: '["Yes","No"]', outcomePrices: '["1","0"]', clobTokenIds: '["3","4"]' },
];

test("catalogue Polymarket du runner : issues normalisées, cotes horaires récentes jointes, catalogue précédent gardé en cas d'échec", async () => {
  const row = normalizeGammaRow(GAMMA[0]);
  assert.deepEqual(row.outcomes, [{ name: "Yes", price: 0.69, token: "111" }, { name: "No", price: 0.31, token: "222" }]);
  assert.equal(row.vol24, 125001); assert.equal(normalizeGammaRow(GAMMA[1]), null);              // issue résolue (0 / 1) : écartée
  const ph = { pm: { "0xaa|Yes": { pts: Array.from({ length: 60 }, (_, k) => [NOW - (60 - k) * H, 0.6 + k / 1000]) } } };
  const cat = buildPmCatalog(GAMMA, { now: NOW, pmHistory: ph });
  assert.equal(cat.markets.length, 1); assert.equal(cat.markets[0].hist.Yes.length, 48); assert.equal(cat.markets[0].hist.No, undefined);
  assert.match(GAMMA_ACTIVE(), /active=true&closed=false&limit=200&order=volume24hr&ascending=false$/);
  const ok = await refreshPmCatalog(null, { getJson: async () => GAMMA, now: NOW });
  assert.equal(ok.error, null); assert.equal(ok.catalog.markets.length, 1);
  const ko = await refreshPmCatalog(ok.catalog, { getJson: async () => { throw new Error("HTTP 451"); }, now: NOW + H });
  assert.equal(ko.catalog.stale, true); assert.equal(ko.catalog.markets.length, 1); assert.match(ko.error, /HTTP 451/);
});

test("Mon Portefeuille depuis la France : gamma-api bloqué (ANJ) → marchés Polymarket lus dans le catalogue relayé, issues « Oui / Non », sans requête préalable CORS", async () => {
  const cat = buildPmCatalog(GAMMA, { now: NOW });
  const calls = [];
  const saved = { fetch: globalThis.fetch, location: globalThis.location, App: globalThis.App };
  globalThis.App = { PAGES: true };
  globalThis.location = { hostname: "eclin-hub.github.io", pathname: "/0xHarpoon/" };
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || null, method: init.method || "GET" });
    if (String(url).includes("api.hyperliquid.xyz")) {
      const body = JSON.parse(init.body);
      if (body.type === "perpDexs") return new Response("[null]");
      return new Response(JSON.stringify([{ universe: [{ name: "BTC", maxLeverage: 40 }] }, [{ markPx: "100000", prevDayPx: "99000", dayNtlVlm: "1", openInterest: "1", funding: "0.00001" }]]));
    }
    if (String(url).includes("gamma-api.polymarket.com")) throw new TypeError("Failed to fetch");   // page de blocage ANJ
    if (String(url).includes("pm_catalog.json")) return new Response(JSON.stringify(cat));
    return new Response("{}", { status: 404 });
  };
  try {
    await import("../../public/markets.js?" + Date.now());
    const list = await globalThis.Markets.all({ force: true });
    const pm = list.filter((x) => x.venue === "pm");
    assert.deepEqual(pm.map((x) => [x.outcome, x.mark]), [["Oui", 0.69], ["Non", 0.31]]);
    assert.equal(pm[0].key, "PM:0xaa|Yes"); assert.equal(pm[0].name, "Will the Fed cut rates in December?");
    assert.match(globalThis.Markets.pmSource(), /^relais GitHub/);
    assert.ok(calls.some((c) => c.url === "https://raw.githubusercontent.com/eclin-hub/0xHarpoon/state/paper/pm_catalog.json"));
    const g = calls.find((c) => c.url.includes("gamma-api"));
    assert.ok(g && !g.headers && g.method === "GET");                                            // requête simple : pas de preflight
    assert.deepEqual(globalThis.Markets.search(list, "fed", { venue: "pm" }).map((x) => x.outcome), ["Oui", "Non"]);
    assert.deepEqual(await globalThis.Markets.marks([{ key: "PM:0xaa|Yes", venue: "pm" }]), { "PM:0xaa|Yes": 0.69 });
  } finally { Object.assign(globalThis, saved); }
});

/* ---------------- pari Oui / Non au lieu de LONG / SHORT ---------------- */

test("pari Polymarket lisible : LONG « Non » = pari NON, SHORT « Non » = pari OUI (prix 1 − p), issue multiple → « Contre … » ; vue D2", async () => {
  const { pmBet } = await import("../../lib/paper/universe.mjs");
  const { leagueView, emptyLeagues } = await import("../../lib/paper/league_engine.mjs");
  assert.equal(pmBet("PM:0xaa|No", "long").bet, "Non"); assert.equal(pmBet("PM:0xaa|No", "short").bet, "Oui");
  assert.equal(pmBet("PM:0xaa|Yes", "long").bet, "Oui"); assert.equal(pmBet("PM:0xaa|Yes", "short").bet, "Non");
  assert.equal(pmBet("PM:0xaa|Trump", "short").bet, "Contre « Trump »"); assert.equal(pmBet("PM:0xaa|Trump", "long").bet, "Trump");
  assert.ok(Math.abs(pmBet("PM:0xaa|No", "short").conv(0.69) - 0.31) < 1e-12); assert.equal(pmBet("PM:0xaa|No", "long").conv(0.69), 0.69);
  // « Ethereum atteindra 1 600 ? · Non » en LONG à 0,69 : pari NON à 69 % ; en SHORT : pari OUI à 31 %
  const K = "PM:0xee|No", hist = { pm: { "0xee|No": { cid: "0xee", outcome: "No", title: "Will Ethereum reach $1,600?", pts: [[NOW, 0.72]] } } };
  const book = (dir) => ({ capital: 10_000, equity: 10_000, positions: { [K]: { dir, qty: 1000, entry: 0.69, fee: 0, stop: dir > 0 ? 0.53 : 0.85, tp: dir > 0 ? 0.93 : 0.45, bars: 3, t0: NOW - 3 * H } },
    trades: [{ T: K, side: dir > 0 ? "long" : "short", entry: 0.6, exit: 0.65, pnl: 50, ret: 0.005, bars: 4, reason: "objectif", tOpen: NOW - 9 * H, tClose: NOW - 5 * H }] });
  const st = { ...emptyLeagues(), entries: [{ id: "a", name: "A", division: "D2", blueprint: { universe: ["ALL_PM"] }, d2: { book: book(1) } }, { id: "b", name: "B", division: "D2", blueprint: { universe: ["ALL_PM"] }, d2: { book: book(-1) } }] };
  const v = leagueView(st, { series: { [K]: { c: [0.72] } } }, { history: hist, now: NOW });
  const [a, b] = v.strategies;
  assert.deepEqual({ bet: a.open[0].bet, q: a.open[0].question, e: a.open[0].betEntry, m: a.open[0].betMark, s: a.open[0].betStop }, { bet: "Non", q: "Will Ethereum reach $1,600?", e: 0.69, m: 0.72, s: 0.53 });
  assert.deepEqual({ bet: b.open[0].bet, e: b.open[0].betEntry, m: b.open[0].betMark, s: b.open[0].betStop }, { bet: "Oui", e: 0.31, m: 0.28, s: 0.15 });
  assert.equal(a.open[0].side, "long"); assert.equal(b.closed[0].bet, "Oui"); assert.deepEqual([b.closed[0].betEntry, b.closed[0].betExit], [0.4, 0.35]);
  assert.equal(a.open[0].pnlPct, b.open[0].pnlPct * -1);                                          // PnL inchangé : même série, sens opposé
  await import("../../public/portfolio_core.js");
  assert.equal(globalThis.ManualBook.pmBet(K, "short").bet, "Oui");                               // même règle dans « Mon Portefeuille »
});

test("un pari par marché Polymarket : LONG « Yes » puis SHORT « No » du même marché refusé ; doublon existant fermé (le plus récent)", async () => {
  const { pmMarketOf } = await import("../../lib/paper/blueprint_eval.mjs");
  const { stepLeagues, emptyLeagues } = await import("../../lib/paper/league_engine.mjs");
  const C = "0x" + "4b".repeat(32), YES = `PM:${C}|Yes`, NO = `PM:${C}|No`, OTHER = `PM:0x${"77".repeat(32)}|Yes`;
  assert.equal(pmMarketOf(YES), pmMarketOf(NO)); assert.notEqual(pmMarketOf(YES), pmMarketOf(OTHER)); assert.equal(pmMarketOf("BTC"), null);
  // Yes monte (LONG Yes) et No baisse (SHORT No) : deux fois le même pari OUI → une seule position
  const up = Array.from({ length: 61 }, (_, k) => Math.round((0.1 + (0.05 * k) / 60) * 1000) / 1000);
  const market = { [YES]: pmSeries(up), [NO]: pmSeries(up.map((p) => Math.round((1 - p) * 1000) / 1000)), [OTHER]: pmSeries(up) };
  const bp = { ...BP, universe: [YES, NO, OTHER], side: "both" }, b = newBook(10_000);
  stepBook(b, bp, market, () => 60, market[YES].t[60], SIM);
  assert.deepEqual(Object.keys(b.positions).sort(), [OTHER, YES].sort()); assert.equal(b.sameMarket, 1);
  // carnet ouvert avant la règle (état réel : Fama-MacBeth, LONG Yes à 0,152 puis SHORT No à 0,848) : le SHORT, plus récent, est fermé
  const book = newBook(10_000);
  book.positions[YES] = { dir: 1, qty: 6000, entry: 0.152, fee: 0, stop: 0.01, tp: 0.95, bars: 5, t0: NOW - 5 * H, equity0: 10_000 };
  book.positions[NO] = { dir: -1, qty: 1100, entry: 0.848, fee: 0, stop: 0.99, tp: 0.05, bars: 2, t0: NOW - 2 * H, equity0: 10_000 };
  const live = { series: { [YES]: pmSeries([0.152]), [NO]: pmSeries([0.848]) } };
  live.series[YES].t = [NOW]; live.series[NO].t = [NOW];
  const st = stepLeagues({ ...emptyLeagues(), entries: [{ id: "fm", name: "Fama-MacBeth · Dérive des cotes", gen: "Gen-1", src: "vault", family: "trend_breakout", blueprint: { ...BP, universe: ["ALL_PM"] },
    division: "D2", capsV: 3, d2: { since: iso(NOW - 24 * H), book, metrics: null } }] }, live, { now: NOW });
  const e = st.entries[0];
  assert.deepEqual(Object.keys(e.d2.book.positions), [YES]); assert.equal(e.capsV, 4);
  assert.equal(e.d2.book.trades.at(-1).reason, "même marché"); assert.equal(e.d2.book.trades.at(-1).T, NO);
  assert.match(st.log[0].msg, /un pari par marché/);
});
