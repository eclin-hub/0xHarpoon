import { test } from "node:test";
import assert from "node:assert/strict";
import { rng, allWeights, run, targets, scores } from "../lib/research/ablation.mjs";
import { cut, signs, nullWorld, moments, cdf, quantile, effectiveTrials, expectedMax, deflated, meanCorrelation, search, quick, rescore, costRegimes } from "../lib/research/null_replay.mjs";
const H4 = 4 * 3600e3, near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`), SPEC = { base: [1, 1, 1, 1], band: 0.3, size: 0.5 };
function market(seed, n = 700, drift = 0) { const r = rng(seed), candles = [], funding = []; let c = 100; for (let i = 0; i < n; i++) { const o = c, s = 0.004 * (1 + Math.sin(i / 40) ** 2); c = o * (1 + drift + s * (r() + r() - 1)); candles.push([i * H4, o, Math.max(o, c), Math.min(o, c), c, 10 + r()]); for (let h = 1; h <= 4; h++) funding.push([i * H4 + h * 3600e3, 1e-6 * (r() - 0.5)]); } return { candles, funding }; }
test("monde nul : même amplitude à chaque heure, mêmes corrélations entre actifs, dérive détruite, réserve absente", () => {
  const A = market(1, 700, 0.002), B = { ...A, candles: A.candles.map((k) => [k[0], ...k.slice(1, 5).map((x) => x * 2), k[5]]) }, s = signs(new Set(A.candles.map((k) => k[0])), rng(5)), a = nullWorld(A, s), b = nullWorld(B, s), ret = (D) => D.candles.map((k) => k[4] / k[1] - 1); ret(A).forEach((x, i) => { near(Math.abs(ret(a)[i]), Math.abs(x), 1e-12); near(ret(a)[i], ret(b)[i], 1e-12); });
  const ends = Array.from({ length: 200 }, (_, i) => Math.log(nullWorld(A, signs(new Set(A.candles.map((k) => k[0])), rng(100 + i))).candles.at(-1)[4] / 100)), m = ends.reduce((x, y) => x + y, 0) / 200; assert.ok(Math.abs(m) < 0.1 && Math.log(A.candles.at(-1)[4] / 100) > 1); const c = cut(A, 500); assert.equal(c.candles.length, 500); assert.ok(c.funding.at(-1)[0] <= c.candles.at(-1)[0] + H4);
});
test("Sharpe corrigé : loi normale, essais effectifs et barre qui monte avec le nombre d'essais", () => {
  near(cdf(1.959964), 0.975, 1e-5); near(quantile(0.95), 1.644854, 1e-4); assert.equal(effectiveTrials(1, 175), 1); assert.equal(effectiveTrials(0, 175), 175); assert.equal(expectedMax(0.1, 1), 0); near(expectedMax(1, 100), 2.53, 0.02);
  const m = { sr: 0.05, n: 2400, skew: 0, kurt: 3 }; assert.ok(deflated(m, 0.02, 1) > 0.99 && deflated(m, 0.02, 10) < deflated(m, 0.02, 1) && deflated(m, 0.02, 175) < deflated(m, 0.02, 10)); const r = rng(3), x = Array.from({ length: 900 }, () => r() - 0.5), y = x.map((v) => v * 3), z = Array.from({ length: 900 }, () => r() - 0.5); near(meanCorrelation([x, y]), 1); assert.ok(Math.abs(meanCorrelation([x, z])) < 0.12); near(moments([1, 1, 1]).sr, 0);
});
test("recherche entière : un signal planté sort du nul, un monde sans signal non", () => {
  const W = allWeights([0, 1]), macro = [() => 0], D = market(9, 900), F = scores(D, macro), T = new Set(D.candles.map((k) => k[0])), go = (d) => search(d, F, SPEC, W, 1, 200, 600), N = Array.from({ length: 60 }, (_, i) => go(nullWorld(D, signs(T, rng(i)))).devMax), up = { ...D, candles: [] }; let c = 100; for (let i = 0; i < 900; i++) { const q = 0.004 * (Math.floor(i / 30) % 2 ? 1 : -1) + (rng(i)() - 0.5) * 0.004, o = c; c = o * (1 + q); up.candles.push([i * H4, o, Math.max(o, c), Math.min(o, c), c, 10]); }
  const hit = N.filter((x) => x >= go(up).devMax).length; assert.equal(hit, 0); const one = go(nullWorld(D, signs(T, rng(999)))).devMax; assert.ok(N.filter((x) => x >= one).length > 0);
});
test("coûts par régime : le seuil annule le gain, refus sous le minimum d'opérations, coût réel jamais inventé", () => {
  const D = market(4, 900), x = { ...D, ...scores(D, [() => 0]) }, t = targets(x.scores, [1, 0, 0, 0], SPEC), C = costRegimes(x, t, 200, 900, 1), few = costRegimes(x, t, 200, 900, 1e6); assert.equal(Object.keys(C).length, 4); assert.ok(Object.values(C).every((c) => Number.isFinite(c.breakevenBp) && c.realCostBp === null)); assert.ok(Object.values(few).every((c) => c.breakevenBp === null));
  for (const w of [[1, 0, 0, 0], [1, 1, 1, 1], [0.5, 2, 0, 1]]) { const a = quick(x, SPEC, 7)(w, 250, 800), b = run(x, targets(x.scores, w, SPEC), 7, 250, 800).net; assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-14)); }
  const y = rescore(D, scores(D, [() => 0])); for (const g of ["prix", "volatilite"]) x.scores[g].forEach((v, i) => (v === null ? assert.equal(y.scores[g][i], null) : near(y.scores[g][i], v, 1e-9)));
  const flat = run(x, t, 0, 200, 900), tot = flat.net.reduce((s, v) => s + v, 0); assert.ok(Number.isFinite(tot));
});
