import { test } from "node:test";
import assert from "node:assert/strict";
import { rng } from "../lib/research/ablation.mjs";
import { ahead, play } from "../lib/research/cross.mjs";
import { conditional, CRYPTO, design, extremes, french, indexGrid, multi, nw, residuals, signals, tail } from "../lib/research/residual.mjs";
const g = rng(11), z = () => (g() + g() + g() + g() - 2) * 0.02, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`), N = 400, F = [Array.from({ length: N }, z), Array.from({ length: N }, z)];
test("résidus : bêtas retrouvés, sans facteur commun, rien d'après t", () => {
  const e = Array.from({ length: N }, () => z() * 0.1), r = e.map((x, i) => 0.001 + 1.5 * F[0][i] - 0.7 * F[1][i] + x), D = design(F, 300, 200), a = residuals(D, r); near(a.b[1], 1.5, 0.02); near(a.b[2], -0.7, 0.02); near([...a.e].reduce((s, x) => s + x, 0), 0); near([...a.e].reduce((s, x, j) => s + x * F[0][101 + j], 0), 0);
  const r2 = r.map((x, i) => (i > 300 ? 9 : x)), F2 = F.map((f) => f.map((x, i) => (i > 300 ? 5 : x))), W = { 7: [7, 0], "12-1": [100, 20] }; assert.deepEqual(signals(design(F2, 300, 200), r2, W), signals(D, r, W)); near(signals(D, r, W).M7, r.slice(294, 301).reduce((s, x) => s + x, 0)); near(tail(a.e, 100, 20), [...a.e].slice(80, 180).reduce((s, x) => s + x, 0));
  // un actif qui ne fait que suivre le marché monte en brut, pas en résiduel
  const up = F.map((f) => f.slice()); for (let i = 294; i <= 300; i++) up[0][i] = 0.05; const beta = up[0].map((x, i) => 2 * x + e[i]), alone = e.map((x, i) => (i > 293 && i <= 300 ? x + 0.01 : x)), U = design(up, 300, 200), A = signals(U, beta, W), B = signals(U, alone, W); assert.ok(A.M7 > B.M7 && A.R7 < B.R7);
});
test("poids, condition de volume, Newey-West, régression multiple", () => {
  const w = extremes([5, 4, 3, 2, 1, 0], 2); near(w[0], 0.15); near(w[5], -0.15); near(w.reduce((s, x) => s + x, 0), 0); near(extremes([1, 1, 1, 0, -1, -2], 2)[0], 0.1); assert.deepEqual(conditional([1, 2, 3, 4], [9, 1, 8, 2]), [1, -2, 3, -4]);
  const x = Array.from({ length: 500 }, () => z() + 0.004), a = nw(x); assert.ok(a.t > 3 && a.p < 0.01); assert.ok(nw(x.map((v) => -v)).p > 0.99); near(nw(x, 0).t, (a.mean / Math.sqrt(x.reduce((s, v) => s + (v - a.mean) ** 2, 0) / 500)) * Math.sqrt(500)); const m = multi(F[0].map((v, i) => 0.01 + 2 * v - F[1][i]), F); near(m[1].b, 2, 1e-6); near(m[2].b, -1, 1e-6);
});
test("bibliothèque French et moteur : absent reste absent, exécution un jour après, durée variable", () => {
  const f = french("intro\n\n  Average Value Weighted Returns -- Daily\n,A ,B\n20200101, 1.00, -99.99\n20200102, -2.00, 0.50\n\n  Average Equal\n,A,B\n20200101,9,9\n"); assert.deepEqual([f.names, f.days.length, f.cols.B[0], f.cols.A[1]], [["A", "B"], 2, null, -0.02]);
  const cols = { A: Array(40).fill(0), B: Array(40).fill(0) }; cols.A[12] = 0.1; const G = indexGrid(["A", "B"], cols, 40), go = (t, hold) => play(G, [{ t, U: ["A", "B"], w: [0.3, -0.3] }], { sideBp: 0, rf: () => 0, hold }).net; near(go(10, 5), 3); near(go(11, 5), 0); near(go(6, 5), 3); near(go(5, 5), 0); near(ahead(G, 10, ["A"], 0, 5)[0], 0.1);
});
test("périodes : ni B2, ni B3, ni leurs réserves, ni la réserve d'A1", () => { const T = (s) => Date.parse(s); assert.ok(T(CRYPTO.C1.weeks[1]) + 11 * 864e5 < T("2023-01-01")); assert.ok(T(CRYPTO.C2.weeks[0]) > T("2024-09-13") && T(CRYPTO.C2.weeks[1]) + 11 * 864e5 < T("2026-06-05")); });
