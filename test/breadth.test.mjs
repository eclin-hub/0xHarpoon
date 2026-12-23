import test from "node:test";
import assert from "node:assert/strict";
import { residuals, effectiveBets, corr } from "../scripts/research_breadth.mjs";
import { rng } from "../scripts/research_consensus_power.mjs";
const g = rng(5), T = 180, noise = (s = 1) => Array.from({ length: T }, () => s * g());
test("séries indépendantes : environ N ; copies : environ 1 ; cinq groupes : environ 5", () => {
  const ind = Array.from({ length: 30 }, () => noise()); assert.ok(effectiveBets(ind) > 26 && effectiveBets(ind, { ranks: true }) > 26);
  const a = noise(); assert.ok(Math.abs(effectiveBets(Array.from({ length: 10 }, () => a)) - 1) < 1e-6);
  const G = Array.from({ length: 5 }, () => noise()), k = effectiveBets(Array.from({ length: 30 }, (_, i) => G[i % 5].map((x) => x + 0.05 * g()))); assert.ok(k > 4.5 && k < 5.6, `${k}`);
});
test("marché commun retiré : les paris propres réapparaissent, sans lien restant au marché", () => {
  const m = noise(3), R = Array.from({ length: 30 }, (_, i) => { const e = noise(); return m.map((x, t) => (0.7 + i / 50) * x + e[t]); });
  assert.ok(effectiveBets(R) < 2); const X = residuals(R); assert.ok(effectiveBets(X) > 22, `${effectiveBets(X)}`); assert.ok(X.every((x) => Math.abs(corr(x, m)) < 0.25));
});
