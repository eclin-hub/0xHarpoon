import test from "node:test";
import assert from "node:assert/strict";
import { P, excess, daysToConclude, simulate } from "../scripts/research_consensus_power.mjs";
const days = (h, o) => daysToConclude(excess(h, o), o);
test("sans avantage net, le test ne conclut jamais", () => { assert.equal(days(0.5), null); assert.equal(days(0.51, { costs: 2 }), null); });
test("durée : décroît avec l'habileté et les paris effectifs, croît avec les coûts et le bruit du marché", () => {
  assert.ok(days(0.58) < days(0.55) && days(0.55) < days(0.55, { costs: 2 }));
  assert.ok(days(0.55, { p: { ...P, bets: 10 } }) < days(0.55));
  for (const versus of ["BTC", "panier"]) assert.ok(days(0.58, { versus }) > days(0.58));
});
test("projection confirmée par simulation à queues épaisses, fausses alertes sous alpha", () => {
  const x = excess(0.58, { costs: 2 }), p = simulate(x, days(0.58, { costs: 2 }), { runs: 200 });
  assert.ok(p > 0.7 && p < 0.95, `puissance ${p}`);
  assert.ok(simulate({ mean: 0, sd: x.sd }, 364, { runs: 400 }) <= 0.02);
});
