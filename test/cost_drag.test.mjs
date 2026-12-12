import { test } from "node:test";
import assert from "node:assert/strict";
import { extractImpactMicrostructure, computeExecutionDrag, distributionSummary, minHoldingHorizon } from "../lib/cost_drag.mjs";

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

test("résumé de distribution, horizon minimal de détention", () => {
  const s = distributionSummary([3, 1, NaN, 2, 10, 4]);
  assert.deepEqual([s.n, s.min, s.median, s.max], [5, 1, 3, 10]); assert.ok(near(s.mean, 4));
  assert.equal(distributionSummary([]).median, null);
  assert.ok(near(minHoldingHorizon({ grossPerTrade: 2, costPerTrade: 1, meanHoldHours: 10 }), 5));
  assert.equal(minHoldingHorizon({ grossPerTrade: -1, costPerTrade: 1, meanHoldHours: 10 }), null);
});

