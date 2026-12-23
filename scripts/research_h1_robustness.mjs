// Solidité de H1 (écart au modèle de barrière) : coûts doublés, retrait des meilleurs trades, dépendance par jour, tests multiples.
//   node scripts/research_alpha_scan.mjs --data=<state> --out=rapport.json && node scripts/research_h1_robustness.mjs rapport.json
// Lecture seule. Coûts doublés : demi-spread d'entrée doublé, et de sortie quand la part est revendue (résolution : pas de sortie).
import { readFileSync } from "node:fs";
import { profitFactor } from "../lib/barrier_edge.mjs";

const T = JSON.parse(readFileSync(process.argv[2], "utf8")).H1.modelGap.oosTrades, TESTS = 30;   // 6 seuils × 5 hypothèses du banc
const net = T.map((x) => x.ret), x2 = T.map((x) => {
  const h = x.spr / 2, c = (x.side > 0 ? x.mid : 1 - x.mid) + h, v = (1 + x.ret) * c, held = Math.abs(v) < 1e-3 || Math.abs(v - 1) < 1e-3;
  return ((held ? Math.round(v) : v - h) - (c + h)) / (c + h);
});
if (!x2.length || !x2.every(Number.isFinite)) throw new Error("trades hors échantillon absents ou incomplets");
const show = (label, r) => console.log(label.padEnd(36), "n", r.length, " net $", (r.reduce((a, b) => a + b, 0) * 100).toFixed(0), " PF", profitFactor(r).toFixed(2));
const rank = [...T.keys()].sort((a, b) => net[b] - net[a]);
for (const k of [0, 1, 2]) { const out = new Set(rank.slice(0, k)), keep = (r) => r.filter((_, i) => !out.has(i)); show(`sans les ${k} meilleurs, coûts simples`, keep(net)); show(`sans les ${k} meilleurs, coûts doublés`, keep(x2)); }
// signes tirés par jour (les trades d'un même jour sont liés) : énumération exacte
const day = T.map((x) => String(x.t).slice(0, 10)), days = [...new Set(day)], by = days.map((d) => x2.reduce((a, r, i) => a + (day[i] === d ? r : 0), 0)), obs = by.reduce((a, b) => a + b, 0);
if (days.length > 20) throw new Error("plus de 20 jours : remplacer l'énumération par un tirage");
let ge = 0; for (let m = 0; m < 2 ** days.length; m++) if (by.reduce((s, b, i) => s + ((m >> i) & 1 ? b : -b), 0) >= obs - 1e-12) ge++;
const p = ge / 2 ** days.length; console.log(`${days.length} jours · p unilatérale ${p.toFixed(3)} · corrigée ×${TESTS} : ${Math.min(1, p * TESTS).toFixed(2)}`);
