// Puissance du futur test du consensus : combien de jours avant de pouvoir conclure ? Synthétique : aucun compte, aucun résultat réel.
// Seules les dispersions quotidiennes viennent du marché (bougies publiques Hyperliquid, 365 jours clos au 22/12/2026, 12 perps).
import { pathToFileURL } from "node:url";
import { computeAnytimeNetSequence, halfWidthAt } from "../lib/sequential_gate.mjs";
export const P = Object.freeze({
  basketSd: 316, btcBeta: 0.71, btcResidSd: 123,   // pb par jour ; BTC = 0,71 × panier + résidu
  residSd: 160,                                     // médiane du mouvement propre d'un actif, panier retiré
  bets: 2.76,                                       // paris effectifs rapportés pour 200 poches
  turnover: 0.5, tradeCostBp: 6,                    // part du capital échangée par jour ; frais 4,5 pb + écart, par dollar échangé
  alpha: 0.05 / 6, priorStdBp: 120,                 // rang 2 de la règle 0,05 / (k(k+1))
});
const Z80 = 0.8416;
// Capital investi une fois, réparti également. hit : part des paris quotidiens dans le bon sens, marché retiré.
export function excess(hit, { p = P, costs = 1, beta = 0, versus = "neutre" } = {}) {
  const mean = (2 * hit - 1) * Math.sqrt(2 / Math.PI) * p.residSd - p.turnover * p.tradeCostBp * costs, own = p.residSd ** 2 / p.bets;
  const market = versus === "BTC" ? ((beta - p.btcBeta) * p.basketSd) ** 2 + p.btcResidSd ** 2 : versus === "panier" ? ((beta - 1) * p.basketSd) ** 2 : 0;
  return { mean, sd: Math.sqrt(own + market) };
}
// Premier jour où la borne basse dépasse zéro dans 80 % des cas (approximation normale) ; null au-delà du plafond.
export function daysToConclude({ mean, sd }, { p = P, cap = 20000 } = {}) {
  const ok = (n) => mean - (Z80 * sd) / Math.sqrt(n) > halfWidthAt(n, sd, { alpha: p.alpha, priorStd: p.priorStdBp });
  if (!(mean > 0) || !ok(cap)) return null;
  let lo = 1, hi = cap; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ok(m)) hi = m; else lo = m; }
  return hi;
}
// Plus petite part de paris gagnants détectable en n jours, au millième près.
export function minHit(n, o = {}) { for (let h = 501; h < 1000; h++) { const d = daysToConclude(excess(h / 1000, o), o); if (d !== null && d <= n) return h / 1000; } return null; }
export function rng(seed) { let a = seed >>> 0; const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()); }
// Contrôle par simulation, queues épaisses (Student 5) : part des trajectoires certifiées à un regard mensuel quelconque avant n jours.
export function simulate({ mean, sd }, n, { p = P, runs = 400, seed = 7 } = {}) {
  const g = rng(seed); let pass = 0;
  for (let r = 0; r < runs; r++) {
    const xs = [];
    for (let i = 1; i <= n; i++) {
      let c = 0; for (let k = 0; k < 5; k++) c += g() ** 2;
      xs.push(mean + (sd * g() * Math.sqrt(0.6)) / Math.sqrt(c / 5));
      if ((i % 28 === 0 || i === n) && computeAnytimeNetSequence(xs, { alpha: p.alpha, priorStd: p.priorStdBp, minTrades: 28 }).certifiedPositive) { pass++; break; }
    }
  }
  return pass / runs;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hits = [0.51, 0.52, 0.53, 0.55, 0.58], row = (f) => Object.fromEntries(hits.map((h) => [`${Math.round(h * 100)} %`, f(h)]));
  const d = (h, o) => daysToConclude(excess(h, o), o) ?? "> 54 ans ou jamais";
  console.log("Gain net attendu, pb par jour"); console.table({ "coûts ×1": row((h) => +excess(h).mean.toFixed(1)), "coûts ×2": row((h) => +excess(h, { costs: 2 }).mean.toFixed(1)) });
  console.log("Jours pour conclure, 80 % de puissance");
  console.table(Object.fromEntries([1, 2].flatMap((costs) => [["marché retiré", {}], ["écart brut à BTC", { versus: "BTC" }], ["écart brut au panier", { versus: "panier" }]].map(([n, o]) => [`${n}, coûts ×${costs}`, row((h) => d(h, { ...o, costs }))]))));
  console.log("Marché retiré, coûts ×2, selon le nombre de paris effectifs"); console.table(Object.fromEntries([1, 2.76, 10, 30].map((bets) => [bets, row((h) => d(h, { costs: 2, p: { ...P, bets } }))])));
  console.log("Marché retiré, coûts ×2, selon la rotation quotidienne"); console.table(Object.fromEntries([0.1, 0.5, 1].map((turnover) => [turnover, row((h) => d(h, { costs: 2, p: { ...P, turnover } }))])));
  console.log("Part de paris gagnants détectable en un an, marché retiré, coûts ×2"); console.table(Object.fromEntries([1, 2.76, 10, 30].map((bets) => [bets, minHit(365, { costs: 2, p: { ...P, bets } })])));
  const x = excess(0.55, { costs: 2 }), n = daysToConclude(x);
  console.log(JSON.stringify({ controle: { jours: n, puissanceSimulee: simulate(x, n), faussesAlertesSansAvantage: simulate({ mean: 0, sd: x.sd }, 1092) } }));
}
