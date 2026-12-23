// Témoin temporel : arithmétique exacte, invariances, refus d'un échantillon court, calibrage sur des mondes sans signal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { timingWitness, witnessStart, fillSeries, WITNESS_CFG } from "../../lib/paper/timing_witness.mjs";
import { cohortScores, warmupBars, witnessSeries, saveCohort } from "../../lib/paper/cohort_ledger.mjs";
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
test("heures manquées comblées par l'ouverture de la bougie ; relevés jamais remplacés ; futur ignoré", () => {
  const k = (h, o) => ({ t: T0 + h * H, o, h: 99, l: 0.5, c: 77 }), tape = { t: [T0 + 600e3, T0 + 2 * H + 600e3], c: [10, 12] }, s = fillSeries(tape, [k(0, 1), k(1, 11), k(2, 1), k(3, 13), k(4, 14)], T0 + 3.5 * H);
  assert.deepEqual([s.c, s.filled], [[10, 11, 12], 1]); assert.deepEqual(s.t.map((t) => Math.floor((t - T0) / H)), [0, 1, 2]);
  assert.deepEqual(tape.c, [10, 12]); assert.deepEqual(fillSeries(null, null, T0), { t: [], c: [], filled: 0 });
});
test("panne des relevés : témoin refusé sur les relevés, mesuré sur les bougies ; tick rapide : dernier témoin gardé", async () => {
  const w = world(11, { edge: 0.3, holes: 2 }), whole = world(11, { edge: 0.3, holes: 2, fill: true }), bp = { blocks: [], exit: { max_hold_hours: w.hold } }, need = warmupBars(bp);
  const acc = (slot, trades) => ({ slot, originalId: slot, blueprint: bp, book: { capital: 1e4, trades } }), tr = w.trades.map((x) => ({ ...x, obs: need, qty: 1, exit: x.entry, pnl: 1, fees: 0, exec: 0 }));
  const c = { version: 2, status: "observing", since: w.since, capital: 1e4, accounts: [acc("A1", tr), acc("A2", [{ ...tr[0], T: "RARE" }]), acc("A3", tr.map((x) => ({ ...x, T: "PM:0x1|Yes" })))] };
  const asked = [], get = async (T, days) => { asked.push([T, days]); if (T === "A3") throw new Error("503"); const s = whole.series[T]; return s.t.map((t, i) => ({ t, o: s.c[i] })); };
  assert.equal(cohortScores(c, { now: w.until, series: w.series }).accounts[0].timing.status, "insuffisant");
  const r = await witnessSeries(c, w.series, get, w.until);
  assert.deepEqual(asked.map((x) => x[0]).sort(), ["A0", "A1", "A2", "A3"]); assert.ok(asked.every((x) => x[1] === 31));   // 700 h ; ni compte trop court, ni Polymarket
  assert.equal(r.problems.length, 1); assert.equal(r.series.A3, w.series.A3); assert.ok(r.series.A0.filled > 0 && w.series.A0.filled === undefined);
  const ok = await witnessSeries(c, w.series, async (T) => whole.series[T].t.map((t, i) => ({ t, o: whole.series[T].c[i] })), w.until), files = {}, F = { cohortJournal: "j", d2Arena: "s", cohortScores: "b", d2ArenaPublic: "v" };
  const store = { readJsonl: async () => [], appendJsonl: async () => {}, readJson: async (f) => files[f] ?? null, writeJson: async (f, x) => { files[f] = structuredClone(x); } };
  await saveCohort(store, F, c, {}, w.until, ok.series); const t = files.b.accounts[0].timing; assert.equal(t.status, "mesuré"); assert.ok(t.p < 0.05);
  await saveCohort(store, F, c, {}, w.until + H / 4); assert.deepEqual(files.b.accounts[0].timing, t); assert.equal(files.b.at, new Date(w.until + H / 4).toISOString());
  await saveCohort(store, F, { ...c, since: c.since + 1 }, {}, w.until + H / 4); assert.equal(files.b.accounts[0].timing.status, "insuffisant");   // autre cohorte : rien repris
});
test("cycle horaire : les noms qu'il emploie pour lire les bougies sont bien importés", async () => {
  const src = (await readFile(new URL("../../scripts/paper.mjs", import.meta.url), "utf8")), imports = [...src.matchAll(/^import \{([^}]*)\}/gm)].flatMap((m) => m[1].split(",").map((x) => x.trim()));
  for (const n of ["COIN", "fetchOhlc", "witnessSeries", "saveCohort"]) assert.ok(imports.includes(n), n);
});
test("cote postérieure à l'arrêt, dans la même heure : ignorée ; p reste 1 et gain 0 (contre-expertise de f46ad73)", () => {
  const n = 30, until = T0 + N * H, names = Array.from({ length: n }, (_, i) => "K" + i), mk = (late) => Object.fromEntries(names.map((T) => { const t = Array.from({ length: N + 1 }, (_, h) => T0 + h * H + 59e3), c = t.map(() => 100); t[N] = late ? until + 59e3 : until; c[N] = late ? 110 : 100; return [T, { t, c }]; }));
  const trades = names.map((T) => tr(N - 1, { T })), o = { since: T0, until, hold: 1 }, a = timingWitness(trades, mk(false), o), b = timingWitness(trades, mk(true), o);
  assert.deepEqual([a.status, a.p, a.grossUsd], ["mesuré", 1, 0]); assert.deepEqual(b, a);
  assert.equal(timingWitness(trades, mk(true), { ...o, until: until + 60e3 }).grossUsd, 3000);   // une minute plus tard, la cote est connue
});
