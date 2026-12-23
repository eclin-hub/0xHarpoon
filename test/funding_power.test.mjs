import test from "node:test";
import assert from "node:assert/strict";
import { P, bestTiming, carry, minMean, sideCost } from "../scripts/research_funding_power.mjs";
import { rng } from "../scripts/research_consensus_power.mjs";
import { computeAnytimeNetSequence } from "../lib/sequential_gate.mjs";
test("meilleur calendrier : identique à la recherche exhaustive, jamais négatif", () => {
  const g = rng(3);
  for (let k = 0; k < 30; k++) {
    const a = Array.from({ length: 9 }, () => g() * 5); let best = 0;
    for (let m = 0; m < 512; m++) { let s = 0, on = 0; for (let i = 0; i < 9; i++) { const v = (m >> i) & 1; if (v !== on) s -= 3; if (v) s += a[i]; on = v; } if (on) s -= 3; best = Math.max(best, s); }
    assert.ok(Math.abs(bestTiming(a, 3) - best) < 1e-9);
  }
});
test("portage : coûts payés à l'entrée et à la sortie, placement sans risque déduit, borne au-dessus de la détention", () => {
  const funding = Array.from({ length: 365 }, (_, i) => (i % 5 ? 2 : -1)), basis = [4, -4, 4, -4, 4], a = carry({ funding, basis, bill: 1, coin: "BTC" });
  assert.ok(Math.abs(a.netBp - (1.4 - (2 * sideCost("BTC")) / 365)) < 1e-9); assert.ok(Math.abs(a.excessBp - a.netBp + 1) < 1e-12);
  assert.ok(a.bestTimingExcessBp >= a.excessBp - 1e-9); assert.ok(carry({ funding, basis, bill: 1, coin: "BTC", costs: 2 }).netBp < a.netBp);
});
test("gain minimal visible : confirmé par simulation", () => {
  const g = rng(11), sd = 5, m = minMean(sd, 365); let ok = 0;
  for (let k = 0; k < 300; k++) if (computeAnytimeNetSequence(Array.from({ length: 365 }, () => m + sd * g()), { alpha: P.alpha, priorStd: 5 }).certifiedPositive) ok++;
  assert.ok(ok / 300 > 0.72 && ok / 300 < 0.88, `${ok / 300}`);
});
