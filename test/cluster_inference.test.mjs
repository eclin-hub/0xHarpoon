import { test } from "node:test";
import assert from "node:assert/strict";
import { computeClusterEffectiveN, computeTwoWayClusterStats, evaluateFalsificationVerdict } from "../lib/cluster_inference.mjs";

const id = (x) => x;

test("N_eff de Kish : formule exacte, poids, entrées dégénérées", () => {
  const items = [...Array(23).fill("XMR"), ...Array.from({ length: 47 }, (_, i) => "S" + i)];
  assert.ok(Math.abs(computeClusterEffectiveN(items, id) - 4900 / (23 * 23 + 47)) < 1e-12);
  assert.equal(computeClusterEffectiveN(["a", "b", "c", "d"], id), 4);
  assert.equal(computeClusterEffectiveN(["a", "a", "a"], id), 1);
  assert.equal(computeClusterEffectiveN([{ k: "a", w: 3 }, { k: "b", w: 1 }, { k: "c", w: -1 }, { k: "d", w: NaN }], (x) => x.k, (x) => x.w), 16 / 10);
  assert.equal(computeClusterEffectiveN([], id), 0); assert.equal(computeClusterEffectiveN(null, id), 0);
  assert.equal(computeClusterEffectiveN(["a"], id, () => 0), 0);
});

test("trades indépendants (un par jour et par actif) : variance CGM = variance groupée = s²/n à (G/(G−1)) près", () => {
  const v = [0.01, -0.02, 0.03, 0.005, -0.01, 0.02];
  const obs = v.map((x, i) => ({ x, d: "j" + i, s: "s" + i }));
  const r = computeTwoWayClusterStats(obs, { valueFn: (o) => o.x, timeKeyFn: (o) => o.d, entityKeyFn: (o) => o.s });
  const n = v.length, m = v.reduce((a, b) => a + b, 0) / n, ss = v.reduce((a, b) => a + (b - m) ** 2, 0);
  assert.ok(Math.abs(r.mean - m) < 1e-15);
  assert.ok(Math.abs(r.se ** 2 - (n / (n - 1)) * ss / (n * n)) < 1e-15);                         // = s²/n (s² non biaisée)
  assert.equal(r.nEffTime, 6); assert.equal(r.nEffEntity, 6); assert.equal(r.nEffMin, 6);
  assert.ok(Math.abs(r.ci95Low - (m - 1.96 * r.se)) < 1e-15); assert.ok(Math.abs(r.tStat - m / r.se) < 1e-12);
});

test("concentration : 70 trades dont 52 sur la même fenêtre et 23 sur deux actifs -> IC élargi, N_eff effondré", () => {
  const obs = [];
  for (let i = 0; i < 70; i++) {
    const burst = i < 52, sym = i < 12 ? "XMR" : i < 23 ? "VVV" : "S" + i;
    obs.push({ x: burst ? 0.04 + 0.01 * Math.sin(i) : -0.01 + 0.01 * Math.cos(i), d: burst ? "oct-" + (i % 5) : "d" + i, s: sym });
  }
  const naive = computeTwoWayClusterStats(obs, { valueFn: (o) => o.x, timeKeyFn: (o, i) => i, entityKeyFn: (o, i) => i });
  const cgm = computeTwoWayClusterStats(obs, { valueFn: (o) => o.x, timeKeyFn: (o) => o.d, entityKeyFn: (o) => o.s });
  assert.ok(cgm.se > 2 * naive.se, `${cgm.se} vs ${naive.se}`);
  assert.ok(cgm.nEffTime < 10, String(cgm.nEffTime)); assert.ok(cgm.nEffEntity < 25, String(cgm.nEffEntity));
  assert.equal(cgm.timeClusters, 23); assert.equal(cgm.entityClusters, 49);
});

test("projection CGM : jamais sous le plus grand regroupement simple ; valeurs non finies ignorées ; échantillon vide", () => {
  const obs = [{ x: 0.01, d: 1, s: "a" }, { x: 0.03, d: 1, s: "b" }, { x: -0.02, d: 2, s: "a" }, { x: NaN, d: 3, s: "c" }, { x: 0.02, d: 3, s: "b" }];
  const both = computeTwoWayClusterStats(obs, { valueFn: (o) => o.x, timeKeyFn: (o) => o.d, entityKeyFn: (o) => o.s });
  // variances groupées calculées à la main (G/(G−1) · Σ_g (Σ écarts)² / n²)
  const xs = [0.01, 0.03, -0.02, 0.02], m = 0.01, n = 4, cv = (groups) => (groups.length / (groups.length - 1)) * groups.reduce((a, g) => a + g.reduce((s, x) => s + x - m, 0) ** 2, 0) / (n * n);
  const vT = cv([[0.01, 0.03], [-0.02], [0.02]]), vE = cv([[0.01, -0.02], [0.03, 0.02]]), vB = cv(xs.map((x) => [x]));
  assert.equal(both.n, 4); assert.ok(Math.abs(both.mean - m) < 1e-15);
  assert.ok(Math.abs(both.se ** 2 - Math.max(0, vT + vE - vB, vT, vE)) < 1e-15);
  assert.ok(both.se ** 2 >= Math.max(vT, vE) - 1e-18);
  assert.equal(computeTwoWayClusterStats([], { valueFn: id, timeKeyFn: id, entityKeyFn: id }).n, 0);
  assert.equal(computeTwoWayClusterStats([{ x: 1 }], { valueFn: (o) => o.x, timeKeyFn: () => 1, entityKeyFn: () => 1 }).se, 0);
});

test("verdict : placebo raté -> REJETER même avec n minuscule ; écart négatif significatif ; promotion exigeante", () => {
  const tiny = { ci95Low: -0.01, ci95High: 0.02, nEffMin: 3 }, ok = { ci95Low: 0.002, ci95High: 0.02, nEffMin: 25 };
  assert.deepEqual(evaluateFalsificationVerdict({ pre: tiny, post: ok, placeboPValue: 0.71 }), { verdict: "REJETER", reason: "ECHEC_TEST_PLACEBO" });
  assert.deepEqual(evaluateFalsificationVerdict({ pre: { ci95High: -0.001, nEffMin: 30 }, post: ok }), { verdict: "REJETER", reason: "ECART_NEGATIF_SIGNIFICATIF" });
  assert.equal(evaluateFalsificationVerdict({ pre: { ci95High: -0.001, nEffMin: 5 }, post: tiny }).verdict, "EN_OBSERVATION");   // négatif mais N_eff trop faible
  assert.deepEqual(evaluateFalsificationVerdict({ pre: ok, post: ok, placeboPValue: 0.01 }), { verdict: "PROMOUVOIR_EN_D1", reason: "VALIDATION_DOUBLE_PERIODE_CGM" });
  assert.equal(evaluateFalsificationVerdict({ pre: ok, post: ok }).verdict, "EN_OBSERVATION");                     // sans placebo : jamais promu
  assert.equal(evaluateFalsificationVerdict({ pre: ok, post: { ...ok, nEffMin: 19 }, placeboPValue: 0.01 }).verdict, "EN_OBSERVATION");
  assert.equal(evaluateFalsificationVerdict().verdict, "EN_OBSERVATION");
});
