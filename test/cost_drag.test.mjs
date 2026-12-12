import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { extractImpactMicrostructure, computeExecutionDrag, solveShrunkKellyCapped, pairwiseCovariance, distributionSummary, minHoldingHorizon } from "../lib/cost_drag.mjs";

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test("microstructure d'impact : largeur en pb, asymétrie de profondeur, base oracle ; entrées invalides", () => {
  const m = extractImpactMicrostructure({ bidImpact: 99.9, askImpact: 100.3, midPx: 100, markPx: 99.95 });
  assert.ok(near(m.impactSpreadBps, 40)); assert.ok(near(m.bookSkew, (0.3 - 0.1) / 0.4)); assert.ok(near(m.oracleBasisBps, (0.05 / 99.95) * 1e4));
  assert.equal(extractImpactMicrostructure({ bidImpact: 99, askImpact: 101, midPx: 100 }).oracleBasisBps, null);
  assert.equal(extractImpactMicrostructure({ bidImpact: 99, askImpact: 101, midPx: 200 }).bookSkew, -1);       // mid au-delà de l'ask : borné
  assert.equal(extractImpactMicrostructure({ bidImpact: 99, askImpact: 101, midPx: 1 }).bookSkew, 1);
  for (const bad of [{ bidImpact: 101, askImpact: 101, midPx: 100 }, { bidImpact: 0, askImpact: 1, midPx: 0.5 }, { bidImpact: 1, askImpact: 2 }, {}]) assert.equal(extractImpactMicrostructure(bad), null);
});

test("taxe de rotation : drag, net par période, seuils ; brut non fini ou négatif", () => {
  const d = computeExecutionDrag({ grossReturnPerTrade: 0.003, roundTripCost: 0.002, turnoverPerPeriod: 2 });
  assert.ok(near(d.costDragPerPeriod, 0.004)); assert.ok(near(d.netReturnPerPeriod, 0.002)); assert.ok(near(d.costShareOfGross, 2 / 3));
  assert.ok(near(d.breakevenTurnover, 1.5)); assert.ok(near(d.minTradesToAmortizeCost, 2 / 3));
  const neg = computeExecutionDrag({ grossReturnPerTrade: -0.001, roundTripCost: 0.002 });
  assert.equal(neg.costShareOfGross, null); assert.equal(neg.breakevenTurnover, 0); assert.equal(neg.minTradesToAmortizeCost, Infinity);
  const nan = computeExecutionDrag({ grossReturnPerTrade: NaN, roundTripCost: 0.002, turnoverPerPeriod: 3 });
  assert.ok(near(nan.costDragPerPeriod, 0.006)); assert.ok(Number.isNaN(nan.netReturnPerPeriod));
  assert.equal(computeExecutionDrag({ grossReturnPerTrade: 0.01, roundTripCost: -1 }).costDragPerPeriod, 0);
});

test("Kelly rétréci : cas diagonal exact, projection sur le budget et le plafond, μ négatif -> cash", () => {
  const cov = [[0.0004, 0], [0, 0.0001]];
  const small = solveShrunkKellyCapped({ muNet: [0.00001, 0.000002], cov });                     // u = 0,25 · μ/σ² = [0,00625 ; 0,005]
  assert.ok(near(small.weights[0], 0.00625)); assert.ok(near(small.weights[1], 0.005)); assert.ok(near(small.cashWeight, 1 - 0.01125));
  const big = solveShrunkKellyCapped({ muNet: [0.002, 0.002], cov });                           // u = [1,25 ; 5] -> plafonds 0,4 + 0,4 ≤ 0,9
  assert.deepEqual(big.weights.map((w) => +w.toFixed(9)), [0.4, 0.4]); assert.ok(near(big.cashWeight, 0.2));
  const three = solveShrunkKellyCapped({ muNet: [0.002, 0.002, 0.002], cov: [[0.0004, 0, 0], [0, 0.0001, 0], [0, 0, 0.0001]] });
  assert.ok(near(three.weights.reduce((a, b) => a + b, 0), 0.9, 1e-9)); assert.ok(three.weights.every((w) => w <= 0.4 + 1e-12)); assert.ok(near(three.cashWeight, 0.1, 1e-9));
  const negMu = solveShrunkKellyCapped({ muNet: [-0.001, 0.0000005], cov });
  assert.equal(negMu.weights[0], 0); assert.ok(negMu.cashWeight > 0.99);
  assert.deepEqual(solveShrunkKellyCapped({ muNet: [], cov: [] }), { weights: [], cashWeight: 1, shrunk: false });
});

test("Kelly rétréci : le rétrécissement exploite une corrélation négative, et vaut l'inverse diagonal à δ = 1", () => {
  const s = 0.01, cov = (rho) => [[s * s, rho * s * s], [rho * s * s, s * s]], mu = [0.00002, 0.00002];
  const neg = solveShrunkKellyCapped({ muNet: mu, cov: cov(-0.5), shrinkage: 0 }), pos = solveShrunkKellyCapped({ muNet: mu, cov: cov(0.5), shrinkage: 0 });
  assert.ok(neg.weights[0] > pos.weights[0]);                                                    // ρ < 0 : plus de poids
  const diag = solveShrunkKellyCapped({ muNet: mu, cov: cov(0.9), shrinkage: 1 });
  assert.ok(near(diag.weights[0], 0.25 * 0.00002 / (s * s)));
  const half = solveShrunkKellyCapped({ muNet: mu, cov: cov(0.8), shrinkage: 0.5 });              // Σ_δ hors diagonale = 0,4 s²
  assert.ok(near(half.weights[0], 0.25 * 0.00002 / (s * s * 1.4)));
  const singular = solveShrunkKellyCapped({ muNet: mu, cov: [[1e-30, 0], [0, 1e-30]] });
  assert.ok(singular.weights.every((w) => w <= 0.4));
});

test("covariance par paires, résumé de distribution, horizon minimal de détention", () => {
  const a = { d1: 0.01, d2: -0.01, d3: 0.02, d4: 0 }, b = { d1: 0.02, d2: -0.02, d3: 0.04, d4: 0, d5: 1 };
  const { cov, common } = pairwiseCovariance([a, b], { minCommon: 3 });
  assert.equal(common[0][1], 4); assert.ok(near(cov[0][1], 2 * cov[0][0])); assert.ok(cov[1][1] > cov[0][1]);   // b compte d5 seul dans sa variance
  assert.equal(pairwiseCovariance([a, b], { minCommon: 5 }).cov[0][1], 0);
  const s = distributionSummary([3, 1, NaN, 2, 10, 4]);
  assert.deepEqual([s.n, s.min, s.median, s.max], [5, 1, 3, 10]); assert.ok(near(s.mean, 4));
  assert.equal(distributionSummary([]).median, null);
  assert.ok(near(minHoldingHorizon({ grossPerTrade: 2, costPerTrade: 1, meanHoldHours: 10 }), 5));
  assert.equal(minHoldingHorizon({ grossPerTrade: -1, costPerTrade: 1, meanHoldHours: 10 }), null);
});

test("miroir navigateur public/kelly_core.js : mêmes poids que le module", () => {
  const ctx = vm.createContext({}); vm.runInContext(readFileSync("public/kelly_core.js", "utf8") + "\nglobalThis.K = KellyCore;", ctx);
  let seed = 7; const u = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 40; k++) {
    const n = 2 + (k % 4), mu = Array.from({ length: n }, () => (u() - 0.4) * 0.004), sd = Array.from({ length: n }, () => 0.005 + 0.02 * u());
    const cov = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? sd[i] ** 2 : (u() - 0.5) * 0.8 * sd[i] * sd[j])));
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) cov[i][j] = cov[j][i];
    const a = solveShrunkKellyCapped({ muNet: mu, cov }), b = ctx.K.solve({ muNet: mu, cov });
    assert.deepEqual([...b.weights], a.weights); assert.equal(b.cashWeight, a.cashWeight);              // copie : tableau d'un autre contexte vm
  }
});

test("Allocation : repère Kelly rétréci plafonné (AllocCore.kelly), chargement des scripts, fiche Ω", () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync("public/kelly_core.js", "utf8") + "\n" + readFileSync("public/alloc_core.js", "utf8") + "\nglobalThis.A = AllocCore;", ctx);
  const A = ctx.A, D0 = Date.UTC(2026, 11, 1);
  const book = (rets) => ({ d2: { book: { returns: rets.map((r, k) => [D0 + k * 86400e3 + 3600e3, r]), trades: [] }, metrics: {} } });
  const P = [{ id: "a", name: "A", entry: book([0.004, -0.002, 0.003, 0.001, -0.001, 0.002, 0.003, 0.0]) }, { id: "b", name: "B", entry: book([-0.002, 0.003, -0.001, 0.0, 0.002, -0.003, 0.001, -0.001]) },
    { id: "c", name: "C", entry: book([0.01, 0.01, 0.01]) }];
  const K = A.kelly(P);
  assert.equal(K.n, 2); assert.equal(K.rows[2].eligible, false); assert.equal(K.rows[2].w, 0);
  const ref = solveShrunkKellyCapped({ muNet: [0.00125, -0.000125], cov: pairwiseCovariance(P.slice(0, 2).map((p) => A.dailyReturns(p.entry)), { minCommon: 7 }).cov });
  assert.ok(Math.abs(K.rows[0].w - ref.weights[0]) < 1e-12); assert.ok(Math.abs(K.rows[1].w - ref.weights[1]) < 1e-12); assert.ok(Math.abs(K.cash - ref.cashWeight) < 1e-12);
  assert.ok(K.rows[0].t > 0 && K.noisy !== undefined); assert.equal(A.kelly([]), null); assert.equal(A.kelly(P, null), null);
  assert.deepEqual({ ...A.KELLY }, { kellyFraction: 0.25, shrinkage: 0.5, reserve: 0.1, maxWeight: 0.4, minDays: 7, minCommon: 7 });
  const idx = readFileSync("public/index.html", "utf8"), snap = readFileSync("scripts/snapshot.mjs", "utf8"), view = readFileSync("public/alloc.js", "utf8");
  assert.ok(idx.indexOf("kelly_core.js") < idx.indexOf("alloc_core.js")); assert.match(snap, /"kelly_core\.js", "alloc_core\.js"/);
  assert.match(view, /Repère diagnostique · Kelly rétréci plafonné/); assert.match(view, /distinct des poids actifs, jamais appliqué/);
  const g = vm.createContext({}); vm.runInContext(readFileSync("public/greek_text.js", "utf8") + "\nglobalThis.G = GreekText;", g);
  const o = g.G.omega.kelly_shrunk;
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 300, part);
  assert.match(o.mech, /Σ_δ = \(1 − δ\) Σ \+ δ diag Σ/); assert.match(o.mech, /rotation × coût/); assert.match(o.read, /H_min/); assert.match(o.trap, /Kelly sur dix jours/);
});
