// Comptes virtuels indépendants : un compte, une règle, un capital. Prévision, taille et tenue de compte sont trois étapes séparées.
import { rng } from "./ablation.mjs";
export const DAY_BARS = 6, YEAR = Math.sqrt(2190);
const sum = (a) => a.reduce((s, x) => s + x, 0), clamp = (x, m) => Math.max(-m, Math.min(m, x));
export function sigma4h(c, i, n = 42) { let m = 0, s = 0; const r = []; for (let k = 0; k < n; k++) { const v = Math.log(c[i - k] / c[i - k - 1]); r.push(v); m += v; } m /= n; for (const v of r) s += (v - m) ** 2; return Math.sqrt(s / (n - 1)); }
// Jours de décision : B blocs de D jours, au milieu de tranches égales de [a, b[ ; la sortie du dernier jour tient dans la tranche.
export function calendar(a, b, { blocks: B, daysPerBlock: D }) { const L = (b - a) / B, len = D * DAY_BARS; if (L < len + 2) throw new Error("tranche trop courte"); return Array.from({ length: B }, (_, k) => { const s = a + Math.floor(k * L + (L - len - 2) / 2); return Array.from({ length: D }, (_, d) => s + d * DAY_BARS); }); }
// Lots : dans un même bloc, 8 jours au moins entre deux situations d'un appel. Ordre tiré au hasard.
export function batches(cal, seed, gap = 8) { const rnd = rng(seed), out = []; for (let d = 0; d < gap; d++) { const L = cal.flatMap((days) => days.filter((_, j) => j % gap === d)); for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } out.push(L); } return out; }
export function checkForecast(f, kind) { const n = (v, a, b) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b; return !!f && n(f.p, 0, 1) && (kind === "score" ? n(f.score, -1, 1) : n(f.up, 0, 6) && n(f.down, 0, 6)); }
/* ---------- taille : espérance, coûts, position précédente ---------- */
// ctx : sd (volatilité du jour, en pb), fund (financement attendu sur l'horizon, en pb, payé par l'acheteur), side (coût d'un côté, en pb), max, was
export const edgeBp = (f, ctx) => (f.p * f.up - (1 - f.p) * f.down) * ctx.sd - ctx.fund;
export const SIZING = {
  seuil: (f, x) => { const e = edgeBp(f, x); return Math.abs(e) > 2 * x.side ? Math.sign(e) * x.max : 0; },
  fraction: (f, x) => { const e = edgeBp(f, x), t = clamp((0.25 * (e / 1e4)) / (x.sd / 1e4) ** 2, x.max); const v = (x.sd / 1e4) ** 2, u = (q) => (q * e) / 1e4 - 2 * q * q * v; return u(t) - u(x.was) > (Math.abs(t - x.was) * x.side) / 1e4 ? t : null; },
  bande: (f, x) => (Math.abs(f.score) >= 0.3 ? Math.sign(f.score) * x.max : 0),
};
/* ---------- tenue de compte ---------- */
// interest : « libre » rémunère la part non investie au taux D.rf (par bougie), « tout » rémunère tout le capital ; null : rien, comme dans B1.
// decide(i, was) → taille voulue, ou null pour garder (les bornes de risque s'appliquent quand même). Décision à la clôture i, exécution à l'ouverture i + 1 + delay.
export function account(D, cal, decide, { side, capital = 10000, maxSize = 0.5, maxVol = 0.4, stop = 0.1, delay = 0, mult = 1, interest = null }) {
  const c = D.candles, C = c.map((k) => k[4]), curve = [], daily = [], pos = []; let e = 1, top = 1, dd = 0, fees = 0, fund = 0, trades = 0, on = 0, bars = 0, cut = 1, earned = 0;
  for (const days of cal) {
    let q = 0; const plan = new Map(days.map((i) => [i + 1 + delay, i])), first = days[0] + 1, end = days.at(-1) + 1 + DAY_BARS;
    let d0 = e; for (let j = first; j < end; j++) {
      let r = q * (c[j][1] / C[j - 1] - 1); const i = plan.get(j);
      if (i !== undefined) { const want = decide(i, q / cut), lim = Math.min(maxSize * cut, maxVol / (D.sig?.[i] ?? sigma4h(C, i)) / YEAR); { const t = clamp(want === null ? q : want * cut, lim), m = Math.abs(t - q); if (m > 1e-9) { r -= m * side * mult * 1e-4; fees += m * side * mult * 1e-4 * e * capital; trades++; q = t; } } pos.push(q); }
      r += q * (c[j][4] / c[j][1] - 1) - q * D.rate[j]; if (interest) { const g = (interest === "tout" ? 1 : 1 - Math.abs(q)) * D.rf[j]; r += g; earned += g * e * capital; } fund += q * D.rate[j] * e * capital;
      if (j === end - 1 && q) { r -= Math.abs(q) * side * mult * 1e-4; fees += Math.abs(q) * side * mult * 1e-4 * e * capital; trades++; }
      on += q !== 0; bars++; e *= 1 + r; top = Math.max(top, e); dd = Math.max(dd, 1 - e / top); if (1 - e / top >= stop) cut = 0.5; if ((j - first) % DAY_BARS === DAY_BARS - 1) { daily.push(e / d0 - 1); d0 = e; } curve.push(e);
    }
  }
  return { net: (e - 1) * 100, dd: dd * 100, fees, funding: fund, interest: earned, trades, exposure: (on / bars) * 100, reduced: cut < 1, daily, pos, final: e * capital };
}
export function cashNet(D, cal, bill) { let e = 1; for (const days of cal) for (const i of days) { const t = D.candles[i][0] + 4 * 3600e3, y = bill.findLast(([d]) => d + 2 * 864e5 <= t); if (!y) return null; e *= 1 + y[1] / 100 / 365; } return (e - 1) * 100; }
/* ---------- qualité des prévisions, séparée du gain ---------- */
export const outcome = (D, i) => D.candles[i + 1 + DAY_BARS] ? D.candles[i + 1 + DAY_BARS][1] / D.candles[i + 1][1] - 1 : null;
export function forecastQuality(D, days, F, from) {
  const C = D.candles.map((k) => k[4]), R = days.map((i) => ({ i, f: F.get(i), r: outcome(D, i) })).filter((x) => x.f && x.r !== null); let b = 0, ref = 0, hit = 0, e0 = 0, em = 0, n2 = 0;
  // fréquence passée : jours dont l'issue était connue à la clôture i, depuis le début de la tranche connue
  for (const { i, f, r } of R) { let up = 1, n = 2; for (let k = i - 7; k >= from; k -= DAY_BARS) { up += outcome(D, k) > 0; n++; } const y = r > 0 ? 1 : 0; b += (f.p - y) ** 2; ref += (up / n - y) ** 2; hit += f.p !== 0.5 && (f.p > 0.5) === (y === 1); if (f.up !== undefined) { const s = sigma4h(C, i) * Math.sqrt(DAY_BARS); em += Math.abs(Math.abs(r) / s - (y ? f.up : f.down)); e0 += Math.abs(Math.abs(r) / s - 0.8); n2++; } }
  const n = R.length; return { n, brier: b / n, brierPast: ref / n, brierGain: (ref - b) / n, hitPct: (hit / n) * 100, meanP: sum(R.map((x) => x.f.p)) / n, spreadP: Math.sqrt(sum(R.map((x) => (x.f.p - 0.5) ** 2)) / n), sizeErr: n2 ? em / n2 : null, sizeErrFlat: n2 ? e0 / n2 : null };
}
// Mêmes prévisions, jours mélangés : ce que la règle gagne sans information sur le jour.
export function permuted(days, F, play, real, draws, rnd) { const V = days.map((i) => F.get(i)); let hit = 0; for (let d = 0; d < draws; d++) { const p = V.slice(); for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } if (play(new Map(days.map((x, k) => [x, p[k]]))) >= real) hit++; } return (1 + hit) / (1 + draws); }
