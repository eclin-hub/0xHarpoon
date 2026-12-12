import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimateSquareRootImpact, scoreCapacityTier, partitionLiquidityFrontier, stratumOf, percentile, trailingFeatures,
  fundingZ, detectFundingUnwind, netTradeReturn, jumpFrequency, FRONTIER_SIGNAL, HL_BASE_FUNDING,
} from "../lib/capacity_frontier.mjs";

const close = (a, b, eps = 1e-12) => Math.abs(a - b) <= eps;

test("impact en racine carrée : c·σ·√(Q/V), quadrupler l'ordre double l'impact, entrées invalides → Infinity", () => {
  const I = estimateSquareRootImpact({ orderUsd: 1000, dailyVolumeUsd: 10_000_000, dailyVol: 0.05 });
  assert.ok(close(I, 0.7 * 0.05 * Math.sqrt(1e-4)));                                   // 3,5 points de base
  assert.ok(close(estimateSquareRootImpact({ orderUsd: 4000, dailyVolumeUsd: 1e7, dailyVol: 0.05 }), 2 * I));
  assert.ok(close(estimateSquareRootImpact({ orderUsd: 1000, dailyVolumeUsd: 4e7, dailyVol: 0.05 }), I / 2));
  assert.equal(estimateSquareRootImpact({ orderUsd: 1000, dailyVolumeUsd: 1e7, dailyVol: 0 }), 0);
  for (const bad of [{ orderUsd: 0, dailyVolumeUsd: 1e7, dailyVol: 0.05 }, { orderUsd: 1000, dailyVolumeUsd: 0, dailyVol: 0.05 }, { orderUsd: 1000, dailyVolumeUsd: 1e7, dailyVol: -1 }])
    assert.equal(estimateSquareRootImpact(bad), Infinity);
  // asymétrie de capacité : 20 M$ par signal sur un actif à 30 M$/jour coûtent ~140 fois plus, par dollar, que 1 000 $
  const big = estimateSquareRootImpact({ orderUsd: 20e6, dailyVolumeUsd: 30e6, dailyVol: 0.06 }), small = estimateSquareRootImpact({ orderUsd: 1000, dailyVolumeUsd: 30e6, dailyVol: 0.06 });
  assert.ok(close(big / small, Math.sqrt(20e3), 1e-9)); assert.ok(big > 0.03);
});

test("note de capacité : coût total, edge net, ratio ajusté des sauts et motif de rejet", () => {
  const s = scoreCapacityTier({ symbol: "NEAR", dailyVolumeUsd: 20e6, dailyVol: 0.06, halfSpread: 0.0002, grossEdgePerTrade: 0.01, tailJump99: 0.02, volumeRank: 7 });
  const imp = 0.7 * 0.06 * Math.sqrt(1000 / 20e6);
  assert.ok(close(s.impactOneWay, imp)); assert.ok(close(s.totalCost, 0.0009 + 0.0004 + 2 * imp));
  assert.ok(close(s.netEdge, 0.01 - s.totalCost)); assert.ok(close(s.jumpAdjustedRatio, s.netEdge / 0.02));
  assert.equal(s.eligible, true); assert.equal(s.rejectReason, null); assert.equal(s.rank, 7); assert.ok(close(s.participation, 5e-5));
  assert.equal(scoreCapacityTier({ dailyVolumeUsd: 1e6, dailyVol: 0.05, halfSpread: 0.0001 }).rejectReason, "VOLUME_TROP_FAIBLE");
  assert.equal(scoreCapacityTier({ dailyVolumeUsd: 1e7, dailyVol: 0.05, halfSpread: 0.003 }).rejectReason, "SPREAD_TROP_LARGE");
  assert.equal(scoreCapacityTier({ dailyVolumeUsd: 6e6, dailyVol: 0.05 }, { orderUsd: 20_000 }).rejectReason, "PARTICIPATION_TROP_ELEVEE");
  const empty = scoreCapacityTier(null);
  assert.equal(empty.eligible, false); assert.equal(empty.impactOneWay, Infinity); assert.equal(empty.participation, Infinity); assert.equal(empty.rejectReason, "VOLUME_TROP_FAIBLE");
  assert.equal(scoreCapacityTier({ dailyVolumeUsd: 1e7, dailyVol: 0.05, grossEdgePerTrade: 0.01 }).jumpAdjustedRatio, 0);   // sans mesure de queue
});

test("partition : rang par volume, top5 entier, frontière éligible triée par ratio, queue = rangs > 5 non éligibles ; date reproductible", () => {
  const mk = (symbol, v, extra = {}) => ({ symbol, dailyVolumeUsd: v, dailyVol: 0.05, halfSpread: 0.0003, grossEdgePerTrade: 0.01, tailJump99: 0.02, ...extra });
  const assets = [mk("A", 3e9), mk("B", 8e8), mk("C", 2e8, { halfSpread: 0.01 }), mk("D", 1.5e8), mk("E", 1e8), mk("F", 3e7, { tailJump99: 0.05 }), mk("G", 2e7, { tailJump99: 0.01 }),
    mk("H", 2e6), mk("I", 1e7, { halfSpread: 0.004 })].reverse();
  const P = partitionLiquidityFrontier(assets, { now: Date.UTC(2026, 11, 12, 15) });
  assert.deepEqual(P.top5.map((s) => s.symbol), ["A", "B", "C", "D", "E"]);                // C reste top5 malgré son spread
  assert.deepEqual(P.midFrontier.map((s) => s.symbol), ["G", "F"]);                          // queue plus fine → ratio plus haut
  assert.deepEqual(P.illiquidTail.map((s) => [s.symbol, s.rejectReason]), [["I", "SPREAD_TROP_LARGE"], ["H", "VOLUME_TROP_FAIBLE"]]);
  assert.equal(P.evaluatedAt, "2026-12-12T00:00:00.000Z");
  assert.deepEqual([...P.top5, ...P.midFrontier, ...P.illiquidTail].map(stratumOf).sort(), ["illiquidTail", "illiquidTail", "midFrontier", "midFrontier", "top5", "top5", "top5", "top5", "top5"]);
  // edges nets négatifs : la queue la plus épaisse ne doit pas remonter (le ratio brut l'y pousserait)
  const neg = partitionLiquidityFrontier([mk("A", 5e9), mk("B", 4e9), mk("C", 3e9), mk("D", 2e9), mk("E", 1e9), mk("FAT", 3e7, { grossEdgePerTrade: 0, tailJump99: 0.08 }), mk("THIN", 3e7, { grossEdgePerTrade: 0, tailJump99: 0.01 })], { now: 0 });
  assert.ok(neg.midFrontier[0].jumpAdjustedRatio < neg.midFrontier[1].jumpAdjustedRatio);           // THIN a le ratio brut le plus bas…
  assert.deepEqual(neg.midFrontier.map((s) => s.symbol), ["THIN", "FAT"]);                           // … mais passe devant
  assert.deepEqual(partitionLiquidityFrontier(null, { now: 0 }), { top5: [], midFrontier: [], illiquidTail: [], evaluatedAt: "1970-01-01T00:00:00.000Z" });
});

test("caractéristiques glissantes : volume journalier, volatilité journalière, saut du centile 99", () => {
  assert.equal(percentile([], 0.5), null); assert.equal(percentile([3, 1, 2], 0.5), 2); assert.ok(close(percentile([0, 10], 0.99), 9.9));
  const n = 200, closes = [], notional = [];
  for (let i = 0; i < n; i++) { closes.push(100 * Math.exp((i % 2 ? 1 : -1) * 0.01 * (i > 0))); notional.push(1e6); }
  const f = trailingFeatures(closes, notional, n - 1);
  assert.ok(close(f.dailyVolumeUsd, 24e6, 1e-6));
  assert.ok(f.dailyVol > 0.019 * Math.sqrt(24) && f.dailyVol < 0.021 * Math.sqrt(24));       // rendements ±2 % alternés
  assert.ok(close(f.tailJump99, 0.02, 1e-9));
  assert.equal(trailingFeatures(closes, notional, 50), null);                                  // historique trop court
});

test("z du funding : fenêtre précédente seule, plancher de l'écart-type sur un funding plat", () => {
  const flat = Array(200).fill(HL_BASE_FUNDING);
  flat[180] = HL_BASE_FUNDING * 5;
  assert.ok(close(fundingZ(flat, 180), 4));                                                     // (5 − 1)·base / plancher = 4
  assert.equal(fundingZ(flat, 100), null);
  assert.ok(close(fundingZ(flat, 179), 0));
});

test("signal : excès puis dégonflement → entrée contre la foule ; sans dégonflement, rien ; pas de chevauchement ; OI réel exigé quand il existe", () => {
  const B = HL_BASE_FUNDING, f = Array(400).fill(B);
  for (let k = 200; k < 204; k++) f[k] = 6 * B;                                                // excès positif 4 h
  f[204] = B;                                                                                   // dégonflement à 204
  for (let k = 210; k < 214; k++) f[k] = 6 * B;                                                // second excès pendant la tenue : ignoré
  for (let k = 300; k < 345; k++) f[k] = -5 * B;                                               // excès négatif qui ne se dégonfle pas dans les 12 h
  const ev = detectFundingUnwind(f);
  assert.equal(ev.length, 1);
  assert.deepEqual({ iPeak: ev[0].iPeak, iEntry: ev[0].iEntry, dir: ev[0].dir, oiProxy: ev[0].oiProxy }, { iPeak: 200, iEntry: 204, dir: -1, oiProxy: true });
  // avec une série d'open interest : la même entrée n'est retenue que si l'OI a baissé d'au moins 3 %
  const oiFlat = Array(400).fill(1e6), oiDown = oiFlat.map((x, i) => (i >= 204 ? 0.95e6 : x));
  assert.equal(detectFundingUnwind(f, { oi: oiFlat }).length, 0);
  const e2 = detectFundingUnwind(f, { oi: oiDown });
  assert.equal(e2.length, 1); assert.equal(e2[0].oiProxy, false);
  // excès négatif qui se dégonfle : achat
  const g = Array(300).fill(B); for (let k = 200; k < 203; k++) g[k] = -4 * B; g[203] = B;
  assert.equal(detectFundingUnwind(g)[0].dir, 1);
  // paramètres figés
  assert.ok(Object.isFrozen(FRONTIER_SIGNAL)); assert.equal(FRONTIER_SIGNAL.hold, 24);
});

test("rendement net : prix, funding encaissé par le short, coûts déduits ; entrées invalides → null", () => {
  const r = netTradeReturn({ dir: -1, entryPx: 100, exitPx: 98, fundingSum: 0.001, halfSpread: 0.0005, impactOneWay: 0.0002 });
  assert.ok(close(r.price, 0.02)); assert.ok(close(r.carry, 0.001)); assert.ok(close(r.cost, 0.0009 + 0.001 + 0.0004));
  assert.ok(close(r.net, 0.021 - 0.0023));
  const l = netTradeReturn({ dir: 1, entryPx: 100, exitPx: 100, fundingSum: 0.001 });
  assert.ok(close(l.net, -0.001 - 0.0009));                                                      // le long paie le funding
  assert.equal(netTradeReturn({ dir: 0, entryPx: 1, exitPx: 1 }), null); assert.equal(netTradeReturn({ dir: 1, entryPx: 0, exitPx: 1 }), null);
});

test("fréquence des sauts au-delà d'un seuil commun", () => {
  assert.deepEqual(jumpFrequency([0.01, -0.05, 0.002, 0.06, NaN], 0.04), { n: 4, jumps: 2, freq: 0.5 });
  assert.deepEqual(jumpFrequency([], 0.04), { n: 0, jumps: 0, freq: null });
});
