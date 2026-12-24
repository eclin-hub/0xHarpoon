import { test } from "node:test";
import assert from "node:assert/strict";
import { rng } from "../lib/research/ablation.mjs";
import { expectedBp, financial, forecastScores, portfolio, proposal, regimeTable, SLOT } from "../lib/research/h4.mjs";
import { compare, ewma, har, qlike } from "../lib/research/volatility.mjs";
const h = (c) => c.repeat(64), near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`), ok = { slot: SLOT * 100, at: SLOT * 100 + 6e4, pUp: 0.6, model: "m", carnet: h("a"), evidence: [{ source: "humaine", hash: h("b"), seenAt: SLOT * 100 - 1 }] }, P = (o) => proposal({ ...ok, ...o });
test("proposition : nombre fini exigé, provenance, créneau, heure et empreintes contrôlés, champs interdits retirés", () => {
  assert.deepEqual(Object.keys(P({ position: 1, cost: 2, result: 3 })), ["type", "slot", "at", "model", "pUp", "evidence", "carnet", "hash"]); assert.equal(P({}).hash, P({ cost: 9 }).hash); const e = ok.evidence[0];
  for (const o of [{ pUp: null }, { pUp: "0.6" }, { pUp: NaN }, { pUp: undefined }, { pUp: true }, { pUp: 1.01 }, { slot: SLOT * 100 + 1 }, { slot: null }, { at: SLOT * 100 - 1 }, { at: SLOT * 101 }, { carnet: "h" }, { model: "" }, { evidence: null }, { evidence: [{ ...e, source: "rumeur" }] }, { evidence: [{ ...e, hash: "x" }] }, { evidence: [{ ...e, seenAt: SLOT * 100 + 1 }] }, { evidence: [e, e] }]) assert.throws(() => P(o), /proposition invalide/, JSON.stringify(o));
});
test("espérance asymétrique : 0,6 avec +1 / -10 pb donne -3,4 pb", () => {
  near(expectedBp(0.6, 1, 10), -3.4); const T = { g: { upBp: 1, downBp: 10, sideBp: 0.5 } }; assert.equal(portfolio(P({}), { regime: "g", table: T, was: 0 }).target, -0.5);
  const M = regimeTable({ asym: [...Array(20).fill(10), ...Array(20).fill(-40)], court: [5], unSens: Array(40).fill(9), sansCoût: [...Array(20).fill(9), ...Array(20).fill(-9)] }, { asym: 2, court: 1, unSens: 1 }); assert.deepEqual(M, { asym: { n: 40, upBp: 10, downBp: 40, sideBp: 2 }, court: null, unSens: null, sansCoût: null });
});
test("portefeuille : aller-retour, position précédente, refus si inconnu ou proposition modifiée", () => {
  const T = { g: { upBp: 50, downBp: 50, sideBp: 5.5 } }, go = (pUp, was, x = {}) => portfolio(P({ pUp }), { regime: "g", table: T, was, ...x }); assert.equal(go(0.6, 0).target, 0, "10 pb attendus ne paient pas 11 pb"); assert.equal(go(0.62, 0).target, 0.5); near(go(0.62, 0).netBp, 0.5 * 12 - 5.5); assert.equal(go(0.3, 0).target, -0.5);
  assert.equal(go(0.55, 0.5).target, 0.5, "garder"); assert.equal(go(0.55, 0.5).turnover, 0); assert.equal(go(0.4, 0.5).target, 0); assert.equal(go(0.2, 0.5).target, -0.5); assert.equal(go(0.5, 0).target, 0);
  for (const r of [go(0.9, null), go(0.9, undefined), go(0.9, 0, { regime: "x" }), go(0.9, 0, { table: { g: { upBp: 50, downBp: 50, sideBp: null } } }), portfolio({ ...P({}), pUp: 0.99 }, { regime: "g", table: T, was: 0 })]) assert.equal(r.target, null);
});
test("scores : fréquence strictement passée, absent jamais neutre, finance à part", () => {
  const R = [1, 1, 0, 1].map((up, k) => ({ slot: k * SLOT, pUp: 0.5, up })), s = forecastScores(R); near(s.brierPast, (0.25 + (2 / 3 - 1) ** 2 + 0.75 ** 2 + (3 / 5 - 1) ** 2) / 4); near(s.brier, 0.25); near(s.logLoss, Math.log(2)); const late = forecastScores(R, { horizonMs: 2 * SLOT }); assert.notEqual(late.brierPast, s.brierPast);
  const m = forecastScores([...R, { slot: 9 * SLOT, pUp: null, up: 1 }, { slot: 10 * SLOT, pUp: "0.5", up: 1 }]); assert.deepEqual([m.n, m.missing], [4, 2]); assert.equal(forecastScores([]).brier, null); assert.ok(Number.isFinite(forecastScores([{ slot: 0, pUp: 0, up: 1 }]).logLoss));
  const f = financial([{ target: 0.5, moveBp: 20 }, { target: null, moveBp: -10 }, { target: -0.5, moveBp: -10 }], 5); assert.deepEqual(f, { grossBp: 10, costBp: 10, netBp: 0, turnover: 2 });
});
test("volatilité : prévisions sans futur, QLIKE nulle si exacte, HAR et EWMA battent une constante quand la volatilité persiste", () => {
  near(qlike(2, 2), 0); assert.ok(qlike(1, 2) > 0); assert.equal(qlike(0, 1), null); const r = rng(5), rv = []; let l = 0; for (let t = 0; t < 600; t++) { l = 0.95 * l + (r() - 0.5); rv.push(Math.exp(l + (r() - 0.5))); } const a = har(rv), b = har([...rv.slice(0, 300), ...rv.slice(300).map((x) => x * 9)]); assert.deepEqual(a.slice(0, 301), b.slice(0, 301)); assert.deepEqual(ewma(rv).slice(0, 301), ewma([...rv.slice(0, 300), ...Array(300).fill(9)]).slice(0, 301));
  const c = compare(rv, { har: a, ewma: ewma(rv), fixe: rv.map(() => 1) }); assert.ok(c.n > 400 && c.har < c.fixe && c.ewma < c.fixe, JSON.stringify(c));
});
