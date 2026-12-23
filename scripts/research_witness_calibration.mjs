// Calibrage du témoin temporel (lib/paper/timing_witness.mjs) sur des mondes synthétiques : 4 actifs corrélés, volatilité par
// régimes, stratégie de momentum à stop et objectif. Sans signal : part de p ≤ 5 %. Avec signal injecté : puissance.
//   node scripts/research_witness_calibration.mjs [mondes=2000]
import { pathToFileURL } from "node:url";
import { timingWitness } from "../lib/paper/timing_witness.mjs";

const H = 3600e3, T0 = Date.UTC(2026, 0, 1);
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// holes : pannes communes à tous les actifs, en nombre ; holeH : durée en heures. La stratégie ne voit rien pendant une panne.
// fill : heures manquées comblées par un prix public pris un peu avant l'heure de nos relevés
// edge : dérive horaire dans le sens de la position, en écarts-types ; rho : corrélation entre actifs ; drift : tendance commune
export function world(seed, { hours = 700, assets = 4, rho = 0.8, edge = 0, drift = 0, stop = 0.02, take = 0.03, holes = 0, holeH = 6, fill = false } = {}) {
  const u = rng(seed), g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), P = Array.from({ length: assets }, () => [0]), pos = Array(assets).fill(null), trades = [];
  let vol = 0.006;
  const out = new Set(); for (let i = 0; i < holes; i++) { const a = 1 + Math.floor(u() * (hours - holeH)); for (let j = 0; j < holeH; j++) out.add(a + j); }
  for (let h = 1; h <= hours; h++) {
    if (u() < 0.02) vol = u() < 0.5 ? 0.004 : 0.012;
    const m = g();
    for (let k = 0; k < assets; k++) {
      const x = P[k], q = pos[k];
      x.push(x[h - 1] + vol * (Math.sqrt(rho) * m + Math.sqrt(1 - rho) * g() + drift + (q ? edge * q.dir : 0)));
      if (out.has(h)) continue;
      if (q) {
        const gain = q.dir * (x[h] - x[q.h]);
        if (gain < -stop || gain > take || h - q.h >= 24) { trades.push({ T: "A" + k, side: q.dir > 0 ? "long" : "short", entry: Math.exp(x[q.h]), stop: Math.exp(x[q.h] - q.dir * stop), tp: Math.exp(x[q.h] + q.dir * take), tOpen: T0 + q.h * H, tClose: T0 + h * H }); pos[k] = null; }
      } else if (h > 12 && Math.abs(x[h] - x[h - 12]) > 0.02) pos[k] = { h, dir: Math.sign(x[h] - x[h - 12]) };
    }
  }
  const keep = Array.from({ length: hours + 1 }, (_, h) => h).filter((h) => fill || !out.has(h)), seen = (x, h) => Math.exp(out.has(h) ? 0.8 * x[h] + 0.2 * x[h - 1] : x[h]);
  return { trades, series: Object.fromEntries(P.map((x, k) => ["A" + k, { t: keep.map((h) => T0 + h * H), c: keep.map((h) => seen(x, h)) }])), since: T0, until: T0 + hours * H, hold: 24 };
}
export function rejectRate(n, opts, alpha = 0.05, seed0 = 1) {
  let hit = 0, used = 0;
  for (let i = 0; i < n; i++) { const w = world(seed0 + i * 7919, opts), r = timingWitness(w.trades, w.series, w); if (r.p == null) continue; used++; hit += r.p <= alpha; }
  return { worlds: used, refused: n - used, rate: hit / used, se: Math.sqrt(alpha * (1 - alpha) / used) };
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const n = Number(process.argv[2]) || 2000;
  for (const [name, o] of [["sans signal, corrélation 0,8", {}], ["sans signal, corrélation 0", { rho: 0 }], ["sans signal, tendance commune", { drift: 0.05 }], ["sans signal, objectif serré", { rho: 0, stop: 0.05, take: 0.01 }], ["sans signal, une panne de 6 h", { holes: 1 }], ["sans signal, trois pannes de 2 h", { holes: 3, holeH: 2 }], ["sans signal, dix pannes comblées", { holes: 10, fill: true }], ["signal 0,1, dix pannes comblées", { edge: 0.1, holes: 10, fill: true }], ["signal 0,1 écart-type par heure", { edge: 0.1 }], ["signal 0,2", { edge: 0.2 }]])
    console.log(name.padEnd(34), JSON.stringify(rejectRate(n, o)));
}
