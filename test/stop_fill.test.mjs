// Audit des sorties au niveau exact : signe de l'écart, premier prix négociable, inconnu jamais compté zéro.
import { test } from "node:test";
import assert from "node:assert/strict";
import { auditExit, summarize } from "../lib/research/stop_fill.mjs";
const M = 60e3, cfg = { slippage: 0, fee: 0 }, k = (i, o, h = o, l = o) => ({ t: i * M, o, h, l, c: o }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const T = (x) => ({ T: "X", side: "long", entry: 100, exit: 95, pnl: -50, reason: "stop", tOpen: 0, tClose: 3 * M - 1, ...x });
test("stop franchi puis chute : l'inscription au niveau est trop favorable ; symétrique en short ; objectif dépassé : défavorable", () => {
  const down = [k(0, 100), k(1, 97, 97, 94), k(2, 92), k(3, 90)], r = auditExit(T(), down, M, cfg);
  near(r.gapBp, (5 / 95) * 1e4); near(r.usd, 50); assert.deepEqual([r.touched, Math.round(r.delayMin)], [true, 2]);
  const up = [k(0, 100), k(1, 104, 106, 104), k(2, 108), k(3, 110)];
  near(auditExit(T({ side: "short", exit: 105 }), up, M, cfg).usd, 50); near(auditExit(T({ exit: 105, pnl: 50, reason: "objectif" }), up, M, cfg).usd, -50);
});
test("glissement et frais retirés avant de retrouver niveau et quantité", () => {
  const c = { slippage: 0.0003, fee: 0.00035 }, exit = 95 * (1 - c.slippage), pnl = 10 * (exit - 100) - 10 * c.fee * (exit + 100);
  const r = auditExit(T({ exit, pnl }), [k(0, 100), k(1, 95), k(2, 95), k(3, 95)], M, c); near(r.gapBp, 0); near(r.usd, 0);
});
test("bougie suivante absente ou tardive : inconnu ; trou pendant la détention : « jamais touché » non affirmé", () => {
  assert.equal(auditExit(T(), [k(0, 100), k(1, 94)], M, cfg), null); assert.equal(auditExit(T(), [k(0, 100), k(9, 94)], M, cfg), null);
  assert.equal(auditExit(T(), [k(0, 100), k(1, 99), k(2, 98), k(3, 97)], M, cfg).touched, false);
  assert.equal(auditExit(T(), [k(0, 100), k(2, 98), k(3, 97)], M, cfg).touched, null);
});
test("même actif, sens et cycle : un seul événement ; un seul jour : pas d'intervalle ; vide : null", () => {
  const r = { ...T(), gapBp: 10, usd: 1, touched: true, delayMin: 2 }, s = summarize([r, r, { ...r, T: "Y", gapBp: 20 }], { draws: 50 });
  assert.deepEqual([s.trades, s.events, s.days, s.meanBp, s.gapUsd, s.ciBp], [3, 2, 1, 15, 3, null]); assert.equal(summarize([]), null);
  const two = summarize([r, { ...r, tClose: 864e5 * 3, gapBp: 30 }], { draws: 500 }); assert.deepEqual([two.days, two.ciBp], [2, [10, 30]]);
});
