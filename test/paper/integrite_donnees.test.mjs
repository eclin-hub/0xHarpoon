// Intégrité des données (revue du 23/12/2026) : sens invalidé, portefeuilles périmés, relevés tronqués, cotes périmées ou
// datées du futur, actifs sans nouvelle barre, stops exécutés après un gap. Données synthétiques, aucun réseau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { outcomeView, refreshView } from "../../lib/topics.mjs";
import { parseThreshold } from "../../lib/paper/cross_venue.mjs";
import { updateHistory, movedMarkets, detectLeadLag } from "../../lib/paper/cross.mjs";
import { updatePmHistory } from "../../lib/paper/pm_history.mjs";
import { diffWhales } from "../../lib/pm.mjs";
import { pmByTopic } from "../../lib/sentiment.mjs";
import { marksFor, fastTick } from "../../lib/paper/fast_tick.mjs";
import { newBook, stepBook, checkStops, SIM } from "../../lib/paper/blueprint_eval.mjs";
import { emptyLeagues, stepLeagues, updateLiveMarket, rollPmUniverses, leagueAssets } from "../../lib/paper/league_engine.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";
import { buildCatalog } from "../../lib/paper/universe.mjs";

const NOW = Date.UTC(2026, 11, 23, 12), H = 3600e3, MIN = 60e3, iso = (t) => new Date(t).toISOString();
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const CID = "0x" + "ab".repeat(32), YES = `PM:${CID}|Yes`;

/* ---------------- 1. sens d'un marché ---------------- */

const REVENUE = "Will NVIDIA Q4 revenue reach $150B?";

test("résultats d'entreprise (reach / hit / above) : aucun sens pour l'actif ; contrats de prix inchangés", () => {
  for (const q of [REVENUE, "Will Tesla earnings per share hit $1.50?", "Will NVIDIA guide Q1 revenue above $152.5B?", "Will Nvidia net income exceed $60B?", "Will Hyperliquid revenue hit $100M in December?"]) {
    assert.equal(outcomeView(q, "Yes"), null, q); assert.equal(outcomeView(q, "No"), null, q);
    assert.equal(parseThreshold(q), null, q);   // même exclusion que cross_venue
  }
  assert.equal(outcomeView("NVIDIA revenue: up or down?", "Up"), null);
  assert.equal(outcomeView("Will NVIDIA (NVDA) hit (HIGH) $168 in December?", "Yes"), 1);
  assert.equal(outcomeView("Will NVIDIA (NVDA) reach $200?", "No"), -1);
  assert.equal(outcomeView("Will Nvidia's market capitalization be at least $6.50T?", "Yes"), 1);
});

test("refreshView : un sens que la lecture actuelle ne confirme plus devient null ; sans titre, rien n'est relu", () => {
  assert.equal(refreshView({ view: 1, title: REVENUE, outcome: "Yes" }), null);
  assert.equal(refreshView({ view: 1, title: "Will Bitcoin be between $50,000 and $55,000?", outcome: "Yes" }), null);
  assert.equal(refreshView({ view: -1, title: "Will Bitcoin reach $100k?", outcome: "Yes" }), 1);
  assert.equal(refreshView({ view: null, title: "Will Bitcoin reach $100k?", outcome: "Yes" }), null);
  assert.equal(refreshView({ view: -1, title: null, outcome: "Yes" }), -1);
});

test("sens invalidé : l'historique garde ses cotes, mais aucun candidat lead-lag (ni short par défaut)", () => {
  const e = { coin: "xyz:NVDA", view: 1, title: REVENUE, cid: "0xa", outcome: "Yes", pts: [[NOW - 2 * H, 0.4], [NOW - H, 0.5], [NOW, 0.62]] };
  const h0 = { pm: { "0xa|Yes": e }, hl: { "xyz:NVDA": [[NOW - 2 * H, 136], [NOW, 136.1]] } };
  const h = updateHistory(h0, { pm: [] }, {}, NOW);
  assert.equal(h.pm["0xa|Yes"].view, null); assert.deepEqual(h.pm["0xa|Yes"].pts, e.pts);
  assert.equal(e.view, 1);                                                            // entrée reçue intacte
  assert.equal(movedMarkets(h, NOW).length, 0);
  assert.deepEqual(detectLeadLag(h, { "xyz:NVDA": { atrPct: 0.06 } }, NOW).candidates, []);
  const ph = updatePmHistory({ pm: { "0xa|Yes": e } }, h, { now: NOW });
  assert.equal(ph.pm["0xa|Yes"].view, null); assert.equal(ph.pm["0xa|Yes"].pts.length, 3);
});

/* ---------------- 2. relevés des baleines ---------------- */

const pos = (k, value, over = {}) => ({ title: `M${k}?`, outcome: "Yes", price: 0.5, avg: 0.4, value, cost: value, cid: `0x${k}`, token: String(k), ...over });
const many = (from, n, value) => Array.from({ length: n }, (_, i) => pos(from + i, value));

test("diffWhales : une position sortie du top 100 n'est pas une fermeture ; un relevé complet la signale toujours", () => {
  const old = pos(1, 20_000), closes = (b, a) => diffWhales([{ addr: "w", ...b }], [{ addr: "w", ...a }]).filter((e) => e.kind === "close");
  assert.deepEqual(closes({ positions: [old, ...many(100, 98, 30_000)] }, { positions: many(100, 100, 30_000) }), []);   // 99 → 100 (page pleine)
  const real = closes({ positions: [old, ...many(100, 98, 30_000)] }, { positions: many(100, 99, 30_000) });
  assert.deepEqual(real.map((e) => e.cid), ["0x1"]);                                                                     // 99 → 99 : fermée
  assert.deepEqual(closes({ nAll: 100, positions: [old] }, { positions: [] }), []);                                     // avant tronqué : inchangé
});

test("sentiment Polymarket : positions gardées après un échec écartées au-delà de 45 min", () => {
  const w = (addr, view, over) => ({ addr, name: addr, positions: [{ topic: "BTC", view, value: 10_000, price: 0.5, title: "t", outcome: "Yes" }], ...over });
  const r = pmByTopic([w("frais", 1, { at: NOW - 5 * MIN }), w("raté récent", 1, { at: NOW - 40 * MIN, stale: true }), w("vieux", -1, { at: NOW - 6 * H, stale: true }),
    w("disque", -1, { at: NOW - 5 * H }), w("sans date", -1, { stale: true, at: null })], NOW);
  assert.deepEqual([r.BTC.nBull, r.BTC.nBear, r.BTC.bearN], [2, 0, 0]); assert.equal(r.BTC.score, 1);
  assert.deepEqual(pmByTopic([w("vieux", -1, { at: NOW - 6 * H, stale: true })], NOW), {});
});

test("updateHistory : la cote d'un portefeuille non relevé n'est pas redatée à maintenant", () => {
  const p = (price) => ({ topic: "BTC", view: 1, cid: "0xb", outcome: "Yes", title: "Will Bitcoin reach $100k?", price });
  const m = { BTC: { mark: 90_000 } };
  assert.deepEqual(updateHistory(null, { pm: [{ addr: "a", at: NOW - 3 * H, positions: [p(0.2)] }] }, m, NOW).pm, {});
  const h = updateHistory(null, { pm: [{ addr: "a", at: NOW - 3 * H, positions: [p(0.2)] }, { addr: "b", at: NOW - 5 * MIN, positions: [p(0.6)] }] }, m, NOW);
  assert.deepEqual(h.pm["0xb|Yes"].pts, [[NOW, 0.6]]);                                // la cote fraîche, pas la première venue
});

/* ---------------- 3. cotes périmées ou futures ---------------- */

const hist = (pts, outcome = "Yes") => ({ pm: { [`${CID}|${outcome}`]: { cid: CID, outcome, pts } } });
const pmPos = (over = {}) => ({ dir: 1, qty: 1000, entry: 0.5, fee: 0, stop: 0.34, tp: 0.9, bars: 1, t0: NOW - 5 * H, equity0: 10_000, pm: true, spr: 0.02, ...over });
const PM_BP = { name: "T", thesis: "t", universe: [YES], side: "both", horizon_hours: 48, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.2 }, exit: { stop_atr: 2, max_hold_hours: 48 } };
const league = (book, bp = PM_BP) => ({ ...emptyLeagues(), entries: [{ id: "s", name: "S", gen: "Gen-1", src: "x", family: "trend_breakout", familyV: 99, capsV: 99, universeV: 99, blueprint: bp, division: "D2", d2: { since: iso(NOW - 48 * H), book, metrics: null } }] });

test("marksFor : cote future ignorée, cote de plus de 3 h écartée, repli sur l'issue opposée fraîche", () => {
  assert.deepEqual(marksFor([YES], {}, hist([[NOW - H, 0.5], [NOW + H, 0.1]]), { now: NOW }), { [YES]: 0.5 });
  assert.deepEqual(marksFor([YES], {}, hist([[NOW + H, 0.1]]), { now: NOW }), {});
  assert.deepEqual(marksFor([YES], {}, hist([[NOW - 3 * H, 0.5]]), { now: NOW }), { [YES]: 0.5 });
  assert.deepEqual(marksFor([YES], {}, hist([[NOW - 3 * H - 1, 0.5]]), { now: NOW }), {});
  const both = { pm: { ...hist([[NOW - 9 * H, 0.1]]).pm, ...hist([[NOW - H, 0.45]], "No").pm } };
  assert.deepEqual(marksFor([YES], {}, both, { now: NOW }), { [YES]: 0.55 });
  assert.deepEqual(marksFor([YES], {}, hist([[NOW - 9 * H, 0.1], [NOW + H, 0.9]]), { now: NOW, maxAgeH: Infinity }), { [YES]: 0.1 });   // valorisation
});

test("tick rapide : ni une cote périmée ni une cote future ne déclenche un stop ; une cote fraîche, si", () => {
  const run = (pts) => { const b = newBook(10_000); b.positions[YES] = pmPos();
    return fastTick({ portfolio: initialPortfolio(iso(NOW)), leagues: league(b), live: { series: {} }, pmHistory: hist(pts), now: NOW, mainBook: false }); };
  assert.equal(run([[NOW - 10 * H, 0.2]]).closed.length, 0);
  assert.equal(run([[NOW - H, 0.5], [NOW + H, 0.2]]).closed.length, 0);
  assert.deepEqual(run([[NOW - H, 0.2]]).closed.map((x) => x.reason), ["stop"]);
});

test("tick rapide : une position sans cote fraîche garde son dernier prix connu dans l'équité (jamais son prix d'entrée)", () => {
  const b = newBook(10_000);
  b.positions[YES] = pmPos();                                                          // dernière cote 0,40, vieille de 10 h
  b.positions.BTC = { dir: 1, qty: 0.01, entry: 90_000, fee: 0, stop: 89_000, tp: null, bars: 1, t0: NOW - 2 * H, equity0: 10_000 };
  const r = fastTick({ portfolio: initialPortfolio(iso(NOW)), extra: { markets: { BTC: { mark: 88_900 } } }, leagues: league(b), live: { series: { BTC: { t: [NOW - 10 * MIN], c: [89_500] } } }, pmHistory: hist([[NOW - 10 * H, 0.4]]), now: NOW, mainBook: false });
  const k = r.leagues.entries[0].d2.book;
  assert.deepEqual(r.closed.map((x) => x.T), ["BTC"]); close(k.equity, k.cash + 1000 * (0.4 - 0.5), 1e-6);
});

test("updateLiveMarket : une cote datée du futur n'entre pas dans la série et n'avance pas l'horloge des ligues", () => {
  const pts = [[NOW - 2 * H, 0.4], [NOW - H, 0.41], [NOW + 5 * H, 0.9]];
  assert.deepEqual(updateLiveMarket({ series: {} }, { history: hist(pts), now: NOW, assets: [YES] }).series[YES].t, [NOW - 2 * H, NOW - H]);
  const e = { coin: "BTC", view: 1, pts: [[NOW - H, 0.4], [NOW, 0.41], [NOW + H, 0.9]] };
  close(updateLiveMarket({ series: {} }, { markets: { BTC: { mark: 90_000 } }, history: { pm: { x: e } }, now: NOW }).series.BTC.pm.at(-1), 0.01);
});

// n cotes horaires, la dernière à `end`
const hourlyPts = (n, end, p = 0.42) => Array.from({ length: n }, (_, i) => [end - (n - 1 - i) * H, p]);
const catPm = (pts) => buildCatalog({ history: hist(pts), now: NOW }).pm;

test("buildCatalog : des cotes futures n'admettent pas un marché, ni seules ni pour compléter le minimum de relevés", () => {
  assert.equal(catPm(hourlyPts(6, NOW + 6 * H)).length, 0);                            // six cotes, toutes futures
  assert.equal(catPm([...hourlyPts(5, NOW), [NOW + H, 0.42]]).length, 0);              // cinq passées + une future
  assert.equal(catPm(hourlyPts(6, NOW)).length, 1);                                    // témoin : six passées
});

test("buildCatalog : dernière cote, date et nombre de relevés viennent de la série causale, même reçue en désordre", () => {
  const pts = [...hourlyPts(5, NOW - H, 0.4), [NOW, 0.42], [NOW + H, 0.91]];
  for (const x of [pts, [...pts].reverse()]) {
    const [m, ...rest] = catPm(x);
    assert.equal(rest.length, 0); assert.deepEqual([m.last, m.lastT, m.n], [0.42, NOW, 6]);
  }
});

test("buildCatalog : dernière cote causale trop ancienne → écarté, même si une cote future paraît fraîche", () => {
  assert.equal(catPm(hourlyPts(6, NOW - 4 * H)).length, 0);
  assert.equal(catPm([...hourlyPts(6, NOW - 4 * H), [NOW + H, 0.42]]).length, 0);
  assert.equal(catPm(hourlyPts(6, NOW - 3 * H)).length, 1);                            // limite de 3 h incluse
});

test("buildCatalog : les doublons ne gonflent pas le nombre de relevés ; un instant à deux prix ne compte pas, et le dernier instant ambigu écarte le marché", () => {
  assert.equal(catPm(Array.from({ length: 6 }, () => [NOW, 0.42])).length, 0);
  assert.equal(catPm([...hourlyPts(5, NOW), [NOW, 0.42]]).length, 0);                  // cinq instants distincts
  assert.equal(catPm([...hourlyPts(6, NOW), [NOW, 0.6]]).length, 0);                   // NOW ambigu : cinq restent
  assert.equal(catPm([...hourlyPts(6, NOW), [NOW, 0.6], [NOW, 0.42]]).length, 0);      // un troisième relevé ne lève pas l'ambiguïté
  assert.equal(catPm([...hourlyPts(7, NOW), [NOW, 0.6]]).length, 0);                   // six cotes sûres, mais la dernière est ambiguë : pas de repli
  const [m] = catPm([...hourlyPts(7, NOW), [NOW - 2 * H, 0.6]]);                       // ambiguïté passée, dernière cote sûre
  assert.deepEqual([m.last, m.lastT, m.n], [0.42, NOW, 6]);
});

test("buildCatalog : prix hors de ]0, 1[ et dates invalides ne comptent pas", () => {
  for (const bad of [[NOW, 0], [NOW, 1], [NOW, NaN], [NOW, null], [NaN, 0.42], [null, 0.42]]) assert.equal(catPm([...hourlyPts(5, NOW - H), bad]).length, 0, String(bad));
});

test("buildCatalog : dernier relevé à 0 ou 1 → marché résolu, écarté sans repli sur la cote d'avant", () => {
  const before = (p) => hourlyPts(8, NOW - H, p);
  assert.equal(catPm(before(0.9)).length, 1); assert.equal(catPm(before(0.1)).length, 1);   // témoins : éligibles sans le dernier relevé
  for (const [p, end] of [[0.9, 1], [0.1, 0], [0.9, 1.00005]]) {
    const pts = [...before(p), [NOW, end]];
    assert.equal(catPm(pts).length, 0, `${p} → ${end}`); assert.equal(catPm([...pts].reverse()).length, 0, `${p} → ${end}, désordre`);
  }
  assert.equal(catPm([...before(0.9), [NOW, 0.9], [NOW, 1]]).length, 0);                // borne et cote au même instant : ambigu
  const [f] = catPm([...hourlyPts(6, NOW), [NOW + H, 1]]);                              // un 1 daté du futur ne retire pas le marché
  assert.deepEqual([f.last, f.lastT, f.n], [0.42, NOW, 6]);
  const [m] = catPm([[NOW - 9 * H, 0], [NOW - 8 * H, 1], ...hourlyPts(6, NOW)]);        // bornes passées : ni comptées, ni décisives
  assert.deepEqual([m.last, m.n], [0.42, 6]);
});

test("rollPmUniverses : jugé sur la dernière cote causale ; position ouverte jamais touchée", () => {
  const LIVE = "0x" + "cd".repeat(32), REP = `PM:${LIVE}|Yes`;
  const roll = (pts) => {
    const history = { pm: { [`${CID}|Yes`]: { cid: CID, outcome: "Yes", title: "Will Bitcoin reach $100k?", pts },
      [`${LIVE}|Yes`]: { cid: LIVE, outcome: "Yes", title: "Will Bitcoin reach $120k?", pts: hourlyPts(6, NOW) } } };
    const b = newBook(10_000); b.positions[YES] = pmPos();
    const st = league(b), out = rollPmUniverses(st, buildCatalog({ history, now: NOW }), history, NOW), e = out.entries[0];
    assert.deepEqual(e.d2.book, st.entries[0].d2.book);                                // ni fermeture ni trade inventés
    assert.ok(leagueAssets(out, null).includes(YES));                                  // la position reste suivie
    return { to: e.blueprint.universe[0], why: e.universeRolls?.[0]?.why ?? null };
  };
  const kept = { to: YES, why: null }, old = hourlyPts(6, NOW - 5 * H);                 // cote de 5 h : hors catalogue, pas morte
  assert.deepEqual(roll(old), kept);
  for (const p of [1, 0, 0.99]) assert.deepEqual(roll([...old, [NOW + H, p]]), kept, `futur ${p}`);
  assert.deepEqual(roll([...hourlyPts(6, NOW - H, 0.9), [NOW, 1], [NOW + H, 0.5]]), { to: REP, why: "résolu (cote 1)" });   // le futur ne masque pas la résolution
  assert.deepEqual(roll([...hourlyPts(6, NOW - 30 * H), [NOW + H, 0.5]]), { to: REP, why: "sans cote depuis 30 h" });
  assert.deepEqual(roll([...hourlyPts(6, NOW), [NOW, 1]]), kept);                       // dernier instant ambigu : ni entrée ni remplacement
  assert.deepEqual(roll([[NOW + H, 0.5]]), roll([]));                                   // seulement du futur = aucune cote connue
});

/* ---------------- 4. actif sans nouvelle barre ---------------- */

const ser = (closes, end, kind = null) => ({ t: closes.map((_, k) => end - (closes.length - 1 - k) * H), c: [...closes], h: [...closes], l: [...closes], funding: closes.map(() => 0), xVel: closes.map(() => 1), xBias: closes.map(() => 0), pm: closes.map(() => 0), ...(kind ? { kind } : {}) });
const up = Array.from({ length: 60 }, (_, k) => 100 * 1.004 ** k * (1 + 0.001 * Math.sin(k))), flat = Array.from({ length: 60 }, () => 100);
const BP2 = { name: "M", thesis: "t", universe: ["BTC", "ETH"], side: "long", horizon_hours: 6, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.2 }, exit: { stop_atr: 2, max_hold_hours: 6 } };
const step = (st, series, now) => stepLeagues(st, { series }, { now });
const bookOf = (st) => st.entries[0].d2.book;

test("ligues : une série figée n'ouvre rien quand un autre actif avance l'horloge ; elle reprend avec une barre neuve", () => {
  // BTC figé depuis 10 h sur un signal d'achat, ETH plat et à jour
  let st = step(league(newBook(10_000), BP2), { BTC: ser(up, NOW - 10 * H), ETH: ser(flat, NOW) }, NOW);
  assert.deepEqual(Object.keys(bookOf(st).positions), []); assert.equal(bookOf(st).lastT, NOW);
  st = step(st, { BTC: ser(up, NOW + H), ETH: ser(flat, NOW + H) }, NOW + H);
  assert.deepEqual(Object.keys(bookOf(st).positions), ["BTC"]);
});

test("ligues : position sur une série figée — barre comptée une fois, valorisée au dernier prix, pas de rejeu", () => {
  let st = step(league(newBook(10_000), BP2), { BTC: ser(up, NOW), ETH: ser(flat, NOW) }, NOW);
  const btc = ser([...up, up.at(-1) * 1.004], NOW + H);
  st = step(st, { BTC: btc, ETH: ser(flat, NOW + H) }, NOW + H);
  assert.equal(bookOf(st).positions.BTC.bars, 1); const eq = bookOf(st).equity;
  assert.notEqual(eq, bookOf(st).cash);
  for (const k of [2, 3]) st = step(st, { BTC: btc, ETH: ser(flat, NOW + k * H) }, NOW + k * H);
  assert.equal(bookOf(st).positions.BTC.bars, 1); close(bookOf(st).equity, eq); assert.equal(bookOf(st).curve.length, 4);
  // marché éteint : pas de position éternelle, la durée maximale ferme après 24 h sans barre (jamais avant)
  st = step(st, { BTC: btc, ETH: ser(flat, NOW + 20 * H) }, NOW + 20 * H); assert.ok(bookOf(st).positions.BTC);
  st = step(st, { BTC: btc, ETH: ser(flat, NOW + 26 * H) }, NOW + 26 * H);
  assert.equal(bookOf(st).positions.BTC, undefined); assert.equal(bookOf(st).trades.at(-1).reason, "durée");
});

test("ligues : une cote Polymarket un peu plus ancienne que l'horloge est jouée une fois, pas affamée", () => {
  // le tick rapide a déjà avancé l'horloge à NOW ; la barre PM de NOW − 5 min n'arrive qu'ensuite, à chaque heure
  const odds = Array.from({ length: 60 }, (_, k) => 0.4 + 0.0025 * k), bp = { ...PM_BP, universe: ["ETH", YES], side: "long" };
  let st = step(league(newBook(10_000), bp), { ETH: ser(flat, NOW), [YES]: ser(odds.slice(0, 2), NOW - H - 5 * MIN, "pm") }, NOW);
  assert.equal(bookOf(st).positions[YES], undefined);
  const late = { ETH: ser(flat, NOW + H), [YES]: ser(odds, NOW - 5 * MIN, "pm") };
  st = step(st, late, NOW + H);
  assert.ok(bookOf(st).positions[YES]); assert.equal(bookOf(st).positions[YES].bars, 0);
  st = step(st, { ...late, ETH: ser(flat, NOW + 2 * H) }, NOW + 2 * H);
  assert.equal(bookOf(st).positions[YES].bars, 0);
});

test("carnet hérité sans barT : la barre déjà jouée n'est pas rejouée ; hors live, stepBook n'écrit pas barT", () => {
  const b = { ...newBook(10_000), lastT: NOW };
  const st = step(league(b, BP2), { BTC: ser(up, NOW), ETH: ser(flat, NOW + H) }, NOW + H);
  assert.deepEqual(Object.keys(bookOf(st).positions), []);
  const lab = newBook(10_000); stepBook(lab, BP2, { BTC: ser(up, NOW), ETH: ser(flat, NOW) }, 59, 59 * H);
  assert.ok(lab.positions.BTC); assert.equal("barT" in lab, false);
});

/* ---------------- 5. stop après un gap ---------------- */

test("stop franchi par un gap : exécuté au prix observé, jamais au niveau du stop ; objectif au niveau de l'objectif", () => {
  const P = (dir, over = {}) => ({ dir, qty: 1, entry: 100, fee: 0, stop: dir > 0 ? 95 : 105, tp: dir > 0 ? 110 : 90, bars: 1, t0: NOW - H, equity0: 10_000, ...over });
  const fill = (dir, m) => { const b = newBook(10_000); b.positions.X = P(dir); return checkStops(b, { X: m }, NOW)[0].exit; };
  close(fill(1, 80), 80 * (1 - SIM.slippage)); close(fill(-1, 120), 120 * (1 + SIM.slippage));
  close(fill(1, 95), 95 * (1 - SIM.slippage));
  close(fill(1, 130), 110 * (1 - SIM.slippage));                                       // objectif : pas de gain au-delà
  // barre horaire : un seul prix observé → ce prix ; barre avec un vrai range (labo, bougies) → niveau du stop
  const bar = (h, l, c) => { const b = newBook(10_000), s = ser([...flat, c], NOW); s.h[60] = h; s.l[60] = l; b.positions.BTC = P(1); stepBook(b, BP2, { BTC: s }, 60, NOW); return b.trades[0].exit; };
  close(bar(80, 80, 80), 80 * (1 - SIM.slippage)); close(bar(101, 80, 90), 95 * (1 - SIM.slippage));
});
