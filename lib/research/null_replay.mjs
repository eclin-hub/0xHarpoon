// Test nul d'une recherche entière et Sharpe corrigé du nombre d'essais. Aucune lecture réseau, aucune réserve.
import { GROUPS, H } from "./ablation.mjs";
export const cut = (D, end) => { const candles = D.candles.slice(0, end), last = candles.at(-1)[0] + 4 * H; return { candles, funding: D.funding.filter(([t]) => t <= last) }; };
// Même signe pour tous les actifs à la même heure : corrélations et grappes de volatilité intactes, direction imprévisible.
export function signs(times, rnd) { return new Map([...times].sort((a, b) => a - b).map((t) => [t, rnd() < 0.5 ? -1 : 1])); }
export function nullWorld(D, S) {
  let c = D.candles[0][1]; const candles = D.candles.map((k, i) => { const s = S.get(k[0]), prev = i ? D.candles[i - 1][4] : k[1], o = c * (1 + s * (k[1] / prev - 1)), e = o * (1 + s * (k[4] / k[1] - 1)); c = e; return [k[0], o, Math.max(o, e), Math.min(o, e), e, k[5]]; }); return { candles, funding: D.funding };
}
const mean = (a) => { let s = 0; for (const x of a) s += x; return s / a.length; };
export function moments(x) { const m = mean(x); let a = 0, b = 0, c = 0, q = 0; for (const v of x) { const d = v - m; q = d * d; a += q; b += q * d; c += q * q; } const n = x.length, v = a / n; return v > 0 ? { n, sr: m / Math.sqrt(a / (n - 1)), skew: b / n / v ** 1.5, kurt: c / n / v ** 2 } : { n, sr: 0, skew: 0, kurt: 3 }; }
export const annual = (sr) => sr * Math.sqrt(2190);
/* ---------- Sharpe corrigé (Bailey, López de Prado) ---------- */
export function cdf(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)), p = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z >= 0 ? 1 - p : p; }
export function quantile(p) { let a = -9, b = 9; for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (cdf(m) < p) a = m; else b = m; } return (a + b) / 2; }
export const effectiveTrials = (r, m) => Math.max(1, Math.max(0, r) + (1 - Math.max(0, r)) * m);
export const expectedMax = (sdSr, n) => (n <= 1 ? 0 : sdSr * ((1 - 0.5772156649) * quantile(1 - 1 / n) + 0.5772156649 * quantile(1 - 1 / (n * Math.E))));
export function deflated({ sr, n, skew, kurt }, sdSr, trials) { const v = 1 - skew * sr + ((kurt - 1) / 4) * sr * sr; return n > 1 && v > 0 ? cdf(((sr - expectedMax(sdSr, trials)) * Math.sqrt(n - 1)) / Math.sqrt(v)) : null; }
// Corrélation moyenne entre toutes les paires, en un passage : variance de la somme des séries réduites.
export function meanCorrelation(list) { const L = list.filter((x) => moments(x).sr !== 0), m = L.length, n = L[0]?.length ?? 0; if (m < 2) return 1; const z = new Float64Array(n); for (const x of L) { const a = mean(x); let s = 0; for (const v of x) s += (v - a) ** 2; s = Math.sqrt(s / n); if (s > 0) for (let i = 0; i < n; i++) z[i] += (x[i] - a) / s; } let q = 0; for (const v of z) q += v * v; return (q / n - m) / (m * (m - 1)); }
/* ---------- la recherche A1, d'un bloc ---------- */
// Seuls les scores tirés du prix changent d'un monde à l'autre : macro, financement et taux payé sont repris tels quels.
export function rescore(D, fixed) {
  const c = D.candles.map((k) => k[4]), n = c.length, r = new Float64Array(n), prix = Array(n).fill(null), volatilite = Array(n).fill(null); for (let i = 1; i < n; i++) r[i] = Math.log(c[i] / c[i - 1]);
  const sd = (i, k) => { let m = 0, s = 0; for (let j = i - k + 1; j <= i; j++) m += r[j]; m /= k; for (let j = i - k + 1; j <= i; j++) s += (r[j] - m) ** 2; return Math.sqrt(s / (k - 1)); }; let seq = 0;
  for (let i = 0; i < n; i++) { seq = !i || D.candles[i][0] - D.candles[i - 1][0] === 4 * H ? seq + 1 : 1; if (seq <= 84) continue; const z = Math.log(c[i] / c[i - 6]) / (sd(i, 42) * Math.sqrt(6)), q = Math.log(sd(i, 12) / sd(i, 84)) / 0.35; prix[i] = Number.isFinite(z) ? Math.tanh(z) : null; volatilite[i] = Number.isFinite(q) ? -Math.tanh(q) : null; }
  return { ...D, rate: fixed.rate, missing: fixed.missing, scores: { ...fixed.scores, prix, volatilite } };
}
// targets puis run en une seule boucle : mêmes nombres, bien plus vite (égalité vérifiée par test).
export function quick(x, spec, cost) {
  const n = x.candles.length, G = GROUPS.map((g) => Float64Array.from(x.scores[g], (v) => (v === null ? NaN : v))), O = Float64Array.from(x.candles, (k) => k[1]), C = Float64Array.from(x.candles, (k) => k[4]), R = Float64Array.from(x.rate), T = new Float64Array(n), k = cost * 1e-4;
  return (weights, a, b) => { const t = weights.reduce((s, v) => s + v, 0), W = weights.map((v) => v / t), on = [0, 1, 2, 3].filter((g) => weights[g]), net = new Float64Array(b - a); for (let i = a; i < b - 1; i++) { let s = 0; for (const g of on) s += W[g] * G[g][i]; T[i] = s !== s ? NaN : Math.abs(s) >= spec.band ? Math.sign(s) * spec.size : 0; }
    let pos = 0; for (let j = a; j < b; j++) { const g = j > a ? T[j - 1] : NaN, was = pos, prev = j > a ? C[j - 1] : O[j]; if (g === g) pos = g; net[j - a] = was * (O[j] / prev - 1) + pos * (C[j] / O[j] - 1) - pos * R[j] - Math.abs(pos - was) * k; } return net; };
}
const growth = (net) => { let e = 1; for (const v of net) e *= 1 + v; return e; };
export function search(D, fixed, spec, W, cost, a0, d1, full = false) {
  const x = rescore(D, fixed), v1 = D.candles.length, go = quick(x, spec, cost), dev = W.map((w) => go(w, a0, d1)); let k = 0, top = -Infinity; dev.forEach((n, i) => { const g = growth(n); if (g > top) { top = g; k = i; } });
  const M = dev.map(moments), best = M[k], val = moments(go(W[k], d1, v1)), srs = M.map((m) => m.sr), ms = mean(srs), sdSr = Math.sqrt(srs.reduce((s, v) => s + (v - ms) ** 2, 0) / (srs.length - 1)), r = meanCorrelation(dev), N = effectiveTrials(r, W.length);
  const base = go(spec.base, a0, v1), z = GROUPS.map((_, g) => { const y = go(spec.base.map((v, q) => (q === g ? 0 : v)), a0, v1), m = moments(base.map((v, i) => v - y[i])); return m.sr * Math.sqrt(m.n); });
  return { devMax: annual(Math.max(...srs)), dev: annual(best.sr), val: annual(val.sr), z: Math.max(...z), rho: r, trials: N, dsr: deflated(best, sdSr, N), dsrAll: deflated(best, sdSr, W.length), ...(full ? { weights: W[k], x } : {}) };
}
// Coût par côté qui annule le gain brut, par régime. Trop peu d'opérations : refus, pas un zéro.
export function costRegimes(x, tg, a, b, minTrades) {
  const c = x.candles, cells = {}; let pos = 0;
  for (let j = a + 1; j < b; j++) {
    const v = x.scores.volatilite[j - 1], past = c.slice(j - 85, j - 1).map((k) => k[5]).sort((p, q) => p - q), key = v === null || past.length < 84 ? null : `${v < 0 ? "volatilité haute" : "volatilité basse"}, ${c[j - 1][5] >= past[42] ? "volume haut" : "volume bas"}`, t = tg[j - 1], was = pos; if (t !== null && t !== undefined) pos = t; if (!key) continue;
    const o = (cells[key] ??= { bars: 0, trades: 0, turn: 0, gross: 0, move: 0 }); o.bars++; o.trades += pos !== was; o.turn += Math.abs(pos - was); o.gross += was * (c[j][1] / c[j - 1][4] - 1) + pos * (c[j][4] / c[j][1] - 1) - pos * x.rate[j]; o.move += Math.abs(c[j][4] / c[j][1] - 1);
  }
  return Object.fromEntries(Object.entries(cells).sort().map(([k, o]) => [k, { bars: o.bars, trades: o.trades, meanMoveBp: (o.move / o.bars) * 1e4, breakevenBp: o.trades >= minTrades ? (o.gross / o.turn) * 1e4 : null, realCostBp: null }]));
}
