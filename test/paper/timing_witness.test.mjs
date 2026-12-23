// Témoin temporel : arithmétique exacte, invariances, refus d'un échantillon court, calibrage sur des mondes sans signal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { timingWitness, WITNESS_CFG } from "../../lib/paper/timing_witness.mjs";
import { rejectRate } from "../../scripts/research_witness_calibration.mjs";

const H = 3600e3, T0 = Date.UTC(2026, 11, 24), N = 400, cfg = { ...WITNESS_CFG, minTrades: 1 };
const ser = (f, x = {}) => ({ t: Array.from({ length: N + 1 }, (_, h) => T0 + h * H + 60e3), c: Array.from({ length: N + 1 }, (_, h) => f(h)), ...x });
const tr = (a, x = {}) => ({ T: "X", side: "long", entry: 100, stop: x.side === "short" ? 200 : 1, tp: null, tOpen: T0 + a * H, ...x }), P = { since: T0, until: T0 + N * H, hold: 1 };

test("saut unique attrapé : seul le vrai moment gagne ; un short perd le même mouvement", () => {
  const s = { X: ser((h) => (h > 100 ? 110 : 100)) }, r = timingWitness([tr(100)], s, { ...P, cfg });
  assert.deepEqual([r.grossUsd, r.median, r.shifts, r.p], [100, 0, N - 95, 1 / (N - 94)]);
  assert.equal(timingWitness([tr(100, { side: "short" })], s, { ...P, cfg }).grossUsd, -100);
});
test("Polymarket : points de cote rapportés au prix d'entrée ; bouclage en fin de période sans mouvement inventé", () => {
  const r = timingWitness([tr(100, { entry: 0.5, stop: 0.01 })], { X: ser((h) => (h > 100 ? 0.6 : 0.5), { kind: "pm" }) }, { ...P, cfg });
  assert.deepEqual([r.grossUsd, r.median, r.q95], [200, 0, 0]);
});
test("stop et objectif rejoués au vrai moment comme aux moments décalés", () => {
  const s = { X: ser((h) => (h > 100 && h <= 102 ? 90 : h > 102 ? 120 : 100)) }, o = { ...P, hold: 5, cfg };
  assert.equal(timingWitness([tr(100)], s, o).grossUsd, 200); assert.equal(timingWitness([tr(100, { stop: 95 })], s, o).grossUsd, -100);
  const r = timingWitness([tr(102, { entry: 90, stop: 80, tp: 95 })], s, o); assert.equal(r.grossUsd, 333.33);
});
test("échantillon court, trades hors période, sans série ou série tardive : refus ou exclusion comptée", () => {
  const s = { X: ser(() => 100), L: { t: [T0 + 9 * H], c: [1] } };
  assert.deepEqual([timingWitness([tr(1)], s, P).status, timingWitness([tr(1)], s, P).p], ["insuffisant", null]);
  assert.equal(timingWitness([tr(1)], s, { since: T0, until: T0 + 290 * H, hold: 1, cfg }).status, "insuffisant");
  const r = timingWitness([tr(1), tr(-3), tr(N), tr(1, { T: "Y" }), tr(1, { T: "L" })], s, { ...P, cfg });
  assert.deepEqual([r.n, r.skipped, r.p], [1, 4, 1]);   // prix constant : aucun moment meilleur qu'un autre
});
test("calibrage : au plus 5 % de faux positifs sans signal (à 3 erreurs types), puissance avec signal", () => {
  for (const o of [{}, { rho: 0, stop: 0.05, take: 0.01 }, { drift: 0.05 }]) { const r = rejectRate(300, o); assert.ok(r.rate <= 0.05 + 3 * r.se, JSON.stringify(r)); }
  assert.ok(rejectRate(60, { edge: 0.2 }).rate > 0.8);
});
