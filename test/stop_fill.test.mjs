// Audit des sorties au niveau exact : signe de l'écart, premier prix négociable, inconnu jamais compté zéro.
import { test } from "node:test";
import assert from "node:assert/strict";
import { auditExit, summarize, replayExit, compareCadences } from "../lib/research/stop_fill.mjs";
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
const F = 5 * M, five = (px, low = {}) => px.map((o, i) => ({ t: i * F, o, h: o, l: low[i] ?? o, c: o }));
test("cadence : premier relevé au-delà du niveau ; ordre déposé au niveau ; long et short symétriques ; objectif : gain en plus", () => {
  const down = five([100, 98, 96, 94, 92, 90, 88, 86, 84, 82, 80, 78, 76]), t = T({ tClose: 12 * F }), at = (m, x = t, k = down) => replayExit(x, k, F, cfg, m);
  near(at([30]).bp, (7 / 95) * 1e4); near(at([30]).usd, 70); assert.equal(at([30]).delayMin, 15); near(at([15, 45]).usd, 10); near(at([10]) ? 1 : 0, 0);
  near(at(null).usd, 10);                                                                 // l'ouverture a sauté le niveau
  near(at(null, t, five([100, 98, 96, 94], { 2: 93 })).usd, 0);                           // touché dans la bougie : niveau
  near(at([30], T({ side: "short", exit: 105, tClose: 12 * F }), down.map((k) => ({ ...k, o: 200 - k.o, h: 200 - k.l, l: 200 - k.h }))).usd, 70);
  near(at([30], T({ reason: "objectif", exit: 105, pnl: 50, tClose: 12 * F }), down.map((k) => ({ ...k, o: 200 - k.o, h: 200 - k.l, l: 200 - k.h }))).usd, 70);
});
test("cadence : contact d'avant l'entrée ignoré, trou ou niveau jamais revu : inconnu ; comparaison appariée", () => {
  const t = T({ tOpen: 1, tClose: 5 * F }), k = five([90, 100, 100, 94, 100, 100, 100]);
  assert.equal(replayExit(t, k, F, cfg, [15]).delayMin, 0); assert.equal(replayExit(t, k, F, cfg, [20]), null);
  assert.equal(replayExit(t, five([100, 100, 94, 94, 94]).filter((_, i) => i !== 3), F, cfg, [20]), null);
  const c = (a, b) => ({ a: a && { bp: a, usd: 1, delayMin: 0 }, b: b && { bp: b, usd: 1, delayMin: 0 } }), row = (T0, cad) => ({ T: T0, side: "long", tClose: 1, cad });
  const r = compareCadences([row("X", c(10, 4)), row("X", c(10, 4)), row("Y", c(20, null))], ["a", "b"], "a", { draws: 10 });
  assert.deepEqual([r.events, r.excluded, r.cadences.b.vsRefBp, r.cadences.b.ciBp], [1, 1, -6, null]); assert.equal(compareCadences([], ["a"], "a"), null);
});
