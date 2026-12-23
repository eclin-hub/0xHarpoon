// Ingestion des cotes Polymarket (23/12/2026) : frontières 0 / 1, conflits au même instant, futur, réhorodatage, agrégats
// périmés. Aucun réseau. Chaque cas reprend une panne de la version d'avant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { updatePmHistory, ingestCatalog, backfillPmHistory } from "../../lib/paper/pm_history.mjs";
import { buildPmCatalog, gammaBoundary } from "../../lib/paper/pm_catalog.mjs";
import { updateHistory, snapshotQuotes, movedMarkets, detectLeadLag } from "../../lib/paper/cross.mjs";
import { causalQuotes, hourlyCausal, quoteState, lastValue, explicitPayout, staleHeld } from "../../lib/paper/quotes.mjs";
import { crowdedMarkets, normalizePriceHistory, normalizeResolution } from "../../lib/pm.mjs";
import { pmByTopic } from "../../lib/sentiment.mjs";
import { thresholdMarkets } from "../../lib/paper/cross_venue.mjs";
import { pmMoverCandidates } from "../../lib/paper/border.mjs";
import { gatherPm } from "../../lib/paper/candidates.mjs";
import { emptyScores } from "../../lib/paper/scorer.mjs";

const NOW = Date.UTC(2026, 11, 23, 12, 45), H = 3600e3, MIN = 60e3, CID = "0x" + "5".repeat(64);
const YES = `${CID}|Yes`, NO = `${CID}|No`, T = "Will Bitcoin reach $100,000?";
const e = (pts, outcome = "Yes") => ({ cid: CID, outcome, title: T, coin: "BTC", view: outcome === "Yes" ? 1 : -1, token: `tok-${outcome}`, pts });
const h = (pts) => ({ pm: { [YES]: e(pts) } }), PAST = [[NOW - H, 0.4]];
const state = (ph, k = `PM:${YES}`, o) => quoteState(ph, k, NOW, o);

test("frontière 0 / 1 : gardée, jamais exécutable, et la cote d'avant ne ressuscite pas (ni par l'issue opposée)", () => {
  for (const p of [0, 1]) {
    const ph = updatePmHistory(h(PAST), h([[NOW, p]]), { now: NOW });
    assert.deepEqual(ph.pm[YES].pts, [[NOW - H, 0.4], [NOW, p]]);
    assert.deepEqual(state(ph), { t: NOW, p, halted: true });
    assert.deepEqual(state(ph, `PM:${NO}`), { t: NOW, p: 1 - p, halted: true });
    const both = { pm: { ...ph.pm, [NO]: e([[NOW - H, 0.6]], "No") } };
    assert.equal(state(both).halted, true); assert.equal(state(both, `PM:${NO}`).halted, true);
    // une cote plus ancienne arrivée ensuite ne change rien ; une cote postérieure, elle, rouvre le marché
    assert.equal(state(updatePmHistory(ph, h([[NOW - 30 * MIN, 0.4]]), { now: NOW })).halted, true);
    assert.deepEqual(quoteState(updatePmHistory(ph, h([[NOW + H, 0.35]]), { now: NOW + H }), `PM:${YES}`, NOW + H), { t: NOW + H, p: 0.35, halted: false });
  }
  // valorisation prudente : 0 fait foi à la baisse, 1 n'est pas un gain
  assert.equal(lastValue(h([...PAST, [NOW, 0]]), `PM:${YES}`, NOW), 0); assert.equal(lastValue(h([...PAST, [NOW, 1]]), `PM:${YES}`, NOW), 0.4);
});

test("hors de [0, 1], absent ou non numérique : pas un relevé", () => {
  const ph = updatePmHistory(h(PAST), h([[NOW, 1.00005], [NOW, -0.1], [NOW, NaN], [NOW, "0.5"], [NOW, undefined]]), { now: NOW });
  assert.deepEqual(ph.pm[YES].pts, PAST);
  assert.deepEqual(normalizePriceHistory({ history: [{ t: 1764417600, p: null }, { t: 1764417600, p: "" }, { p: 0.4 }, { t: 1764421200, p: "0" }] }), [[1764421200000, 0]]);
});

test("deux prix au même instant : ambigu dans tous les ordres, y compris si le conflit arrive sur deux cycles ; répétition : une cote", () => {
  for (const c of [[0.3, 0.7], [0.7, 0.3], [0.3, 0.7, 0.3]]) {
    const pts = c.map((p) => [NOW, p]), ph = updatePmHistory(h(PAST), h(pts), { now: NOW });
    assert.deepEqual(ph.pm[YES].pts.at(-1), [NOW, null]); assert.equal(state(ph).halted, true);
    let step = h(PAST); for (const x of pts) step = updatePmHistory(step, h([x]), { now: NOW });
    assert.deepEqual(step.pm, ph.pm);
    assert.deepEqual(JSON.parse(JSON.stringify(ph)).pm[YES].pts, ph.pm[YES].pts);              // survit à l'écriture JSON
  }
  assert.deepEqual(updatePmHistory(null, h([[NOW, 0.4], [NOW, 0.4]]), { now: NOW }).pm[YES].pts, [[NOW, 0.4]]);
});

test("une cote par heure : la plus récente par date, pas la dernière arrivée ; résultat indépendant de l'ordre", () => {
  const pts = [[NOW - 5 * MIN, 0.6], [NOW - 20 * MIN, 0.4], [NOW - H, 0.5], [NOW - 40 * MIN, 0.45]], want = [[NOW - H, 0.5], [NOW - 5 * MIN, 0.6]];
  for (const x of [pts, [...pts].reverse(), [pts[2], pts[0], pts[3], pts[1]]]) assert.deepEqual(hourlyCausal(x, NOW), want);
});

test("futur : écarté de l'historique, du catalogue et du CLOB avant toute agrégation horaire", async () => {
  const f = [NOW + 5 * MIN, 0.9];                                                               // même heure pleine que NOW
  assert.deepEqual(updatePmHistory(h(PAST), h([[NOW, 0.42], f]), { now: NOW }).pm[YES].pts, [[NOW - H, 0.4], [NOW, 0.42]]);
  const cat = (at, price) => ({ at: new Date(at).toISOString(), markets: [{ cid: CID, q: T, outcomes: [{ name: "Yes", price }] }] });
  assert.equal(ingestCatalog(h(PAST), cat(NOW + MIN, 0.9), { now: NOW }).updated, 0);
  assert.equal(ingestCatalog(h(PAST), cat(NOW, 0.55), { now: NOW }).ph.pm[YES].pts.at(-1)[1], 0.55);
  const bf = await backfillPmHistory(h(PAST), async () => [[NOW - 2 * H, 0.38], f], { now: NOW });
  assert.deepEqual(bf.ph.pm[YES].pts, [[NOW - 2 * H, 0.38], [NOW - H, 0.4]]);
  assert.equal((await backfillPmHistory(h(PAST), async () => [f], { now: NOW })).filled.length, 0);
});

test("catalogue gamma : 0 / 1 conservés à part des marchés publiés ; un prix manquant n'est pas un zéro", () => {
  const g = (px, id = CID) => ({ id: "1", conditionId: id, question: T, outcomes: '["Yes","No"]', outcomePrices: px, clobTokenIds: '["a","b"]' });
  const c = buildPmCatalog([g('["0","1"]'), g('["0.4","0.6"]', "0x" + "6".repeat(64))], { now: NOW });
  assert.equal(c.markets.length, 1); assert.deepEqual(c.boundaries, [{ cid: CID, q: T, outcomes: [{ name: "Yes", price: 0, token: "a" }, { name: "No", price: 1, token: "b" }] }]);
  const ph = ingestCatalog(h(PAST), c, { now: NOW }).ph;
  assert.deepEqual([state(ph).p, state(ph, `PM:${NO}`).p, state(ph).halted], [0, 1, true]);
  for (const px of ['["",null]', "[]", '["x","y"]', '["0.4","0.6"]']) assert.equal(gammaBoundary(g(px)), null, px);
});

const w = (addr, price, at, over = {}) => ({ addr, at, positions: [{ cid: CID, outcome: "Yes", title: T, topic: "BTC", view: 1, price, value: 2000, avg: price, token: "t", category: "crypto", ...over }] });

test("relevé des baleines : heure du portefeuille gardée, périmé et futur exclus, la plus fraîche gagne, égalité en conflit = ambigu", () => {
  const pts = (pm, at) => updateHistory(null, { at, pm }, { BTC: { mark: 1 } }, NOW).pm[YES]?.pts;
  assert.equal(pts([w("a", 0.9, NOW - 5 * H, {})]), undefined);
  assert.deepEqual(pts([w("a", 0.9, NOW - 5 * H), w("b", 0.4, NOW - 10 * MIN)]), [[NOW - 10 * MIN, 0.4]]);
  assert.deepEqual(pts([w("a", 0.41, NOW - 5 * MIN), w("b", 0.4, NOW - 10 * MIN)]), [[NOW - 5 * MIN, 0.41]]);
  assert.deepEqual(pts([w("a", 0.3, NOW), w("b", 0.7, NOW)]), [[NOW, null]]);
  assert.equal(pts([w("a", 0.9, NOW + MIN)]), undefined);
  assert.equal(pts([w("a", 0.9, null)]), undefined); assert.deepEqual(pts([w("a", 0.9, null)], NOW - MIN), [[NOW - MIN, 0.9]]);   // heure du relevé entier
  assert.equal(pts([{ ...w("a", 0.9, null), stale: true }], NOW), undefined);
  assert.equal(snapshotQuotes({ pm: [w("a", 0, NOW, { noPrice: true })] }, NOW).size, 0);
});

test("décalage cote → actif : prix mark du cycle qui a lu la cote ; une frontière n'est pas un mouvement", () => {
  let x = updateHistory(null, { pm: [w("a", 0.4, NOW - 100 * MIN)] }, { BTC: { mark: 100 } }, NOW - 90 * MIN);
  const y = updateHistory(x, { pm: [w("a", 0.55, NOW - 10 * MIN)] }, { BTC: { mark: 110 } }, NOW);
  assert.match(detectLeadLag(y, { BTC: { atrPct: 0.04 } }, NOW).rejected[0].reason, /déjà réactif/);   // 100 → 110, pas 100 → 100
  x = updateHistory(x, { pm: [w("a", 1, NOW - 10 * MIN)] }, { BTC: { mark: 100 } }, NOW);
  assert.equal(movedMarkets(x, NOW).length, 0);
});

test("agrégats : portefeuilles périmés hors du quorum, des montants, du sentiment et des candidats", () => {
  const old = [w("o1", 0.9, NOW - 5 * H), w("o2", 0.9, NOW - 5 * H)], fresh = [w("f1", 0.4, NOW), w("f2", 0.4, NOW), w("f3", 0.4, NOW)];
  assert.equal(crowdedMarkets([...old, fresh[0]], 3, NOW).length, 0);
  const [c] = crowdedMarkets([...old, ...fresh], 3, NOW);
  assert.deepEqual([c.whales, c.total, c.outcomes[0].price], [3, 6000, 0.4]);
  assert.equal(pmByTopic([...old, ...fresh], NOW).BTC.bullN, 6000);
  const g = gatherPm({ pm: [...fresh, ...old], events: [], at: NOW }, emptyScores(NOW), NOW), all = [...(g.all || []), ...g.pass];
  for (const x of all) { assert.equal(x.price, 0.4); assert.ok([...x.holders, ...x.excluded].every((q) => q.addr.startsWith("f"))); }
});

test("lecteurs de l'historique : aucun signal sur un marché dont le dernier relevé est une frontière ou un conflit", () => {
  const up = [[NOW - 3 * H, 0.3], [NOW - 2 * H, 0.35], [NOW - H, 0.5]], row = { cid: CID, q: T, liq: 1e5, vol24: 1e5, end: null, outcomes: [{ name: "Yes", price: 0.5, token: "a" }] };
  const movers = (pts) => pmMoverCandidates(h(pts), { pmCatalog: { markets: [row] }, now: NOW }).candidates.length;
  const thr = (pts) => thresholdMarkets({ pmHistory: h(pts), now: NOW });
  assert.equal(movers(up), 1); assert.equal(thr(up).length, 1); assert.equal(thr(up)[0].yes.price, 0.5);
  for (const p of [0, 1, null]) { assert.equal(movers([...up, [NOW, p]]), 0); assert.equal(thr([...up, [NOW, p]]).length, 0); }
  assert.deepEqual(causalQuotes([...up, [NOW, null]], NOW).last, [NOW, null]);
});

test("règlement : seule une résolution explicite, fermée, à gagnant unique et du bon marché vaut paiement", () => {
  const raw = (over = {}) => normalizeResolution({ condition_id: CID, closed: true, tokens: [{ token_id: "a", outcome: "Yes", price: 1, winner: true }, { token_id: "b", outcome: "No", price: 0, winner: false }], ...over });
  assert.equal(explicitPayout(raw(), `PM:${YES}`), 1); assert.equal(explicitPayout(raw(), `PM:${NO}`), 0); assert.equal(explicitPayout(raw(), `PM:${CID}|¬Yes`), 0);
  const none = [{ token_id: "a", outcome: "Yes", price: 1, winner: false }, { token_id: "b", outcome: "No", price: 0, winner: false }];
  for (const r of [null, {}, raw({ closed: false }), raw({ tokens: none }), raw({ condition_id: "0xautre" }), raw({ tokens: none.map((t) => ({ ...t, winner: true })) })]) assert.equal(explicitPayout(r, `PM:${YES}`), null);
  assert.equal(explicitPayout(raw(), `PM:${CID}|Maybe`), null);
});

test("issues tenues sans cote récente : relues au CLOB en premier, même avec un long historique", async () => {
  const long = Array.from({ length: 60 }, (_, i) => [NOW - (65 - i) * H, 0.5]), books = [{ positions: { [`PM:${YES}`]: {}, BTC: {} } }];
  assert.deepEqual(staleHeld(books, h(long), NOW), [`PM:${YES}`]); assert.deepEqual(staleHeld(books, h(PAST), NOW), []);
  assert.deepEqual(staleHeld(books, h([...PAST, [NOW, 1]]), NOW), [`PM:${YES}`]);
  const bf = await backfillPmHistory(h(long), async () => [[NOW - MIN, 0]], { keys: [], held: [`PM:${YES}`], now: NOW });
  assert.equal(state(bf.ph).halted, true);
});
