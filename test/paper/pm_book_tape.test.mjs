// Collecte prospective des carnets publics Polymarket (lib/paper/pm_book_tape.mjs, contrat docs/contracts/pm_book_tape.md)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketOrder, summarizeBook, selectPmMarkets, selectionOf, updatePmTape, collectPmBooks, refreshPmBookTape, emptyPmTape, PM_TAPE_CFG, PM_TAPE_HIST_COLUMNS } from "../../lib/paper/pm_book_tape.mjs";
import { normalizePmBook } from "../../lib/pm.mjs";
import { FILES, PUBLIC_PAPER_FILES } from "../../lib/paper/store.mjs";

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const H = 3600e3, NOW = Date.UTC(2026, 11, 13, 10, 5);
// carnet brut du CLOB (chaînes, ordre non garanti) → normalisé comme en production
const raw = (bids, asks, t = NOW - 1000) => normalizePmBook({ timestamp: String(t), tick_size: "0.01", min_order_size: "5",
  bids: bids.map(([p, s]) => ({ price: String(p), size: String(s) })), asks: asks.map(([p, s]) => ({ price: String(p), size: String(s) })) });
const YES = raw([[0.60, 50], [0.61, 20]], [[0.63, 100], [0.62, 10]]);
const NO = raw([[0.37, 30], [0.36, 200]], [[0.39, 40], [0.40, 500]]);
const mkt = (cid, vol24, liq = 5000, outcomes = [{ name: "Yes", token: cid + "y" }, { name: "No", token: cid + "n" }]) => ({ cid, q: `Q ${cid}`, slug: cid, end: null, vol24, liq, outcomes });

test("ordre au marché : 10 / 25 / 50 $ à l'achat sur les asks et à la vente sur les bids, carnet trop mince → null", () => {
  const s = summarizeBook(YES);
  assert.deepEqual(s.asks, [[0.62, 10], [0.63, 100]]); assert.deepEqual(s.bids, [[0.61, 20], [0.60, 50]]);   // tri du meilleur au pire
  assert.equal(s.bestBid, 0.61); assert.equal(s.bestAsk, 0.62); near(s.mid, 0.615); near(s.spread, 0.01); assert.equal(s.tick, 0.01); assert.equal(s.minSize, 5);
  // 10 $ : 6,2 $ à 0,62 (10 parts) puis 3,8 $ à 0,63
  const b10 = s.buy["10"], sh = 10 + 3.8 / 0.63;
  assert.equal(b10.full, true); near(b10.shares, sh, 1e-4); near(b10.avgPx, 10 / sh, 1e-5); near(b10.slip, 10 / sh - 0.615, 1e-5);
  assert.ok(s.buy["50"].avgPx > s.buy["25"].avgPx && s.buy["25"].avgPx > b10.avgPx);                         // plus gros, plus cher
  // vente de 25 $ / mid = 40,65 parts : 20 à 0,61 puis 20,65 à 0,60
  const s25 = s.sell["25"], want = 25 / 0.615;
  near(s25.avgPx, (20 * 0.61 + (want - 20) * 0.60) / want, 1e-5); assert.equal(s25.full, true);
  // vente de 50 $ = 81,3 parts > 70 disponibles : non exécutable
  assert.deepEqual([s.sell["50"].avgPx, s.sell["50"].full], [null, false]);
  assert.deepEqual(marketOrder([], 10), { avgPx: null, shares: null, slip: null, full: false });
  assert.equal(marketOrder([[0.5, 10]], 10).full, false);                                                     // 5 $ disponibles seulement
  // horloge et profondeur : bookTs du CLOB (secondes converties), âge vu par le runner, profondeur sur tous les niveaux
  const deep = raw([], Array.from({ length: 15 }, (_, i) => [0.50 + i / 100, 10]), 1797156000);
  const d = summarizeBook(deep, PM_TAPE_CFG, 1797156000 * 1000 + 2500);
  assert.equal(d.bookTs, 1797156000000); assert.equal(d.lagMs, 2500); assert.equal(d.asks.length, 10);
  assert.deepEqual(d.levels, { bid: 0, ask: 15 }); near(d.depthUsd.ask, 10 * (15 * 0.50 + 1.05), 1e-6); assert.equal(d.depthUsd.bid, 0);
  assert.equal(summarizeBook(YES).lagMs, null);                                                              // sans heure de relevé
  assert.equal(summarizeBook(null), null);
  assert.equal(summarizeBook(raw([], [[0.5, 10]])).mid, null);                                                // un côté vide : pas de mid
});

test("sélection : marchés Oui / Non du catalogue, sans doublon, suivis d'abord, puis volume, liquidité ≥ 1 000 $, 12 au plus", () => {
  const cat = { markets: [mkt("a", 10), mkt("b", 500), mkt("b", 500), mkt("t", 9999, 5000, [{ name: "DO KONCA", token: "1" }, { name: "1win", token: "2" }]), mkt("c", 300, 200), mkt("d", 900, 5000, [{ name: "X", token: "1" }, { name: "Y", token: "2" }, { name: "Z", token: "3" }]),
    mkt("e", 100, 5000, [{ name: "Yes", token: "1" }, { name: "No", token: null }]), ...Array.from({ length: 20 }, (_, i) => mkt(`z${i}`, 50 + i))] };
  const sel = selectPmMarkets(cat, { markets: [{ cid: "a" }, { cid: "gone" }] });
  // biais de sélection mesuré : univers, éligibles, retenus, rang et raison de chaque marché
  const S = selectionOf(cat, { markets: [{ cid: "a" }] });
  assert.deepEqual({ ...S.universe, rule: undefined }, { catalogAt: null, catalogRows: 27, catalogMarkets: 26, yesNoEligible: 22, selected: 12, rule: undefined });
  assert.deepEqual(S.why.get("a"), { rank: 1, selectedBy: "suivi" }); assert.deepEqual(S.why.get("b"), { rank: 2, selectedBy: "volume" });
  assert.equal(sel.length, PM_TAPE_CFG.maxMarkets);
  assert.deepEqual(sel.slice(0, 3).map((m) => m.cid), ["a", "b", "z19"]);                                   // suivi, puis par volume
  assert.ok(!sel.some((m) => ["c", "d", "e", "t"].includes(m.cid)));                                          // liquidité, 3 issues, jeton manquant, équipes
  assert.equal(sel.filter((m) => m.cid === "b").length, 1);                                                    // doublon du catalogue
  assert.deepEqual(selectPmMarkets(null), []);
});

test("journal : une ligne par heure UTC et par marché, colonnes du contrat, parité YES + NO, rétention 14 jours", () => {
  const m = mkt("a", 10);
  let t = updatePmTape(null, [{ market: m, yes: YES, no: NO }], { now: NOW, errors: ["x|No : HTTP 500"] });
  assert.equal(t.version, 1); assert.deepEqual(t.budgetsUsd, [10, 25, 50]); assert.deepEqual(t.histColumns, PM_TAPE_HIST_COLUMNS); assert.equal(t.updatedAt, new Date(NOW).toISOString());
  assert.deepEqual(t.errors, ["x|No : HTTP 500"]);
  const e = t.markets[0];
  assert.deepEqual([e.yes, e.no], [{ name: "Yes", token: "ay" }, { name: "No", token: "an" }]);
  assert.equal(e.latest.yes.bookTs, NOW - 1000); near(e.latest.parity.askSum, 1.01); near(e.latest.parity.bidSum, 0.98);
  const row = e.hist[0], col = (k) => row[PM_TAPE_HIST_COLUMNS.indexOf(k)];
  assert.equal(row.length, PM_TAPE_HIST_COLUMNS.length); assert.equal(col("t"), Math.floor(NOW / H) * 3600);
  assert.deepEqual([col("yesBid"), col("yesAsk"), col("noBid"), col("noAsk")], [0.61, 0.62, 0.37, 0.39]);
  assert.equal(col("yesBuy10"), e.latest.yes.buy["10"].avgPx); assert.equal(col("noSell50"), e.latest.no.sell["50"].avgPx); assert.equal(col("yesSell50"), null);
  // second relevé dans la même heure : remplace ; heure suivante : ajoute
  t = updatePmTape(t, [{ market: m, yes: YES, no: NO }], { now: NOW + 20 * 60e3 });
  assert.equal(t.markets[0].hist.length, 1);
  t = updatePmTape(t, [{ market: m, yes: YES, no: null }], { now: NOW + H });
  assert.equal(t.markets[0].hist.length, 2); assert.equal(t.markets[0].latest.no, null); assert.equal(t.markets[0].latest.parity.askSum, null);
  // marché sans aucun carnet ce cycle : pas de ligne ; ancien marché au-delà de 14 jours : purgé
  t = updatePmTape(t, [{ market: mkt("b", 5), yes: null, no: null }], { now: NOW + 2 * H });
  assert.deepEqual(t.markets.map((x) => x.cid), ["a"]);
  t = updatePmTape(t, [{ market: mkt("b", 5), yes: YES, no: NO }], { now: NOW + 15 * 24 * H });
  assert.deepEqual(t.markets.map((x) => x.cid), ["b"]);
  // l'objet précédent n'est pas modifié ; un journal d'une autre version repart de zéro
  const before = JSON.stringify(t); updatePmTape(t, [{ market: m, yes: YES, no: NO }], { now: NOW + 16 * 24 * H }); assert.equal(JSON.stringify(t), before);
  assert.deepEqual(updatePmTape({ version: 9, markets: [{ cid: "old", hist: [[1]] }] }, [], { now: NOW }).markets, []);
  assert.deepEqual(emptyPmTape().markets, []);
});

test("collecte : YES et NO du même marché, concurrence bornée, erreurs gardées sans perdre l'autre issue", async () => {
  const calls = []; let live = 0, peak = 0;
  const fetchBook = async (token) => { calls.push(token); live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 2)); live--;
    if (token === "bn") throw new Error("HTTP 404\ndétail"); return token.endsWith("y") ? YES : NO; };
  const markets = ["a", "b", "c"].map((c) => mkt(c, 1));
  const { snaps, errors } = await collectPmBooks(markets, fetchBook);
  assert.deepEqual(calls.sort(), ["an", "ay", "bn", "by", "cn", "cy"]); assert.ok(peak <= PM_TAPE_CFG.concurrency);
  assert.deepEqual(errors, ["b|No : HTTP 404"]);
  assert.equal(snaps[1].yes, YES); assert.equal(snaps[1].no, null); assert.equal(snaps[0].no, NO);
  const r = await refreshPmBookTape(null, { at: "2026-12-13T10:00:00Z", markets }, fetchBook, { now: NOW });
  assert.equal(r.tape.markets.length, 3); assert.equal(r.tape.universe.selected, 3); assert.equal(r.tape.universe.catalogAt, "2026-12-13T10:00:00Z");
  assert.deepEqual([r.tape.markets[0].rank, r.tape.markets[0].selectedBy], [1, "volume"]);
  assert.equal(r.tape.markets[0].latest.yes.minSize, 5); assert.equal(r.tape.markets[0].latest.yes.lagMs, 1000); assert.match(r.error, /1 lecture\(s\) en échec/);
  assert.deepEqual(await refreshPmBookTape(null, { markets: [] }, fetchBook, { now: NOW }), { tape: null, error: "carnets Polymarket : aucun marché binaire dans le catalogue" });
});

test("intégration : fichier publié par le snapshot, écrit par le cycle horaire, en lecture seule (aucun ordre, aucune clé)", () => {
  assert.equal(FILES.pmBookTape, "pm_book_tape.json"); assert.ok(PUBLIC_PAPER_FILES.includes("pm_book_tape.json"));
  const paper = readFileSync("scripts/paper.mjs", "utf8"), src = readFileSync("lib/paper/pm_book_tape.mjs", "utf8");
  assert.match(paper, /refreshPmBookTape\(await store\.readJson\(FILES\.pmBookTape\)[^\n]*pmCatalog, fetchBook/);
  assert.match(paper, /store\.writeJson\(FILES\.pmBookTape, pmBookTape/);
  assert.doesNotMatch(src, /process\.env|\bfetch\(|"POST"|apiKey|import .*(league_engine|verdict)/);   // pas de réseau direct, pas de clé, rien de la règle D3
  assert.match(readFileSync("docs/contracts/pm_book_tape.md", "utf8"), /paper\/pm_book_tape\.json/);
});
