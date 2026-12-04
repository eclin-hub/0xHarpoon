// Gènes MicroPriceSlope (micro-prix L2) et KalmanRegimeFilter (Kalman niveau / vitesse), depth map de l'onglet Labo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { microPrice, depthReference, depthShade } from "../../lib/math/microstructure.mjs";
import { kalmanCV } from "../../lib/math/kalman.mjs";
import { validateBlueprint, coerceBlueprint, inferFamily } from "../../lib/paper/blueprint.mjs";
import { blockSignal } from "../../lib/paper/blueprint_eval.mjs";
import { generateScenario, runProtocol35, MPS } from "../../lib/paper/synthetic_market.mjs";
import { setLiveImbalance } from "../../lib/paper/league_engine.mjs";
import { microPanel } from "../../lib/paper/cross_venue.mjs";
import { QUANT_VAULT_TEAMS } from "../../lib/paper/quant_vault.mjs";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test("micro-prix : Stoikov au niveau 1, pondération 1/k, pente de liquidité (vide côté vendeurs > 0)", () => {
  // un niveau : micro = (Pb·Qa + Pa·Qb) / (Qa + Qb)
  const one = microPrice({ bids: [[99, 3]], asks: [[101, 1]] }, { levels: 1 });
  close(one.micro, (99 * 1 + 101 * 3) / 4); close(one.l1, 0.5); close(one.mid, 100);
  assert.ok(one.gapBps > 0);
  // carnet symétrique → 0 partout
  const sym = microPrice({ bids: [[99, 2], [98, 2]], asks: [[101, 2], [102, 2]] });
  close(sym.imbW, 0); close(sym.slopeAsym, 0); close(sym.mps, 0); close(sym.micro, 100);
  // asks clairsemés loin du mid : vide côté vendeurs → pente > 0, MPS > 0
  const vac = microPrice({ bids: [[99.9, 5], [99.8, 5], [99.7, 5]], asks: [[100.1, 5], [101, 5], [103, 5]] });
  assert.ok(vac.slopeAsym > 0.5, String(vac.slopeAsym)); assert.ok(vac.mps > 0); close(vac.imbW, 0);
  assert.equal(microPrice({ bids: [], asks: [[1, 1]] }), null);
  assert.equal(microPrice({ bids: [[101, 1]], asks: [[100, 1]] }), null);   // carnet croisé
  // échelle de la depth map : √, référence au 99,5ᵉ centile, inconnu reste null
  const ref = depthReference([...Array(999).fill(1), 1000]);
  close(ref, 1); close(depthShade(0.25, 1), 0.5); close(depthShade(50, 1), 1); assert.equal(depthShade(null, 1), null); close(depthShade(0, 1), 0);
});

test("Kalman vitesse constante : la vitesse filtrée rejoint la pente d'une tendance ; nulle sur un niveau plat", () => {
  const n = 400, slope = 0.002, z = Array.from({ length: n }, (_, i) => 5 + slope * i + 0.001 * Math.sin(i * 1.7));
  const r = z.map(() => 1e-6), k = kalmanCV(z, { ratio: 1e-2, r });
  close(k.velocity.at(-1), slope, 2e-4); close(k.level.at(-1), z.at(-1), 5e-3);
  const flat = kalmanCV(Array(200).fill(3), { ratio: 1e-3, r: Array(200).fill(1e-4) });
  close(flat.velocity.at(-1), 0, 1e-12); close(flat.level.at(-1), 3, 1e-12);
  assert.equal(kalmanCV([null, null]).level[0], null);
});

test("grammaire : micro_price et kalman_regime, alias, familles", () => {
  const bp = { name: "t", thesis: "t", universe: ["BTC"], side: "both", horizon_hours: 6, entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 6 },
    blocks: [{ type: "micro_price", weight: 1, params: { lookback: 96, smooth: 2, slope_weight: 0.3, min_z: 0.5 } }] };
  assert.ok(validateBlueprint(bp).ok);
  assert.equal(inferFamily(bp), "stat_arb_leadlag");
  const k = { ...bp, blocks: [{ type: "kalman_regime", weight: 1, params: { ratio_log10: -3, noise_lookback: 168, trend_z: 1, mr_weight: 0.2 } }] };
  assert.ok(validateBlueprint(k).ok); assert.equal(inferFamily(k), "trend_breakout");
  assert.equal(inferFamily({ ...k, blocks: [{ ...k.blocks[0], params: { ...k.blocks[0].params, mr_weight: 0.9 } }] }), "mean_reversion");
  assert.ok(!validateBlueprint({ ...k, blocks: [{ ...k.blocks[0], params: { ...k.blocks[0].params, ratio_log10: -9 } }] }).ok);
  assert.equal(coerceBlueprint({ ...bp, blocks: [{ type: "microprice", weight: 1, params: {} }] }).blocks?.[0]?.type, "micro_price");
  assert.equal(coerceBlueprint({ ...bp, blocks: [{ type: "kalman", weight: 1, params: {} }] }).blocks?.[0]?.type, "kalman_regime");
});

test("évaluateur : micro_price suit le score MPS, null sans carnet ; kalman_regime suit la tendance et fade le bruit", () => {
  const n = 200, c = Array.from({ length: n }, (_, i) => 100 * Math.exp(0.0005 * Math.sin(i)));
  const mps = Array.from({ length: n }, (_, i) => (i > n - 4 ? 0.9 : 0.05 * Math.sin(i * 2.3)));
  const s = { t: c.map((_, i) => i * 3600e3), c, h: c, l: c, mps };
  const b = { type: "micro_price", params: { lookback: 96, smooth: 2, slope_weight: 0.3, min_z: 0.5 } };
  assert.ok(blockSignal(b, s, n - 1) > 0.5);
  assert.equal(blockSignal(b, { ...s, mps: undefined }, n - 1), null);
  assert.equal(blockSignal(b, { ...s, mps: mps.map((x, i) => (i % 2 ? null : x)) }, n - 1), null);   // < 60 % renseigné
  // tendance régulière bruitée → signal > 0 (suivi), pas de retour à la moyenne
  const up = Array.from({ length: 600 }, (_, i) => 100 * Math.exp(0.004 * i + 0.002 * Math.sin(i * 1.3)));
  const tr = { t: up.map((_, i) => i * 3600e3), c: up, h: up, l: up };
  const kb = { type: "kalman_regime", params: { ratio_log10: -2, noise_lookback: 168, trend_z: 0.5, mr_weight: 0.5 } };
  // accélération récente : vitesse au-dessus de son propre bruit → tendance
  const acc = up.map((x, i) => (i > 560 ? x * Math.exp(0.02 * (i - 560)) : x));
  assert.ok(blockSignal(kb, { ...tr, c: acc, h: acc, l: acc }, 599) > 0.3);
  assert.equal(blockSignal(kb, tr, 50), null);   // historique insuffisant
});

test("labo : canal mps séparé (déterministe, n'altère ni les prix ni imb), avance faible fixée a priori", () => {
  const a = generateScenario(1), b = generateScenario(1);
  assert.deepEqual(a.series.BTC.mps, b.series.BTC.mps);
  assert.equal(a.series.BTC.c.at(-1), 49648.84009953095);
  assert.equal(a.series.BTC.mps.length, a.series.BTC.c.length);
  assert.deepEqual(MPS, { lead: 0.15, noise: 0.9 });
  // corrélation positive mais faible avec le rendement de la barre suivante
  const s = a.series.BTC, r = s.c.map((x, i) => (i ? Math.log(x / s.c[i - 1]) : 0));
  const xs = s.mps.slice(1, -1), ys = r.slice(2), mx = xs.reduce((p, q) => p + q, 0) / xs.length, my = ys.reduce((p, q) => p + q, 0) / ys.length;
  const cov = xs.reduce((p, x, i) => p + (x - mx) * (ys[i] - my), 0), rho = cov / Math.sqrt(xs.reduce((p, x) => p + (x - mx) ** 2, 0) * ys.reduce((p, y) => p + (y - my) ** 2, 0));
  assert.ok(rho > 0.02 && rho < 0.3, String(rho));
});

test("D2 : setLiveImbalance pose aussi le score micro-prix aligné ; microPanel publie la depth map avec trous", () => {
  const now = Date.UTC(2026, 11, 4, 12), H = 3600e3;
  const live = { series: { BTC: { t: [now - 2 * H, now - H, now - 60e3], c: [1, 1, 1] } } };
  const books = { BTC: { bids: [[99.9, 5], [99.8, 5]], asks: [[100.1, 1], [100.5, 1]] } };
  assert.equal(setLiveImbalance(live, books, { now }), 1);
  assert.deepEqual(live.series.BTC.mps.slice(0, 2), [null, null]); assert.ok(live.series.BTC.mps[2] > 0);
  const eco = { coins: { BTC: [[now - 3 * H, 1e9, 100, 50, 0], [now - H, 1e9, 80, 120, 0]], "xyz:NVDA": [[now, 1, 10, 10, 0]] } };
  const p = microPanel(eco, books, { now, hours: 4, keyOf: (c) => c.replace(/^xyz:/, "") });
  assert.deepEqual(p.depth.coins, ["BTC", "NVDA"]); assert.equal(p.depth.t.length, 4);
  assert.deepEqual(p.depth.bid[0], [100, null, 80, null]); assert.deepEqual(p.depth.ask[1], [null, null, null, 10]);
  assert.ok(p.books.BTC.mps > 0);
});

test("protocole 35 : KalmanRegimeFilter (meilleur réglage du Labo) échoue hors échantillon ; aucun des deux gènes en Quant Vault", () => {
  const bp = { name: "KalmanRegimeFilter", thesis: "t", universe: ["BTC", "ETH", "SOL", "HYPE", "NVDA", "BRENTOIL"], side: "both", horizon_hours: 24,
    blocks: [{ type: "kalman_regime", weight: 0.8, params: { ratio_log10: -4, noise_lookback: 336, trend_z: 1.25, mr_weight: 0 } }, { type: "volatility_regime", weight: 0.1, params: { lookback: 50, max_atr_pct: 0.05 } }],
    entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } };
  const p = runProtocol35({ ...bp, family: inferFamily(bp) });
  assert.equal(p.pass, false); assert.ok(p.oosPooled.profitFactor < 1.3, String(p.oosPooled.profitFactor));
  const types = QUANT_VAULT_TEAMS.flatMap((t) => t.bp.blocks.map((b) => b.type));
  assert.ok(!types.includes("micro_price") && !types.includes("kalman_regime"));
});

test("onglet Labo : depth map (√, référence par ligne, gris = inconnu), mode déséquilibre, micro-prix, gènes non admis", () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL("../../public/labo_core.js", import.meta.url), "utf8") + "\nglobalThis.LaboCore = LaboCore;", ctx);
  const { microModel, labModel } = ctx.LaboCore;
  const micro = { depth: { coins: ["BTC", "xyz:NVDA"], t: [0, 3600e3, 7200e3], bid: [[100, null, 300], [5, 5, 5]], ask: [[100, 100, 300], [5, 5, 5]] },
    books: { BTC: { gapBps: 0.4, spreadBps: 0.2, l1: 0.3, imbW: 0.2, slopeAsym: 0.5, mps: 0.35, levels: 5 } } };
  const m = microModel(micro);
  assert.equal(m.rows[0].coin, "BTC"); assert.equal(m.rows[0].cells[1].unknown, true); assert.equal(m.rows[1].coin, "NVDA");
  assert.equal(m.rows[0].cells[2].bg, "rgb(250,204,21)");   // haut de l'échelle = jaune
  assert.match(m.rows[0].cells[0].bg, /^rgb\(/);
  const im = microModel(micro, "imb");
  assert.equal(im.mode, "imb"); assert.match(im.rows[0].cells[0].bg, /^rgba\(34,197,94/);
  assert.equal(m.books[0].tone, "up"); assert.equal(m.books[0].read, "vide côté vendeurs"); assert.equal(m.books[0].mps, "+0,35");
  assert.equal(microModel(null).empty, true);
  assert.equal(labModel({}).rejected.length, 2);
  const src = readFileSync(new URL("../../public/labo.js", import.meta.url), "utf8");
  assert.match(src, /4: z\.s4/); assert.match(src, /e\.key === "d"/);
});
