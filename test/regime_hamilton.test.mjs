import { test } from "node:test";
import assert from "node:assert/strict";
import { computeSignedJumpAsymmetry, stepHamiltonRegimeFilter, evaluateConditionalCrowdingGate, packMicroTapeRows, DEFAULT_HAMILTON_PARAMS,
  hamiltonPath, seededRng, rotate, circularShiftPlacebo } from "../lib/regime_hamilton.mjs";

const gauss = (u) => { const a = Math.max(1e-12, u()), b = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); };

test("semi-variance signée : RS+, RS−, ratio borné ; entrées dégénérées", () => {
  const m = computeSignedJumpAsymmetry([0.02, -0.01, 0.03, -0.02, 0, NaN]);
  assert.equal(m.n, 5); assert.ok(Math.abs(m.rsPos - 0.0013) < 1e-15); assert.ok(Math.abs(m.rsNeg - 0.0005) < 1e-15);
  assert.ok(Math.abs(m.signedJumpRatio - 0.0008 / 0.0018) < 1e-12);
  assert.equal(computeSignedJumpAsymmetry([0.1, 0.1, 0.1, 0.1]).signedJumpRatio, 1);
  assert.equal(computeSignedJumpAsymmetry([-0.1, -0.1, -0.1, -0.1]).signedJumpRatio, -1);
  assert.equal(computeSignedJumpAsymmetry(null).n, 0); assert.equal(computeSignedJumpAsymmetry([0.1, 0.2]).signedJumpRatio, 0);
  assert.equal(computeSignedJumpAsymmetry([0, 0, 0, 0]).rv, 0);
});

test("semi-variance signée : centrée sous diffusion symétrique (jamais écrasée à 0), signe d'un saut isolé", () => {
  const u = seededRng(5), vals = Array.from({ length: 1000 }, () => computeSignedJumpAsymmetry(Array.from({ length: 48 }, () => gauss(u))).signedJumpRatio);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length, zeros = vals.filter((v) => v === 0).length;
  assert.ok(Math.abs(mean) < 0.02, String(mean)); assert.equal(zeros, 0);
  const base = Array.from({ length: 48 }, () => 0.004 * gauss(u));
  assert.ok(computeSignedJumpAsymmetry(base.map((x, i) => (i === 40 ? 0.08 : x))).signedJumpRatio > 0.7);     // squeeze haussier
  assert.ok(computeSignedJumpAsymmetry(base.map((x, i) => (i === 40 ? -0.08 : x))).signedJumpRatio < -0.7);   // cascade baissière
});

test("filtre de Hamilton : probabilités normalisées, réponse au signe, persistance, observation manquante", () => {
  let s = { pExpansion: 0.5 };
  const a = stepHamiltonRegimeFilter(s, -0.05);
  assert.ok(Math.abs(a.pExpansion + a.pDeleveraging - 1) < 1e-12); assert.ok(a.pDeleveraging > 0.5); assert.ok(a.logBayesFactor > 0);
  for (let k = 0; k < 10; k++) s = stepHamiltonRegimeFilter(s, -0.02);
  assert.equal(s.regime, "DELEVERAGING");
  const one = stepHamiltonRegimeFilter(s, 0.01); assert.ok(one.pDeleveraging > 0.5, "une seule hausse ne renverse pas le régime");
  for (let k = 0; k < 15; k++) s = stepHamiltonRegimeFilter(s, 0.02);
  assert.equal(s.regime, "EXPANSION");
  const miss = stepHamiltonRegimeFilter({ pExpansion: 0.7 }, NaN); assert.equal(miss.pExpansion, 0.7); assert.equal(miss.regime, "EXPANSION");
  assert.equal(stepHamiltonRegimeFilter({}, 0).regime, "NEUTRAL");            // rendement nul à mi-chemin des deux dérives
  assert.ok(Object.isFrozen(DEFAULT_HAMILTON_PARAMS));
});

test("causalité stricte : changer le futur ne change aucune probabilité passée", () => {
  const u = seededRng(11), r = Array.from({ length: 120 }, () => 0.02 * gauss(u));
  const p1 = hamiltonPath(r), r2 = r.slice(); for (let i = 80; i < 120; i++) r2[i] = -0.1;
  const p2 = hamiltonPath(r2);
  for (let i = 0; i < 80; i++) assert.equal(p1[i].pDeleveraging, p2[i].pDeleveraging);
  assert.notEqual(p1[80].pDeleveraging, p2[80].pDeleveraging);
});

test("porte conditionnelle : short seul, désendettement, pas de pression de squeeze", () => {
  assert.equal(evaluateConditionalCrowdingGate({ direction: "long", pDeleveraging: 0.9, signedJumpRatio: 0 }).reason, "DIRECTION_NON_SHORT");
  assert.equal(evaluateConditionalCrowdingGate({ direction: "short", pDeleveraging: 0.6, signedJumpRatio: 0 }).reason, "REGIME_HORS_DESENDETTEMENT");
  assert.equal(evaluateConditionalCrowdingGate({ direction: "short", pDeleveraging: NaN }).reason, "REGIME_HORS_DESENDETTEMENT");
  assert.equal(evaluateConditionalCrowdingGate({ direction: "short", pDeleveraging: 0.7, signedJumpRatio: 0.3 }).reason, "PRESSION_SQUEEZE_HAUSSIER");
  assert.deepEqual(evaluateConditionalCrowdingGate({ direction: "short", pDeleveraging: 0.65, signedJumpRatio: 0.25 }), { allowed: true, reason: null });
});

test("rotation circulaire et placebo : déterministe, p faible si la série porte l'information, p ~ uniforme sinon", () => {
  assert.deepEqual(rotate([1, 2, 3, 4], 1), [4, 1, 2, 3]); assert.deepEqual(rotate([1, 2, 3, 4], -1), [2, 3, 4, 1]);
  const n = 160, regime = Array.from({ length: n }, (_, i) => (Math.floor(i / 20) % 2 ? 1 : 0));
  const u = seededRng(3), pnl = regime.map((g) => (g ? 0.01 : -0.01) + 0.003 * gauss(u));           // gain seulement en régime 1
  const stat = (s) => { const k = s.map((g, i) => (g ? pnl[i] : null)).filter((x) => x != null); return k.length ? k.reduce((a, b) => a + b, 0) / k.length : NaN; };
  const real = circularShiftPlacebo(regime, stat, { rotations: 200, minShift: 14, seed: 7 });
  assert.ok(real.p < 0.05, String(real.p)); assert.equal(real.valid + real.undefinedCount, 200);
  assert.deepEqual(circularShiftPlacebo(regime, stat, { rotations: 200, minShift: 14, seed: 7 }), real);
  const noise = regime.map(() => 0.003 * gauss(u)), stat2 = (s) => { const k = s.map((g, i) => (g ? noise[i] : null)).filter((x) => x != null); return k.reduce((a, b) => a + b, 0) / k.length; };
  assert.ok(circularShiftPlacebo(regime, stat2, { rotations: 200, seed: 9 }).p > 0.05);
  assert.equal(circularShiftPlacebo([1, 0, 1], stat, {}).p, null);
});

test("packMicroTapeRows : dictionnaire de symboles, secondes, lignes invalides écartées", () => {
  const p = packMicroTapeRows([{ symbol: "A", available_ts: 1700000000400, openInterest: 12.345, funding: 0.0000125, dayNtlVlm: 5e8, markPx: 10, midPx: 10.0001, impactPxs: [9.99, 10.01] },
    { symbol: "B", available_ts: 1700000000400 }, { symbol: "A", available_ts: 1700003600000 }, { symbol: "", available_ts: 1 }, { symbol: "C" }]);
  assert.deepEqual(p.symbols, ["A", "B"]); assert.equal(p.rows.length, 3);
  assert.deepEqual(p.rows[0], [1700000000, 0, 12.35, 0.0000125, 500000000, 10, 10.0001, [9.99, 10.01]]);
  assert.deepEqual(p.rows[1], [1700000000, 1, null, null, null, null, null, null]);
});
