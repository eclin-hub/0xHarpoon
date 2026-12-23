// Prop Lab : zone de récupération jouet, géométrie des barrières, ré-échantillonnage. Synthétique, aucun réseau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LADDERS, LIFE, ladderTable, plannedLossR, runSignal, drawdowns, breakEvenWinRate, driftlessPass, atLeastOnce, dayOrder, lifecycle } from "../../lib/paper/prop_recovery.mjs";

const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`), zone = { Z: 10, K: 10 }, saw = [100, 90, 100, 90, 100];

test("frontières alternées : tailles 1-3-6-12, brut 1-4-10-22, pertes marquées −1, −3, −7, −15 R", () => {
  const t = ladderTable(LADDERS.full);
  assert.deepEqual([t.map((x) => x.gross), t.map((x) => x.net), t.map((x) => x.lossR)], [[1, 4, 10, 22], [1, -2, 4, -8], [1, 3, 7, 15]]);
  for (const dir of [1, -1]) {
    const r = runSignal(saw.map((x) => 100 + dir * (x - 100)), { ...zone, dir, ladder: LADDERS.full });
    assert.deepEqual(r.mtm.map((x) => x / 10), [0, -1, -3, -7, -15]); assert.deepEqual([r.legs, r.lots, r.reason], [4, 44, "plafond"]);
  }
});
test("latent jamais caché : creux d'équité avant tout trade clos ; signal finalement gagnant, solde sans creux", () => {
  const r = runSignal([100, 90, 100, 90, 100, 110], { ...zone, ladder: [1, 3, 6, 12, 24] });
  assert.deepEqual([r.reason, r.pnl, r.worst], ["objectif", 10, -150]);   // −15 R marqués, puis +1 R
  assert.deepEqual(drawdowns([r], 1000), { equity: 150, balance: 0 });
});
test("même risque prévu : 1 R, 3 R et 15 R ramenés au même montant ; frais sur tous les lots, aller et retour", () => {
  assert.deepEqual(Object.values(LADDERS).map(plannedLossR), [1, 3, 15]);
  for (const ladder of Object.values(LADDERS)) {
    const unit = 600 / (plannedLossR(ladder) * 10); close(runSignal(saw, { ...zone, ladder, unit }).pnl, -600);
    const c = runSignal(saw, { ...zone, ladder, unit, cost: 0.5 }); close(c.pnl, -600 - 0.5 * c.lots);
  }
});
test("gap : exécution au prix observé, perte plus grande que prévue ; arrêt de perte et plafond d'exposition", () => {
  assert.equal(runSignal([100, 60, 60], { ...zone, ladder: [1] }).pnl, -40);
  const k = runSignal(saw, { ...zone, ladder: LADDERS.full, maxLoss: 60 }); assert.deepEqual([k.reason, k.pnl, k.legs], ["arrêt de perte", -70, 3]);
  const g = runSignal(saw, { ...zone, ladder: LADDERS.full, maxGross: 5 }); assert.deepEqual([g.reason, g.pnl, g.legs], ["plafond", -30, 2]);
  assert.equal(runSignal([100, 97], { ...zone, ladder: [1], cost: 1 }).pnl, -5); assert.throws(() => runSignal([1, 2], { Z: 0, K: 1, ladder: [1] }), RangeError);
});
test("géométrie : 80 contre 40 exige 66,7 % ; 64 % perd 3,2 points ; 4 essais à 49,8 % donnent 93,6 % si indépendants", () => {
  close(breakEvenWinRate(80, 40), 2 / 3); close(breakEvenWinRate(80, 40, 1), 81 / 120); close(0.64 * 40 - 0.36 * 80, -3.2);
  close(atLeastOnce(0.498, 4), 0.936, 6e-4); close(driftlessPass(3000, 2000), 0.4); close(driftlessPass(3000, 2000, "trailing"), Math.exp(-1.5)); close(driftlessPass(3000, 2000, "capped"), Math.exp(-1) * 2 / 3);
});
test("blocs : journées entières, consécutives, tirage reproductible ; chronologie intacte", () => {
  const rnd = () => { let i = 0; const v = [0.1, 0.5, 0.9, 0.3]; return () => v[i++ % 4]; };
  assert.deepEqual(dayOrder("chrono", 50, 4, null, 7), [7, 8, 9, 10]);
  const b = dayOrder(5, 50, 12, rnd()); assert.deepEqual(b, dayOrder(5, 50, 12, rnd())); assert.ok(b.every((x, i) => i % 5 === 0 || x === b[i - 1] + 1));
  assert.equal(new Set(dayOrder("iid", 50, 4, rnd())).size, 4); assert.throws(() => dayOrder("iid", 3, 4, rnd()), RangeError);
});
test("cycle : latent du jour compté, essais à la suite, frais de chaque essai, deux retraits au plus, nets du partage", () => {
  const up = [[0, 1000]], dip = [[0, -2500, 1000]], n = (d) => Array(400).fill(0).map(() => d[0]), o = Array.from({ length: 400 }, (_, i) => i);
  const w = lifecycle(n(up), o); assert.deepEqual([w.passes, w.payouts.length, w.fees], [[true], 2, 198]);
  // retrait 1 : 5 000 $ de gain en 5 jours, moitié retirée ; retrait 2 : +2 000 $ et 5 jours gagnants depuis 52 500 $
  close(w.payouts[0], 2500 * 0.9); close(w.payouts[1], 7500 * 0.5 * 0.9); close(w.net, w.payouts[0] + w.payouts[1] - 198);
  const l = lifecycle(n(dip), o); assert.deepEqual([l.passes, l.funded, l.net], [[false, false, false, false], false, -4 * LIFE.attemptFee]);
});
