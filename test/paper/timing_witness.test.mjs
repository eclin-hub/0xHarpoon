// Témoin temporel : arithmétique exacte, invariances, refus d'un échantillon court, calibrage sur des mondes sans signal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { timingWitness, witnessStart, WITNESS_CFG } from "../../lib/paper/timing_witness.mjs";
import { cohortScores, warmupBars } from "../../lib/paper/cohort_ledger.mjs";
import { rejectRate, world } from "../../scripts/research_witness_calibration.mjs";

const H = 3600e3, T0 = Date.UTC(2026, 11, 24), N = 400, cfg = { ...WITNESS_CFG, minTrades: 1 };
const ser = (f, x = {}) => ({ t: Array.from({ length: N + 1 }, (_, h) => T0 + h * H + 60e3), c: Array.from({ length: N + 1 }, (_, h) => f(h)), ...x });
const tr = (a, x = {}) => ({ T: "X", side: "long", entry: 100, stop: x.side === "short" ? 200 : 1, tp: null, tOpen: T0 + a * H, ...x }), P = { since: T0, until: T0 + N * H, hold: 1 };

test("saut unique attrapé : seul le vrai moment gagne ; un short perd le même mouvement", () => {
  const s = { X: ser((h) => (h > 100 ? 110 : 100)) }, r = timingWitness([tr(100)], s, { ...P, cfg });
  assert.deepEqual([r.grossUsd, r.median, r.shifts, r.p], [100, 0, N - 95, 1 / (N - 94)]);
  assert.equal(timingWitness([tr(100, { side: "short" })], s, { ...P, cfg }).grossUsd, -100);
});
test("Polymarket : points de cote rapportés au prix d'entrée ; bouclage en fin de période sans mouvement inventé", () => {
  const r = timingWitness([tr(100, { entry: 0.5, stop: 0.01 })], { X: ser((h) => (h > 100 ? 0.6 : 0.5), { kind: "pm" }) }, { ...P, cfg });
  assert.deepEqual([r.grossUsd, r.median, r.q95], [200, 0, 0]);
});
test("stop et objectif rejoués au vrai moment comme aux moments décalés", () => {
  const s = { X: ser((h) => (h > 100 && h <= 102 ? 90 : h > 102 ? 120 : 100)) }, o = { ...P, hold: 5, cfg };
  assert.equal(timingWitness([tr(100)], s, o).grossUsd, 200); assert.equal(timingWitness([tr(100, { stop: 95 })], s, o).grossUsd, -100);
  const r = timingWitness([tr(102, { entry: 90, stop: 80, tp: 95 })], s, o); assert.equal(r.grossUsd, 333.33);
});
test("échantillon court, trades hors période, sans série ou série tardive : refus ou exclusion comptée", () => {
  const s = { X: ser(() => 100), L: { t: [T0 + 9 * H], c: [1] } };
  assert.deepEqual([timingWitness([tr(1)], s, P).status, timingWitness([tr(1)], s, P).p], ["insuffisant", null]);
  assert.equal(timingWitness([tr(1)], s, { since: T0, until: T0 + 290 * H, hold: 1, cfg }).status, "insuffisant");
  const r = timingWitness([tr(1), tr(-3), tr(N), tr(1, { T: "Y" }), tr(1, { T: "L" })], s, { ...P, cfg });
  assert.deepEqual([r.n, r.skipped, r.p], [1, 4, 1]);   // prix constant : aucun moment meilleur qu'un autre
});
test("calibrage : au plus 5 % de faux positifs sans signal (à 3 erreurs types), puissance avec signal", () => {
  for (const o of [{}, { rho: 0, stop: 0.05, take: 0.01 }, { drift: 0.05 }]) { const r = rejectRate(300, o); assert.ok(r.rate <= 0.05 + 3 * r.se, JSON.stringify(r)); }
  assert.ok(rejectRate(60, { edge: 0.2 }).rate > 0.8);
});
test("début de période : garde le plus de trades, le plus ancien à égalité, jamais avant la cohorte", () => {
  const s = { A: { t: [T0] }, B: { t: [T0 + 10 * H] }, C: { t: [T0 + 90 * H] } }, t = (T, h) => ({ T, tOpen: T0 + h * H });
  assert.equal(witnessStart([t("A", 20), t("B", 20), t("B", 30), t("C", 95)], s, T0), T0 + 10 * H);
  assert.equal(witnessStart([t("A", 20)], s, T0 + 5 * H), T0 + 5 * H); assert.equal(witnessStart([t("Z", 1)], s, T0), null);
});
test("bilan de la cohorte : même p que le témoin seul, corrigé du nombre de comptes ; trades d'amorçage exclus ; verdict inchangé", () => {
  const w = world(11, { edge: 0.3 }), bp = { blocks: [], exit: { max_hold_hours: w.hold } }, need = warmupBars(bp), tr = w.trades.map((x) => ({ ...x, obs: need, qty: 1, exit: x.entry, pnl: 1, fees: 0, exec: 0 }));
  const acc = (trades, slot) => ({ slot, originalId: slot, blueprint: bp, book: { capital: 1e4, trades } }), c = { version: 2, status: "observing", since: T0, accounts: [acc(tr.map((x) => ({ ...x })), "A1"), acc(tr.map((x) => ({ ...x, obs: 1 })), "A2")] };
  c.since = w.since; const at = { now: w.until }, [a, b] = cohortScores(c, { ...at, series: w.series }).accounts, r = timingWitness(tr, w.series, w);
  assert.equal(r.status, "mesuré"); assert.deepEqual([a.timing.p, a.timing.pAdj, a.timing.n], [r.p, Math.min(1, 2 * r.p), r.n]);
  assert.deepEqual([b.timing.status, b.timing.pAdj, b.timing.n], ["insuffisant", null, 0]);
  const none = cohortScores(c, at).accounts[0]; assert.deepEqual([none.timing.status, none.timing.from], ["insuffisant", null]); assert.deepEqual([none.net, none.net2x], [a.net, a.net2x]);
});
test("relevés manquants : deux cotes pour 400 h → insuffisant, p null (contre-expertise de f74a843)", () => {
  const now = T0 + 5 * 60e3, trades = Array.from({ length: 30 }, (_, i) => tr(0, { tOpen: now + i * H + 5 * 60e3 }));
  for (const kind of [undefined, "pm"]) {
    const r = timingWitness(trades, { X: { t: [now - 1, now + 31 * H - 60e3], c: [100, 110], kind } }, { since: now, until: now + N * H, hold: 3 });
    assert.deepEqual([r.status, r.p, r.n, r.skipped], ["insuffisant", null, 0, 30]);
  }
});
test("une heure manquée tolérée ; panne de 5 h : trades et décalages qui la touchent écartés, même si le stop aurait coupé avant", () => {
  const cut = (s, a, n) => { const keep = s.t.map((_, h) => h < a || h >= a + n); return { ...s, t: s.t.filter((_, h) => keep[h]), c: s.c.filter((_, h) => keep[h]) }; }, s = ser((h) => 100 + (h % 7)), o = { ...P, hold: 5, cfg };
  const full = timingWitness([tr(100)], { X: s }, o), one = timingWitness([tr(100)], { X: cut(s, 200, 1) }, o), five = timingWitness([tr(100)], { X: cut(s, 200, 5) }, o);
  assert.deepEqual([full.shifts, full.stale, one.shifts, one.stale], [N - 95, 0, N - 95, 0]);
  assert.deepEqual([five.stale, five.shifts], [4 + 5, N - 95 - 9]);   // 4 heures inconnues, plus les 5 heures d'entrée qui y mènent
  assert.equal(timingWitness([tr(100, { stop: 99.99 }), tr(198, { stop: 99.99 })], { X: cut(s, 200, 5) }, o).skipped, 1);
  assert.equal(timingWitness([tr(100)], { X: cut(s, 200, 40) }, o).n, 0);   // moins de 95 % d'heures connues : actif écarté
});
