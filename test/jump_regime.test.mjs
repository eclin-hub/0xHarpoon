import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBipowerJumpMetrics, evaluateExAnteEntryGate, pastLogReturns, exAnteJumpShare } from "../lib/jump_regime.mjs";

const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const gauss = (u) => { const a = Math.max(1e-12, u()), b = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); };

test("RV, BV et jumpShare : formules exactes sur un petit échantillon", () => {
  const r = [0.01, -0.02, 0.01, 0.03, -0.01];
  const m = computeBipowerJumpMetrics(r);
  const rv = r.reduce((s, x) => s + x * x, 0);
  let p = 0; for (let i = 1; i < r.length; i++) p += Math.abs(r[i]) * Math.abs(r[i - 1]);
  const bv = (Math.PI / 2) * (5 / 4) * p;
  assert.equal(m.n, 5); assert.ok(Math.abs(m.rv - rv) < 1e-15); assert.ok(Math.abs(m.bv - bv) < 1e-15);
  assert.ok(Math.abs(m.jumpVar - Math.max(0, rv - bv)) < 1e-15);
  assert.ok(m.jumpShare >= 0 && m.jumpShare <= 1);
});

test("entrées dégénérées : non-tableau, moins de 4 rendements, variance nulle, valeurs non finies ignorées", () => {
  const zero = { n: 0, rv: 0, bv: 0, jumpVar: 0, jumpShare: 0 };
  assert.deepEqual(computeBipowerJumpMetrics(null), zero);
  assert.deepEqual(computeBipowerJumpMetrics([0.01, NaN, 0.02]), { ...zero, n: 2 });
  assert.deepEqual(computeBipowerJumpMetrics(Array(10).fill(0)), { ...zero, n: 10 });
  assert.equal(computeBipowerJumpMetrics([0.01, Infinity, 0.02, -0.01, 0.01]).n, 4);
});

test("un saut isolé : BV l'ignore presque, jumpShare élevé ; diffusion pure : jumpShare faible en moyenne", () => {
  const u = rng(3), base = Array.from({ length: 48 }, () => 0.005 * gauss(u));
  const calm = computeBipowerJumpMetrics(base);
  const jumped = computeBipowerJumpMetrics(base.map((x, i) => (i === 30 ? 0.12 : x)));
  assert.ok(jumped.jumpShare > 0.7, String(jumped.jumpShare));
  assert.ok(jumped.bv < jumped.rv * 0.3);
  // espérance sous diffusion pure (500 fenêtres de 48 h) : faible, et le seuil 0,35 n'en écarte qu'une minorité
  const shares = Array.from({ length: 500 }, (_, k) => { const v = rng(100 + k); return computeBipowerJumpMetrics(Array.from({ length: 48 }, () => gauss(v))).jumpShare; });
  const mean = shares.reduce((a, b) => a + b, 0) / shares.length, above = shares.filter((s) => s > 0.35).length / shares.length;
  assert.ok(mean < 0.15, String(mean)); assert.ok(above < 0.1, String(above));
  assert.ok(calm.jumpShare < 0.35);
});

test("porte ex-ante : asymétrie short-only, fenêtre insuffisante, régime de saut, passage", () => {
  const u = rng(9), calm = Array.from({ length: 48 }, () => 0.005 * gauss(u)), jumpy = calm.map((x, i) => (i === 40 ? -0.15 : x));
  assert.deepEqual(evaluateExAnteEntryGate(calm, { direction: "long", shortOnly: true }), { allowed: false, reason: "LONG_EXCLUDED_ASYMMETRY", jumpShare: null });
  assert.equal(evaluateExAnteEntryGate(calm.slice(0, 20), { direction: "short" }).reason, "FENETRE_INSUFFISANTE");
  const j = evaluateExAnteEntryGate(jumpy, { direction: "short" });
  assert.equal(j.allowed, false); assert.equal(j.reason, "REGIME_DE_SAUT_EX_ANTE"); assert.ok(j.jumpShare > 0.35);
  const ok = evaluateExAnteEntryGate(calm, { direction: "short", shortOnly: true });
  assert.equal(ok.allowed, true); assert.equal(ok.reason, null);
  assert.equal(evaluateExAnteEntryGate(calm, { direction: "nimporte" }).allowed, true);       // sens inconnu = long, permis sans short-only
});

test("fenêtre ex-ante : seulement les rendements qui se terminent au plus tard à la clôture d'entrée", () => {
  const closes = [100, 101, 102, 90, 91, 200];                                                  // saut énorme APRÈS l'indice 4
  const r = pastLogReturns(closes, 4, 3);
  assert.deepEqual(r.map((x) => +x.toFixed(6)), [Math.log(102 / 101), Math.log(90 / 102), Math.log(91 / 90)].map((x) => +x.toFixed(6)));
  assert.equal(pastLogReturns([100, 0, 101, 102], 3, 10).length, 1);                           // prix nul : rendements adjacents sautés
  // le saut de l'indice 5 ne change pas la part ex-ante calculée à l'indice 4
  const s = Array.from({ length: 80 }, (_, i) => 100 * Math.exp(0.004 * Math.sin(i * 1.7)));
  const before = exAnteJumpShare(s, 60), after = exAnteJumpShare(s.map((x, i) => (i === 61 ? x * 1.3 : x)), 60);
  assert.equal(before, after);
  assert.equal(exAnteJumpShare(s, 10), null);
});
