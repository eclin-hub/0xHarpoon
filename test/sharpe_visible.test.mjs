// Limite commune aux trois études de puissance : le ratio de Sharpe annuel fixe la durée, quels que soient l'actif et la dispersion.
import test from "node:test";
import assert from "node:assert/strict";
import { P, daysToConclude, minHit } from "../scripts/research_consensus_power.mjs";
const days = (S, sd = 120, p = P) => daysToConclude({ mean: (S * sd) / Math.sqrt(365), sd }, { p, cap: 60000 });
test("durée fixée par le Sharpe, presque indépendante de la dispersion", () => {
  for (const S of [2, 5]) { const a = days(S), b = days(S, 60, { ...P, priorStdBp: 60 }); assert.ok(Math.abs(a - b) <= 2, `${a} ${b}`); }
  assert.ok(days(5) <= 365 && days(4.5) > 365); assert.ok(days(1) > 15 * days(5) && days(2) > 1500);
});
