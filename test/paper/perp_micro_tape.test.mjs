// Journal horaire OI / funding / impact (perp_micro_tape.mjs) et bascule du signal sur la vraie variation d'OI à 7 jours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { updateMicroTape, tapeCoverageDays, alignTapeOi, impactHalfSpread, emptyTape, rowsOf, encodeTape, TAPE_STORAGE_V2, TAPE_CFG } from "../../lib/paper/perp_micro_tape.mjs";
import { oiForSignal, detectFundingUnwind, HL_BASE_FUNDING } from "../../lib/capacity_frontier.mjs";
import { capacityScan } from "../../lib/paper/capacity_scan.mjs";

const H = 3600e3, DAY = 86400e3, T0 = Date.UTC(2026, 11, 1, 0, 10);
const mk = (coin, vol, oi = 1e7, extra = {}) => ({ coin, mark: 10, mid: 10.001, vol, oi, funding: HL_BASE_FUNDING, impact: [9.99, 10.01], ...extra });

test("journal : top N crypto par volume, une ligne par heure (le second relevé de l'heure remplace), colonnes fixes", () => {
  const markets = { A: mk("A", 5e8), B: mk("B", 3e8), C: mk("C", 1e6), "xyz:NVDA": mk("xyz:NVDA", 9e9), Z: mk("Z", 0) };
  let t = updateMicroTape(null, markets, T0, { ...TAPE_CFG, topN: 2 });
  assert.equal(t.version, 2); assert.deepEqual(t.columns, [...TAPE_STORAGE_V2]); assert.deepEqual(Object.keys(t.symbols), ["A", "B"]);
  assert.deepEqual(t.hours, [T0 / 1000]); assert.deepEqual(t.symbols.A[0], [0, 1e4, 1250, 5e5, 10.001, -100, -1100, 900]);
  assert.deepEqual(rowsOf(t, "A")[0], [T0, 1e7, 0.0000125, 5e8, 10, 10.001, 9.99, 10.01]);
  t = updateMicroTape(t, { A: mk("A", 5e8, 2e7) }, T0 + 20 * 60e3, { ...TAPE_CFG, topN: 2 });       // même heure
  assert.equal(t.symbols.A.length, 1); assert.equal(rowsOf(t, "A")[0][1], 2e7); assert.equal(rowsOf(t, "B")[0][0], T0);
  t = updateMicroTape(t, { A: mk("A", 5e8, 3e7) }, T0 + H, { ...TAPE_CFG, topN: 2 });
  assert.equal(t.symbols.A.length, 2);
  assert.equal(updateMicroTape(t, {}, T0 + 2 * H).updatedAt, t.updatedAt);                       // sans marchés : inchangé
  const noImp = updateMicroTape(null, { A: mk("A", 5e8, 1e7, { impact: [0, 0], mid: null }) }, T0);
  assert.deepEqual(rowsOf(noImp, "A")[0].slice(4), [10, null, null, null]);                        // sans mid : mark brut gardé
});

test("rétention glissante de 60 jours, couverture en jours, demi-spread d'impact", () => {
  let t = emptyTape();
  for (let d = 0; d <= 70; d++) t = updateMicroTape(t, { A: mk("A", 5e8) }, T0 + d * DAY);
  assert.equal(t.symbols.A.length, 61); assert.equal(rowsOf(t, "A")[0][0], T0 + 10 * DAY); assert.equal(t.hours.length, 61);
  assert.equal(tapeCoverageDays(t, "A"), 60); assert.equal(tapeCoverageDays(t), 60); assert.equal(tapeCoverageDays(null), 0);
  assert.ok(Math.abs(impactHalfSpread(t, "A") - 0.02 / 20) < 1e-12); assert.equal(impactHalfSpread(t, "NOPE"), null);
});

test("v1 déjà écrit sur state : relu tel quel, migré en v2 au cycle suivant, précision conservée, taille réduite", () => {
  const v1 = { version: 1, columns: ["available_ts"], updatedAt: "x", symbols: { A: [[T0, 2148280000, 0.000018233, 2333130000, 47587.9, 47588.4, 47587.9, 47588.9]] } };
  assert.deepEqual(rowsOf(v1, "A"), v1.symbols.A); assert.equal(tapeCoverageDays(v1, "A"), 0);
  const v2 = updateMicroTape(v1, { A: mk("A", 5e8, 2.2e9, { mark: 47600, mid: 47600.5, impact: [47600, 47601] }) }, T0 + H);
  assert.equal(v2.version, 2); assert.equal(v2.symbols.A.length, 2);
  const [r0] = rowsOf(v2, "A");
  assert.equal(r0[0], T0); assert.ok(Math.abs(r0[1] / 2148280000 - 1) < 1e-6); assert.ok(Math.abs(r0[2] - 0.000018233) < 1e-8);
  for (const k of [4, 6, 7]) assert.ok(Math.abs(r0[k] / v1.symbols.A[0][k] - 1) < 2e-6, String(k));            // ≤ 0,02 pb
  const many = {}; for (let s = 0; s < 60; s++) many["S" + s] = Array.from({ length: 48 }, (_, h) => [T0 + h * H + 417, 1234567890 * (1 + s / 100), 0.0000125 + h * 1e-7, 987654321, 1.23456 + h / 1e4, 1.23461 + h / 1e4, 1.23441 + h / 1e4, 1.23481 + h / 1e4]);
  const big1 = JSON.stringify({ version: 1, symbols: many }).length, big2 = JSON.stringify(encodeTape(many)).length;
  assert.ok(big2 < 0.6 * big1, `${big2} / ${big1}`);
});

test("alignement : dernier relevé au plus tard à t, vieux d'au plus 2 h, sinon NaN (aucun relevé futur)", () => {
  let t = emptyTape();
  for (const h of [0, 1, 2, 6]) t = updateMicroTape(t, { A: mk("A", 5e8, 1e7 + h * 1e5) }, T0 + h * H);     // 6 chiffres significatifs gardés
  const ts = [T0 - H, T0, T0 + 1.5 * H, T0 + 4 * H, T0 + 4.5 * H, T0 + 6 * H];
  const oi = alignTapeOi(t, "A", ts);
  assert.ok(Number.isNaN(oi[0])); assert.equal(oi[1], 1e7); assert.equal(oi[2], 1.01e7); assert.equal(oi[3], 1.02e7);
  assert.ok(Number.isNaN(oi[4])); assert.equal(oi[5], 1.06e7);
});

test("bascule à 7 jours : repli sur le funding avant, vraie contraction d'OI après", () => {
  const B = HL_BASE_FUNDING, f = Array(300).fill(B); for (let k = 200; k < 204; k++) f[k] = 6 * B; f[204] = B;
  const flatOi = Array(300).fill(1e6);
  assert.deepEqual(oiForSignal(flatOi, 6.9), { oi: null, mode: "proxy" });
  assert.equal(detectFundingUnwind(f, { oi: oiForSignal(flatOi, 6.9).oi }).length, 1);              // repli : signal
  const real = oiForSignal(flatOi, 7);
  assert.equal(real.mode, "oi"); assert.equal(detectFundingUnwind(f, { oi: real.oi }).length, 0);      // OI plat : pas de contraction
  assert.equal(oiForSignal(Array(300).fill(NaN), 30).mode, "proxy");
});

test("scanner : couverture du journal publiée, part de saut ex-ante et mode d'OI par actif éligible", () => {
  const n = 200, c = Array.from({ length: n }, (_, i) => 10 * Math.exp(0.004 * Math.sin(i * 1.3))), t = Array.from({ length: n }, (_, i) => T0 + i * H);
  const series = { NEAR: { t, c, funding: Array(n).fill(HL_BASE_FUNDING) } };
  const markets = { BTC: mk("BTC", 3e9), ETH: mk("ETH", 2e9), SOL: mk("SOL", 1e9), HYPE: mk("HYPE", 9e8), ZEC: mk("ZEC", 8e8), NEAR: mk("NEAR", 3e7) };
  let tape = emptyTape(); for (let h = 0; h < 8 * 24; h++) tape = updateMicroTape(tape, markets, T0 + h * H);
  const d = capacityScan({ markets, series, books: { NEAR: { bids: [[9.999, 5]], asks: [[10.001, 5]] } }, tape, now: T0 + n * H });
  assert.equal(d.tape.needDays, 7); assert.ok(d.tape.days > 7.9); assert.equal(d.tape.symbols, 6);
  const r = d.frontier[0];
  assert.equal(r.symbol, "NEAR"); assert.equal(r.oiMode, "oi"); assert.ok(r.jumpShare >= 0 && r.jumpShare <= 1); assert.ok(r.impactHalfSpread > 0);
  assert.equal(capacityScan({ markets, series, books: { NEAR: { bids: [[9.999, 5]], asks: [[10.001, 5]] } }, now: 0 }).frontier[0].oiMode, "proxy");
});
