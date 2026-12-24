import { test } from "node:test";
import assert from "node:assert/strict";
import { rng } from "../lib/research/ablation.mjs";
import { betaNeutral, EXCLUDED, line, measures, sideCost, SPAN, table, universeB3 } from "../lib/research/b3.mjs";
import { play } from "../lib/research/cross.mjs";
const DAY = 864e5, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`), g = rng(2), N = 130, mk = (v) => { let c = 100; return Array.from({ length: N }, (_, i) => { const o = c; c *= 1 + (g() - 0.5) * 0.05; return [i * DAY, o, c, c, c, v, v * 0.5]; }); }, K = Object.fromEntries(Array.from({ length: 12 }, (_, k) => ["S" + String(k).padStart(2, "0") + "USDT", mk(1000 - k)])); K.BNBUSDT = mk(1e9); const S = (d) => ({ c: d.map((r) => r[4]), v: d.map((r) => r[5]), f: d.map(() => 1e-4) }), B = S(mk(1));
test("univers daté : rangs demandés, cohorte B2 exclue, historique complet, suite sans effet", () => {
  const u = universeB3(K, 120 * DAY, { skip: 4, size: 5 }); assert.deepEqual(u, ["S04USDT", "S05USDT", "S06USDT", "S07USDT", "S08USDT"]); const alt = structuredClone(K); for (const s in alt) for (const r of alt[s]) if (r[0] > 120 * DAY) r[5] = g() * 1e9; assert.deepEqual(universeB3(alt, 120 * DAY, { skip: 4, size: 5 }), u); alt.S04USDT.splice(60, 1); assert.ok(!universeB3(alt, 120 * DAY, { skip: 4, size: 5 }).includes("S04USDT")); assert.equal(universeB3(K, 80 * DAY).length, 0);
  assert.ok(EXCLUDED.includes("BTCUSDT") && EXCLUDED.includes("BTCDOMUSDT")); assert.ok(Date.parse(SPAN.dev.weeks[1]) + 12 * DAY <= Date.parse(SPAN.holdout.weeks[0]) && Date.parse(SPAN.holdout.weeks[1]) + 11 * DAY < Date.UTC(2026, 5, 5), "réserve d'A1 non touchée");
});
test("mesures : passé seulement, absent reste absent", () => {
  const d = K.S01USDT, m = { a: { oi: 110, ls: 2 }, b: { oi: 100 } }, buy = d.map((r) => r[6]), a = measures(S(d), B, 100, m, buy), e = structuredClone(d); for (const r of e.slice(101)) { r[4] *= 7; r[5] *= 3; } assert.deepEqual(measures(S(e), B, 100, m, buy), a); near(a.pos, 100 * Math.log(1.1)); near(a.ach, 0); near(a.fin, 1); const z = measures(S(d), B, 100, { a: null, b: null }, buy); assert.deepEqual([z.pos, z.ls], [null, null]); const T = table([a, z, a]); assert.equal(T[1].pos, null); near(T[0].ls, 1); assert.match(line(T[1]), /absent \| absent/);
});
test("neutralité au marché, coûts réels et coût par contrat", () => {
  const w = betaNeutral([0.15, 0.15, -0.15, -0.15], [2, 2, 1, 1]); near(w[0] * 4 + w[2] * 2, 0); near(w.reduce((s, x) => s + Math.abs(x), 0), 0.6); near(betaNeutral([0.3, -0.3], [2.5, 0.3])[0], 0.2); assert.deepEqual(betaNeutral([0.3, 0], [1, 1]), [0.3, 0]);
  const o = { fee: 5, half: 3, missing: 50 }; near(sideCost({ bid1: 1e5, ask1: 2e5 }, 1000, o), 9); assert.equal(sideCost(null, 1, o), 55); assert.equal(sideCost({ bid1: null, ask1: 9 }, 1, o), 55); assert.equal(sideCost({ bid1: 1, ask1: 1 }, 1e6, o), 108);
  const px = Array(40).fill(1), G = { S: { A: { px, f: Array(40).fill(0) } } }, seen = [], x = play(G, [{ t: 5, U: ["A"], w: [0.5] }], { sideBp: (s, t, usd) => { seen.push([s, t, Math.round(usd)]); return 10; }, rf: () => 0 }), y = play(G, [{ t: 5, U: ["A"], w: [0.5] }], { sideBp: 10, rf: () => 0 }); near(x.net, y.net); assert.deepEqual(seen.map((q) => q.slice(0, 2)), [["A", 5], ["A", 12]]); assert.equal(seen[0][2], 5000);
});
