import { test } from "node:test";
import assert from "node:assert/strict";
import { rng } from "../lib/research/ablation.mjs";
import { ahead, features, grid, lots, pairedP, play, quality, rankCorr, shuffle, universe, weeks, weights } from "../lib/research/cross.mjs";
const DAY = 864e5, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`), T0 = Date.UTC(2021, 0, 1), P = { slots: 3, weight: 0.1 }, rf = () => 0;
const world = (names, f, n = 200, fund = 0) => Object.fromEntries(names.map((s, k) => { let c = 100; const days = []; for (let i = 0; i < n; i++) { const o = c; c = o * (1 + f(k, i)); days.push([T0 + i * DAY, o, Math.max(o, c), Math.min(o, c), c, 1000 * (k + 1)]); } return [s, { days, funding: days.map((d) => [d[0] + DAY, fund]) }]; }));
const N = "ABCDEFGHIJKL".split(""), r = rng(4), noisy = world(N, () => (r() - 0.5) * 0.05);
test("poids : trois contre trois, neutre jamais joué, ex aequo partagés, somme nulle", () => {
  assert.deepEqual(weights([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5.5, P), [-0.1, -0.1, -0.1, 0, 0, 0, 0, 0.1, 0.1, 0.1]); assert.deepEqual(weights(Array(10).fill(0.5), 0.5, P), Array(10).fill(0)); assert.deepEqual(weights([0.6, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.4], 0.5, P), [0.1, 0, 0, 0, 0, 0, 0, 0, 0, -0.1]); const w = weights([0.7, 0.6, 0.6, 0.6, 0.6, 0.4, 0.4, 0.4, 0.4, 0.3], 0.5, P); near(w[1], 0.05); near(w.reduce((s, x) => s + x, 0), 0); near(w.reduce((s, x) => s + Math.abs(x), 0), 0.6);
});
test("compte : exécution un jour après la clôture lue, frais sur l'échange réel, financement, intérêts sur la part libre", () => {
  const jump = (day) => grid(world(["A", "B"], (k, i) => (k === 0 && i === day ? 0.1 : 0))), go = (G, o = {}) => play(G, [{ t: 100, U: ["A", "B"], w: [0.3, -0.3] }], { sideBp: 0, rf, ...o }).net; near(go(jump(100)), 0); near(go(jump(101)), 0); near(go(jump(102)), 3); near(go(jump(108)), 3); near(go(jump(109)), 0); near(go(jump(102), { delay: 1 }), 0);
  const flat = grid(world(["A", "B"], () => 0)), two = [100, 107].map((t) => ({ t, U: ["A", "B"], w: [0.3, -0.3] })), x = play(flat, two, { sideBp: 10, rf }); near(x.turnover, 1.2, 1e-3); near(x.fees, 12, 0.02); const f = grid(world(["A", "B"], () => 0, 200, 1e-3)), a = play(f, [{ t: 100, U: ["A", "B"], w: [0.3, 0] }], { sideBp: 0, rf }); near(a.net, -100 * 0.3 * 7e-3); near(play(f, two.slice(0, 1), { sideBp: 0, rf }).net, 0);
  near(play(flat, two.slice(0, 1), { sideBp: 0, rf: () => 1e-3 }).net, 100 * 0.4 * 7e-3); near(play(flat, [{ t: 100, U: ["A", "B"], w: [0, 0] }], { sideBp: 9, rf: () => 1e-3 }).net, 0.7);
});
test("rien du futur : univers et mesures inchangés si la suite change ; contrat retiré soldé au dernier prix", () => {
  const G = grid(noisy), alt = structuredClone(noisy); for (const s of N) for (const d of alt[s].days) if (d[0] > T0 + 120 * DAY) { d[1] *= 3; d[4] *= 5; d[5] = 1e9 / d[5]; } for (const s of N) for (const q of alt[s].funding) if (q[0] > T0 + 121 * DAY) q[1] = 9; const H = grid(alt); assert.deepEqual(universe(G, 120, 10), universe(H, 120, 10)); assert.deepEqual(features(G, 120, universe(G, 120, 10)), features(H, 120, universe(H, 120, 10))); assert.equal(universe(G, 80, 10).length, 0); assert.ok(!universe(G, 120, 10).includes("A"), "les moins échangés sortent");
  const dead = structuredClone(noisy); dead.L.days = dead.L.days.slice(0, 105); dead.L.funding = dead.L.funding.slice(0, 104); const D = grid(dead), last = dead.L.days.at(-1)[4], x = play(D, [{ t: 100, U: ["L"], w: [0.5] }], { sideBp: 0, rf }); near(x.net, 50 * (last / dead.L.days[102][1] - 1)); assert.ok(!universe(D, 110, 12).includes("L"));
});
test("qualité, hasard et lots", () => {
  const G = grid(noisy), W = weeks(G, ["2021-04-05", "2021-06-28"]), U = N.slice(2), R = W.map((t) => ({ p: ahead(G, t, U).map((x, _, a) => (a.filter((y) => y < x).length >= 5 ? 0.9 : 0.1)), r: ahead(G, t, U) })), q = quality(R), z = quality(R.map((x) => ({ ...x, p: Array(10).fill(0.5) }))); near(q.brier, 0.01); assert.equal(q.hitPct, 100); assert.deepEqual([z.brier, z.neutral, z.hitPct, z.ic], [0.25, W.length * 10, null, 0]); near(rankCorr([1, 2, 3], [3, 2, 1]), -1);
  const B = lots([...Array(104).keys()], 8, rng(1)); assert.equal(B.length, 13); assert.equal(new Set(B.flat()).size, 104); for (const b of B) for (const x of b) for (const y of b) assert.ok(x === y || Math.abs(x - y) >= 13); assert.deepEqual(shuffle([1, 2, 3], rng(1)).sort(), [1, 2, 3]);
  const g = rng(8), a = Array.from({ length: 100 }, () => g() - 0.5); assert.ok(pairedP(a.map((x) => x + 1), a, rng(2)) < 0.01); assert.ok(pairedP(a.map((x) => x - 1), a, rng(2)) > 0.9);
});
import { build, ols, partialRank } from "../lib/research/cross.mjs";
test("constructions : même exposition par côté, plafond, neutres et ex aequo", () => {
  const s = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], side = (w, sg) => w.reduce((a, x) => a + Math.max(0, sg * x), 0); for (const k of [2, 3, 4]) for (const scheme of ["égal", "rang"]) { const w = build(s, 5.5, { k, scheme }); near(side(w, 1), 0.3); near(side(w, -1), 0.3); assert.equal(w.filter(Boolean).length, 2 * k); assert.ok(Math.max(...w) <= 0.18 + 1e-12); }
  const w = build(s, 5.5, { k: 2, scheme: "rang" }); near(w[9], 0.18); near(w[8], 0.12); near(build(s, 5.5, { k: 3, scheme: "rang" })[9], 0.15); const t = build([0.9, 0.7, 0.7, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.4], 0.5, { k: 2, scheme: "égal" }); near(t[0], 0.15); near(t[1], 0.075); near(t[9], -0.18); assert.equal(t[4], 0); assert.deepEqual(build(Array(10).fill(0.5), 0.5, { k: 3, scheme: "rang" }), Array(10).fill(0));
});
test("bêta, alpha et corrélation restante", () => { const g = rng(3), x = Array.from({ length: 200 }, () => g() - 0.5), o = ols(x.map((v) => 0.01 + 0.7 * v + (g() - 0.5) * 1e-6), x); near(o.beta, 0.7, 1e-5); near(o.alpha, 0.01, 1e-5); near(partialRank([1, 2, 3, 4], [2, 1, 4, 3], [1, 2, 3, 4]), 0); });
