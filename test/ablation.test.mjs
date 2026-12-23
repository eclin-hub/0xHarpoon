import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, macroAt, scores, targets, run, stats, witness, allWeights, holm, realityCheck, shift, rng, blockCI } from "../lib/research/ablation.mjs";
const H = 3600e3, B = 4 * H, T0 = Date.UTC(2025, 0, 1), rnd = rng(7), g = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
function data(n, drift = 0) { let p = 100; const candles = Array.from({ length: n }, (_, i) => { const o = p; p *= Math.exp(drift + 0.01 * g()); return [T0 + i * B, o, Math.max(o, p), Math.min(o, p), p, 1]; }), funding = Array.from({ length: n * 4 }, (_, i) => [T0 + (i + 1) * H, 1e-5 * (1 + g())]); return { candles, funding }; }
const flat = () => 0.2;
test("causalité : changer le futur ne change aucun score ni aucune cible passée ; absent reste inconnu", () => {
  const D = data(500), a = scores(D, [flat]), E = { candles: D.candles.map((c, i) => (i < 400 ? c : c.map((v, k) => (k ? v * 3 : v)))), funding: D.funding.map(([t, v], i) => [t, i < 1600 ? v : 1]) }, b = scores(E, [flat]);
  for (const k of GROUPS) assert.deepEqual(a.scores[k].slice(0, 400), b.scores[k].slice(0, 400)); assert.notDeepEqual(a.scores.prix.slice(400), b.scores.prix.slice(400)); assert.equal(a.scores.prix[50], null); assert.equal(a.scores.financement[100], null);
  assert.ok(scores({ ...D, funding: [] }, [flat]).scores.financement.every((x) => x === null)); assert.ok(scores(D, [() => null]).scores.macro.every((x) => x === null));
  const t = targets({ ...a.scores, macro: Array(500).fill(null) }, [1, 1, 1, 1], { band: 0.3, size: 0.5 }); assert.ok(t.every((x) => x === null)); assert.ok(targets({ ...a.scores, macro: Array(500).fill(null) }, [1, 1, 0, 1], { band: 0.3, size: 0.5 }).some((x) => x !== null));
});
test("macro : lue à sa publication, pas à sa date ; périmée devient inconnue", () => {
  const obs = Array.from({ length: 300 }, (_, i) => [T0 + i * 24 * H, 4 + 0.01 * g()]), f = macroAt("X", obs, (_, t) => ({ t: t + 40 * H })), last = T0 + 299 * 24 * H, y = macroAt("X", [...obs.slice(0, -1), [last, 99]], (_, t) => ({ t: t + 40 * H }));
  assert.equal(f(last + 39 * H), y(last + 39 * H)); assert.notEqual(f(last + 40 * H), y(last + 40 * H)); assert.equal(f(last + 40 * H + 7 * 24 * H), null); assert.equal(f(T0 + 100 * 24 * H), null);
});
test("comptes : exécution à l'ouverture suivante, frais, financement et témoin à même risque", () => {
  const c = [[0, 100, 0, 0, 100], [1, 110, 0, 0, 121], [2, 121, 0, 0, 121]], D = { candles: c, rate: [0, 0.001, 0] }, r = run(D, [0.5, 0, 0], 10, 0, 3); assert.equal(r.net[0], 0); assert.ok(Math.abs(r.net[1] - (0.5 * 0.1 - 0.5 * 0.001 - 0.5 * 0.001)) < 1e-12); assert.ok(Math.abs(r.net[2] + 0.0005) < 1e-12); assert.equal(r.trades, 2);
  const w = data(600), W = { ...w, rate: Array(600).fill(0) }, x = run(W, Array(600).fill(0.5), 5, 100, 600).net; assert.ok(Math.abs(stats(witness(W, x, 5, 100, 600)).vol - stats(x).vol) < 1e-9); assert.ok(stats(run(W, Array(600).fill(0.5), 5, 100, 600, 2).net).net < stats(x).net);
});
test("statistiques : poids sans doublon, Holm, maximum rééchantillonné sans faux positif et sensible à un vrai avantage", () => {
  const W = allWeights([0, 0.5, 1, 2]), k = W.map((w) => w.map((x) => (x / w.reduce((a, b) => a + b)).toFixed(6)).join()); assert.equal(new Set(k).size, W.length); assert.ok(W.length > 100 && W.length < 255); assert.deepEqual(holm([0.01, 0.04, 0.03]).map((x) => +x.toFixed(2)), [0.03, 0.06, 0.06]);
  const o = { blockBars: 20, draws: 200 }, noise = Array.from({ length: 20 }, () => Float64Array.from({ length: 1000 }, () => 0.01 * g())); assert.ok(realityCheck(noise, o, rng(1)) > 0.02); assert.ok(realityCheck([...noise, noise[0].map((x) => x + 0.003)], o, rng(1)) < 0.02);
  const [lo, hi] = blockCI(noise[0], o, rng(2)); assert.ok(lo < hi); assert.deepEqual(shift([9, 1, 2, 3, 9], 1, 1, 4), [9, 2, 3, 1, 9]);
});
