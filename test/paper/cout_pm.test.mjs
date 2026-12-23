// Coût d'exécution Polymarket v3 (06/12/2026) : estimateur de spread de Roll, spread effectif (L2 observé > Roll > tick),
// demi-spread payé à l'entrée et à la sortie dans le moteur unique (D1 synthétique, D2/D3 live), refus des contrats minces
// (book.thin) sans jamais bloquer une sortie, spread observé en live (catalogue gamma, carnets CLOB, pm_history), et
// non-régression au bit près des stratégies Hyperliquid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rollSpread, rollSpreadSeries, pmSpread, pmExecPx, pmTick, ROLL } from "../../lib/math/microstructure.mjs";
import { newBook, stepBook, checkStops, pmSpreadAt, mirrorSeries, SIM } from "../../lib/paper/blueprint_eval.mjs";
import { generateScenario, runProtocol35, PM_SPREAD, rng } from "../../lib/paper/synthetic_market.mjs";
import { inferFamily } from "../../lib/paper/blueprint.mjs";
import { QUANT_VAULT_TEAMS } from "../../lib/paper/quant_vault.mjs";
import { updateLiveMarket, recalibrateD1, admitBlueprints, emptyLeagues, LEAGUE } from "../../lib/paper/league_engine.mjs";
import { updatePmHistory, ingestCatalog, ingestBooks } from "../../lib/paper/pm_history.mjs";
import { gammaSpread, normalizeGammaRow } from "../../lib/paper/pm_catalog.mjs";

const NOW = Date.UTC(2026, 11, 6, 12), H = 3600e3;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const KEY = "PM:0x" + "ab".repeat(32) + "|Yes";
const pmSeries = (closes, spread = null) => ({ kind: "pm", t: closes.map((_, k) => NOW + k * H), c: [...closes], h: [...closes], l: [...closes], funding: closes.map(() => 0),
  xVel: closes.map(() => 1), xBias: closes.map(() => 0), pm: closes.map(() => 0), ...(spread ? { spread } : {}) });
const BP = { name: "Dérive des cotes", thesis: "t", universe: [KEY], side: "long", horizon_hours: 72,
  blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.2 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 72 } };
const up = Array.from({ length: 61 }, (_, k) => Math.round((0.4 + (0.15 * k) / 60) * 1000) / 1000);   // 0,40 → 0,55

// cote observée = mid (marche aléatoire lente) + rebond bid-ask aléatoire ±s/2 : le modèle même de Roll (cov = −s²/4)
function bounce(n, s, seed = 7) {
  const R = rng(seed), out = [];
  let m = 0.5;
  for (let k = 0; k < n; k++) { m = Math.min(0.9, Math.max(0.1, m + 0.001 * R.n())); out.push(m + (R.u() < 0.5 ? -s / 2 : s / 2)); }
  return out;
}

test("Roll : retrouve le spread d'un rebond bid-ask aléatoire, nul sur une tendance, null faute de points", () => {
  const px = bounce(4001, 0.04);
  const r = rollSpread(px, { window: 4000, minObs: 24 });
  assert.ok(Math.abs(r.spread - 0.04) < 0.004, String(r.spread)); assert.ok(r.cov < 0); assert.equal(r.n, 3999);
  // fenêtre par défaut (48 variations, 47 paires) : même ordre de grandeur
  assert.equal(ROLL.window, 48); assert.equal(rollSpread(px).n, 47); assert.ok(rollSpread(px).spread > 0.02 && rollSpread(px).spread < 0.06);
  // tendance pure (aucun rebond) : covariance ≥ 0 → 0, jamais une racine d'un négatif
  assert.equal(rollSpread(Array.from({ length: 61 }, (_, k) => 0.4 + 0.0001 * k * k)).spread, 0);   // tendance qui accélère : cov > 0
  assert.ok(rollSpread(up).spread < 0.002);                                                          // arrondis au millième seulement
  assert.equal(rollSpread(up.slice(0, 20)), null);                       // moins de 24 paires
  assert.equal(rollSpread([]), null); assert.equal(rollSpread(null), null);
  // cotes hors de ]0, 1[ ignorées (les paires qui les touchent sont retirées)
  const bad = [...bounce(60, 0.02)]; bad[30] = 1.4; bad[31] = NaN;
  const rb = rollSpread(bad);
  assert.ok(rb && rb.n < 47 && Number.isFinite(rb.spread));
  // série glissante = rollSpread sur le préfixe, barre par barre
  const ser = rollSpreadSeries(px.slice(0, 120));
  assert.equal(ser.length, 120); assert.equal(ser[20], null);
  for (const i of [24, 48, 49, 77, 119]) assert.equal(ser[i], rollSpread(px.slice(0, i + 1))?.spread ?? null);
});

test("spread effectif : L2 observé > Roll > un tick ; tick 0,1 point aux extrêmes ; plafond ; exécution bornée dans [0,01 ; 0,99]", () => {
  assert.deepEqual(pmSpread({ l2: 0.03, roll: 0.05, p: 0.5 }), { spread: 0.03, source: "l2" });
  assert.deepEqual(pmSpread({ l2: null, roll: 0.05, p: 0.5 }), { spread: 0.05, source: "roll" });
  assert.deepEqual(pmSpread({ l2: 0, roll: 0.004, p: 0.5 }), { spread: 0.01, source: "floor" });   // Roll sous le tick : plancher
  assert.deepEqual(pmSpread({ roll: 0, p: 0.02 }), { spread: 0.001, source: "floor" });             // cote extrême : tick 0,001
  assert.equal(pmSpread({ l2: 0.3, p: 0.5 }).spread, 0.1);                                          // plafond
  assert.equal(pmSpread({ roll: 0.09, p: 0.0005 }).spread, 0.001);                                  // borne 2·min(p, 1 − p), au moins un tick
  close(pmSpread({ roll: 0.09, p: 0.98 }).spread, 0.04); close(pmSpread({ l2: 0.05, p: 0.02 }).spread, 0.04);
  assert.equal(pmTick(0.5), 0.01); assert.equal(pmTick(0.97), 0.001);
  close(pmExecPx(0.4, 1, 0.04), 0.42); close(pmExecPx(0.4, -1, 0.04), 0.38);
  close(pmExecPx(0.98, 1, 0.06), 0.99); close(pmExecPx(0.02, -1, 0.06), 0.01);                      // bornes
  close(pmExecPx(0.995, 1, 0.04), 0.995); close(pmExecPx(0.005, -1, 0.04), 0.005);                  // déjà au-delà : jamais meilleur que le mid
});

test("moteur : entrée au mid + s/2, sortie au mid − s/2, sans frais ; spread L2 de la série prioritaire sur Roll", () => {
  const spread = up.map(() => 0.03);
  const market = { [KEY]: pmSeries([...up, 0.56, 0.3], [...spread, 0.04, 0.05]) }, b = newBook(10_000);
  close(pmSpreadAt(market[KEY], 60).spread, 0.03); assert.equal(pmSpreadAt(market[KEY], 60).source, "l2");
  stepBook(b, BP, market, () => 60, market[KEY].t[60], SIM);
  const pos = b.positions[KEY];
  close(pos.entry, 0.55 + 0.015); assert.equal(pos.fee, 0); assert.equal(pos.spr, 0.03);
  close(b.cash, 10_000);                                                                            // pas de frais Polymarket
  stepBook(b, BP, market, () => 61, market[KEY].t[61], SIM);
  assert.equal(b.positions[KEY].spr, 0.04);                                                         // spread du moment suivi
  stepBook(b, BP, market, () => 62, market[KEY].t[62], SIM);                                        // 0,30 : stop touché
  const tr = b.trades.at(-1);
  assert.equal(tr.reason, "stop"); close(tr.exit, 0.3 - 0.05 / 2);                                  // gap sous le stop : cote observée, moins le demi-spread de la barre
  close(tr.pnl, pos.qty * (tr.exit - pos.entry));
  // sans spread observé : Roll, au moins un tick (cote lisse → 1 tick)
  const m2 = { [KEY]: pmSeries(up) }, b2 = newBook(10_000);
  stepBook(b2, BP, m2, () => 60, NOW, SIM);
  close(b2.positions[KEY].entry, 0.555); assert.equal(pmSpreadAt(m2[KEY], 60).source, "floor");
  // l'issue complémentaire construite par miroir garde le spread (le carnet du « Non » est celui du « Oui »)
  assert.deepEqual(mirrorSeries(pmSeries([0.2, 0.3], [0.02, 0.03])).spread, [0.02, 0.03]);
});

test("contrat mince : ouverture refusée au-delà de 4 points (book.thin), mais une position ouverte sort toujours, même spread élargi", () => {
  assert.equal(SIM.pmMaxSpread, 0.04);
  // 4 points pile : ouverture admise ; 5 points : refusée
  const edge = (sp) => { const bk = newBook(10_000); stepBook(bk, BP, { [KEY]: pmSeries(up, up.map(() => sp)) }, () => 60, NOW, SIM); return [!!bk.positions[KEY], bk.thin ?? 0]; };
  assert.deepEqual(edge(0.04), [true, 0]); assert.deepEqual(edge(0.05), [false, 1]);
  const wide = { [KEY]: pmSeries(up, up.map(() => 0.08)) }, b = newBook(10_000);
  stepBook(b, BP, wide, () => 60, NOW, SIM);
  assert.equal(b.positions[KEY], undefined); assert.equal(b.thin, 1); assert.equal(b.trades.length, 0);
  // position ouverte à 2 points ; crise : le spread passe à 9 points, la cote chute → sortie au stop, pas de blocage
  const sp = [...up.map(() => 0.02), 0.09, 0.09], mk = { [KEY]: pmSeries([...up, 0.55, 0.2], sp) }, b2 = newBook(10_000);
  stepBook(b2, BP, mk, () => 60, NOW, SIM);
  assert.ok(b2.positions[KEY]);
  stepBook(b2, BP, mk, () => 61, NOW + H, SIM);                                                       // spread 9 points, rien ne coupe
  assert.ok(b2.positions[KEY]); assert.equal(b2.thin ?? 0, 0); assert.equal(b2.positions[KEY].spr, 0.09);
  stepBook(b2, BP, mk, () => 62, NOW + 2 * H, SIM);
  assert.equal(b2.positions[KEY], undefined); assert.equal(b2.trades.at(-1).reason, "stop");
  close(b2.trades.at(-1).exit, 0.2 - 0.045);                                                          // cote observée (0,20), sous le stop
  // sortie sur signal contraire avec un spread au plafond : jamais refusée non plus
  const down = [...up, ...Array.from({ length: 15 }, (_, k) => 0.55 - 0.004 * (k + 1))], mk3 = { [KEY]: pmSeries(down, down.map((_, i) => (i <= 60 ? 0.02 : 0.1))) }, b3 = newBook(10_000);
  stepBook(b3, BP, mk3, () => 60, NOW, SIM);
  for (let i = 61; i < down.length && b3.positions[KEY]; i++) stepBook(b3, BP, mk3, () => i, NOW + (i - 60) * H, SIM);
  assert.equal(b3.positions[KEY], undefined); assert.equal(b3.trades.at(-1).reason, "signal contraire"); assert.equal(b3.thin ?? 0, 0);
  // tick rapide : cote observée (0,30, déjà sous le stop de 0,34) moins le demi-spread au dernier spread connu de la position
  const b4 = newBook(10_000); b4.positions[KEY] = { dir: 1, qty: 100, entry: 0.5, fee: 0, stop: 0.34, tp: null, bars: 1, t0: NOW, equity0: 10_000, pm: true, spr: 0.04 };
  close(checkStops(b4, { [KEY]: 0.3 }, NOW)[0].exit, 0.28);
});

test("D1 synthétique : spread de PMPROXY à part (1 à 4 points, plus large en crise), autres séries inchangées", () => {
  const sc = generateScenario(1000, { assets: ["BTC", "PMPROXY"] }), s = sc.series.PMPROXY;
  assert.equal(s.spread.length, s.c.length);
  assert.ok(s.spread.every((x) => x >= 0.001 && x <= PM_SPREAD.max));
  const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], by = (g) => s.spread.filter((_, i) => sc.regimes[i] === g);
  assert.ok(med(s.spread) >= 0.01 && med(s.spread) <= 0.04, String(med(s.spread)));
  assert.ok(med(by("crisis")) > med(by("range")));
  assert.equal(sc.series.BTC.spread, undefined);
  // empreintes figées avant le coût v3 : BTC, ETH et la cote de PMPROXY (hors spread) identiques au bit près
  const sc1 = generateScenario(1, { assets: ["BTC", "ETH", "PMPROXY"] }), sha = (o) => createHash("sha1").update(JSON.stringify(o)).digest("hex");
  const { spread, ...pmRest } = sc1.series.PMPROXY;
  assert.ok(spread.length === 500);
  assert.equal(sha(sc1.series.BTC), "c9444f0483f39840d7d0b280dc4225ae6202f41b");
  assert.equal(sha(sc1.series.ETH), "0c2b207c4a866b8d640be062011e30e29b027556");
  assert.equal(sha(pmRest), "567bf637b2e712899eac457676e556204ba0725d");
});

test("non-régression Hyperliquid : protocole 35 graines identique au bit près à l'avant coût v3", () => {
  // valeurs relevées le 06/12/2026 sur le moteur d'avant (coût relatif 3 points de base + frais Hyperliquid partout)
  const GOLD = {
    "Kalman · Tendance lissée": [0.841389618735434, 1851, 0.14132163173484946],
    "Contagion · Lead-lag Polymarket": [0.9646018653680588, 8389, 0.12195750094122437],   // perps menés par la cote PM : coût perp inchangé
    "LevyPathLeadLag · Aire de Lévy L2": [1.361839573103919, 2996, 0.05460900630337795],
  };
  for (const [name, [pf, trades, dd]] of Object.entries(GOLD)) {
    const bp = QUANT_VAULT_TEAMS.find((t) => t.bp.name === name).bp, p = runProtocol35({ ...bp, family: inferFamily(bp) });
    assert.equal(p.oosPooled.profitFactor, pf, name); assert.equal(p.oosPooled.trades, trades, name); assert.equal(p.maxDrawdown, dd, name);
  }
});

test("live : spread du catalogue gamma et des carnets CLOB versé dans pm_history (spr), aligné sur les barres des ligues", () => {
  assert.equal(gammaSpread({ spread: "0.02" }), 0.02);
  assert.equal(gammaSpread({ bestBid: 0.41, bestAsk: 0.44 }), 0.03);
  assert.equal(gammaSpread({ bestBid: 0.44, bestAsk: 0.41 }), null); assert.equal(gammaSpread({}), null);
  const row = normalizeGammaRow({ id: 1, conditionId: "0x" + "ab".repeat(32), question: "Q ?", outcomes: '["Yes","No"]', outcomePrices: '["0.4","0.6"]', clobTokenIds: '["11","22"]', spread: 0.03 });
  assert.equal(row.spread, 0.03);
  const cid = "0x" + "ab".repeat(32), t0 = NOW - 10 * H;
  let ph = updatePmHistory(null, { pm: { [`${cid}|Yes`]: { cid, outcome: "Yes", token: "11", pts: Array.from({ length: 10 }, (_, k) => [t0 + k * H, 0.4]) } } }, { now: NOW - H });
  // catalogue : spread versé aux deux issues ; carnet CLOB du « Oui » : prime sur le catalogue pour la même heure
  ph = ingestCatalog(ph, { at: new Date(NOW - 0.5 * H).toISOString(), markets: [{ ...row }] }, { now: NOW - 0.4 * H }).ph;
  assert.deepEqual(ph.pm[`${cid}|Yes`].spr.map(([, s]) => s), [0.03]); assert.deepEqual(ph.pm[`${cid}|No`].spr.map(([, s]) => s), [0.03]);
  const ib = ingestBooks(ph, { 11: { bids: [[0.39, 100]], asks: [[0.41, 50]] } }, { now: NOW - 0.3 * H });
  assert.equal(ib.updated, 1); assert.deepEqual(ib.ph.pm[`${cid}|Yes`].spr.map(([, s]) => s), [0.02]);
  ph = ib.ph;
  // updatePmHistory (cycle suivant, market_history) garde spr ; purgé au-delà de 14 jours comme les cotes
  ph = updatePmHistory(ph, { pm: { [`${cid}|Yes`]: { cid, outcome: "Yes", pts: [[NOW, 0.41]] } } }, { now: NOW });
  assert.deepEqual(ph.pm[`${cid}|Yes`].spr.map(([, s]) => s), [0.02]);
  assert.equal(updatePmHistory(ph, { pm: {} }, { now: NOW + 15 * 24 * H }).pm[`${cid}|Yes`], undefined);
  // série de ligue : spread observé (moins de 2 h) aligné, null ailleurs → Roll / tick dans le moteur
  const live = updateLiveMarket({ series: {} }, { history: ph, assets: [`PM:${cid}|Yes`], now: NOW });
  const s = live.series[`PM:${cid}|Yes`];
  assert.equal(s.spread.length, s.c.length); assert.equal(s.spread.at(-1), 0.02); assert.equal(s.spread[0], null);
  assert.equal(pmSpreadAt(s, s.c.length - 1).source, "l2");
});

test("ligue : calibrationV 3, note du nouveau coût, livres D2/D3 conservés ; pas de requalification sur des statistiques périmées", () => {
  assert.equal(LEAGUE.d1.calibrationV, 3); assert.equal(LEAGUE.d1.pmCostV, 3);
  assert.match(LEAGUE.d1.calibrationNotes[3], /Livres D2\/D3 conservés/); assert.match(LEAGUE.d1.calibrationNotes[3], /Roll/); assert.match(LEAGUE.d1.calibrationNotes[3], /au-delà de 4 points/);
  const ok = { trades: 71, profitFactor: 1.155, maxDrawdown: 0.009, stressSurvivalRate: 1 }, at = new Date(NOW - 72 * H).toISOString();
  const out = (id, universe, extra = {}) => ({ id, name: id, gen: "Gen-1", family: "mean_reversion", blueprint: { ...BP, universe }, division: "OUT", outAt: at, outReason: "D1 : PF 1.155 < 1.25",
    d1: { ...ok, at }, d1Stats: { ...ok, evaluatedAt: at }, ...extra });
  const D2book = { since: at, book: { capital: 10_000, cash: 10_000, equity: 10_000, peak: 10_000, maxDD: 0, positions: {}, trades: [{ pnl: 1 }], curve: [], returns: [] } };
  const old = { ...emptyLeagues(), d1CalibrationV: 2, entries: [
    out("hl", ["BTC"]),
    // cas réel du 04/12/2026 : stratégie de cotes éliminée par le protocole 35 graines (PF hors Labo 0,961), Labo 1,155
    out("fm-odds-gen4", ["ALL_PM"], { protocol: "35", outReason: "D1 : protocole 35 graines : PF hors Labo 0.961 ≤ 1.2", d1: { ...ok, at, protocol35: { pass: false, oosPF: 0.961 } } }),
    out("pm-ancien-cout", [KEY]),
    { ...out("pm-d2", [KEY]), division: "D2", outReason: null, d2: D2book },
  ] };
  const st = recalibrateD1(old, { now: NOW }), div = (id) => st.entries.find((e) => e.id === id);
  assert.equal(div("hl").division, "D1Q");                                         // Hyperliquid : rejugée comme avant
  assert.equal(div("fm-odds-gen4").division, "OUT"); assert.match(div("fm-odds-gen4").outReason, /protocole 35 graines/);
  assert.equal(div("pm-ancien-cout").division, "OUT");                             // statistiques sous l'ancien coût
  assert.equal(div("pm-d2").division, "D2"); assert.deepEqual(div("pm-d2").d2, D2book);   // livre en cours conservé tel quel
  assert.match(st.log[0].msg, /1 éliminée\(s\) requalifiée\(s\)/); assert.match(st.log[1].msg, /^modèle de coût Polymarket v3/);
  assert.equal(recalibrateD1(st, { now: NOW + H }).log.length, st.log.length);     // une seule fois
  // une nouvelle évaluation D1 porte la version du coût
  const fresh = admitBlueprints(emptyLeagues(), [{ id: "n1", name: "n1", src: "arxiv", family: "mean_reversion", blueprint: { ...BP, universe: ["BTC"] } }], { now: NOW });
  assert.equal(fresh.entries[0].d1.costV, 3);
});

test("coûts journalisés par trade : frais (entrée + sortie) et exécution (demi-spread PM / glissement perp) ; position héritée sans exec", async () => {
  const { closeAll, enforceCaps } = await import("../../lib/paper/blueprint_eval.mjs");
  // Polymarket, ouverture réelle par stepBook (même marché que le test « moteur ») : demi-spread de 1,5 point à l'entrée,
  // stop franchi par un gap : exécuté à la cote observée (0,30) moins le demi-spread de 2,5 points de la barre, sans frais
  const market = { [KEY]: pmSeries([...up, 0.56, 0.3], [...up.map(() => 0.03), 0.04, 0.05]) }, b = newBook(10_000);
  stepBook(b, BP, market, () => 60, market[KEY].t[60], SIM);
  const pos = b.positions[KEY], q = pos.qty;
  close(pos.exec0, q * 0.015, 1e-9);
  stepBook(b, BP, market, () => 61, market[KEY].t[61], SIM); stepBook(b, BP, market, () => 62, market[KEY].t[62], SIM);
  const tr = b.trades.at(-1);
  assert.equal(tr.reason, "stop"); close(tr.exec, q * 0.015 + q * 0.025, 1e-9); assert.equal(tr.fees, 0);
  close(tr.pnl, q * ((0.3 - pos.entry) + 0.015) - tr.exec, 1e-9);                        // net = brut au mid − exécution
  // perp : glissement relatif des deux côtés, frais taker des deux côtés ; réduction partielle au prorata
  const px = 100, perp = { t: [NOW], c: [110], h: [110], l: [110] }, c = newBook(10_000), qty = 10, entry = px * (1 + SIM.slippage);
  c.positions.X = { dir: 1, qty, entry, fee: qty * entry * SIM.fee, exec0: qty * (entry - px), stop: 50, tp: null, bars: 1, t0: NOW - H, equity0: 10_000 };
  c.positions.OLD = { dir: 1, qty: 1, entry: 100, fee: 0.035, stop: 50, tp: null, bars: 1, t0: NOW - H, equity0: 10_000 };   // ouverte avant le journal
  enforceCaps(c, { family: "trend" }, { X: perp, OLD: perp }, 0, NOW, { ...SIM, maxNotional: 0.055 });   // X ramenée à 5 parts
  const red = c.trades.find((x) => x.T === "X" && x.partial);
  const exit = 110 * (1 - SIM.slippage), qr = red.qty;
  close(red.fees, qr * exit * SIM.fee + qty * entry * SIM.fee * (qr / qty), 1e-9);
  close(red.exec, qty * (entry - px) * (qr / qty) + qr * (110 - exit), 1e-9);
  closeAll(c, { X: perp, OLD: perp }, 0, NOW);
  const x = c.trades.filter((t) => t.T === "X"), old = c.trades.find((t) => t.T === "OLD");
  close(x.reduce((a, t) => a + t.exec, 0), qty * (entry - px) + qty * (110 - exit), 1e-9);     // le total ne dépend pas du découpage
  close(x.reduce((a, t) => a + t.fees, 0), qty * entry * SIM.fee + qty * exit * SIM.fee, 1e-9);
  // net = brut − frais − exécution, brut mesuré au mid
  close(x.reduce((a, t) => a + t.pnl, 0), qty * (110 - px) - qty * entry * SIM.fee - qty * exit * SIM.fee - (qty * (entry - px) + qty * (110 - exit)), 1e-9);
  assert.ok(Number.isFinite(old.fees) && !("exec" in old));
});
