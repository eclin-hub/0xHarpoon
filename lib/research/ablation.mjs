// Rejeu d'ablation : scores séparés par groupe d'information, causaux, puis poids prédéfinis. Aucune lecture réseau ici, aucun ordre.
import { fredAvailable } from "../bitemporal.mjs";
export const GROUPS = ["prix", "volatilite", "macro", "financement"], H = 3600e3;
const mean = (a) => { let s = 0; for (const x of a) s += x; return a.length ? s / a.length : 0; }, sd = (a) => { const m = mean(a); let s = 0; for (const x of a) s += (x - m) ** 2; return Math.sqrt(s / (a.length - 1)); };
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Série FRED → fonction de l'heure, à l'heure de publication seulement. null tant que l'historique est trop court.
export function macroAt(id, obs, avail = fredAvailable) {
  const rows = obs.map(([t, v]) => [avail(id, t).t, v]).sort((a, b) => a[0] - b[0]), ch = rows.map((r, i) => (i >= 5 ? r[1] - rows[i - 5][1] : null)); let k = -1, last = -Infinity;
  const score = rows.map((_, i) => { if (i < 255) return null; const s = sd(ch.slice(i - 249, i + 1)); return s > 0 ? -Math.tanh(ch[i] / s) : 0; });
  return (t) => { if (t < last) k = -1; last = t; while (k + 1 < rows.length && rows[k + 1][0] <= t) k++; return k >= 0 && t - rows[k][0] < 6 * 24 * H ? score[k] : null; };
}
// → scores[g][i] connus à la clôture de la bougie i ; null : inconnu, jamais zéro
export function scores({ candles, funding }, macro, barMs = 4 * H) {
  const n = candles.length, c = candles.map((x) => x[4]), r = c.map((x, i) => (i ? Math.log(x / c[i - 1]) : 0)), ok = candles.map((x, i) => !i || x[0] - candles[i - 1][0] === barMs), run = []; for (let i = 0; i < n; i++) run[i] = ok[i] ? (run[i - 1] ?? 0) + 1 : 1;
  const out = Object.fromEntries(GROUPS.map((g) => [g, Array(n).fill(null)])), F = new Map(funding), rate = Array(n).fill(0), missing = Array(n).fill(false), hours = [];
  for (let i = 0; i < n; i++) {
    const end = candles[i][0] + barMs, k = barMs / H;
    for (let h = 1; h <= k; h++) { const x = F.get(candles[i][0] + h * H) ?? null; if (x === null) missing[i] = true; else rate[i] += x; hours.push(x); }
    if (run[i] > 84) { const z = Math.log(c[i] / c[i - 6]) / (sd(r.slice(i - 41, i + 1)) * Math.sqrt(6)); out.prix[i] = Number.isFinite(z) ? Math.tanh(z) : null; const q = Math.log(sd(r.slice(i - 11, i + 1)) / sd(r.slice(i - 83, i + 1))) / 0.35; out.volatilite[i] = Number.isFinite(q) ? -Math.tanh(q) : null; }
    const m = macro.map((f) => f(end)); if (m.every((x) => x !== null)) out.macro[i] = mean(m);
    if (hours.length >= 720) { const L = hours.slice(-720), kn = L.filter((x) => x !== null), d = L.slice(-24).filter((x) => x !== null); if (kn.length >= 684 && d.length >= 22) { const s = sd(kn); out.financement[i] = s > 0 ? -Math.tanh((mean(d) - mean(kn)) / s) : 0; } }
  }
  return { scores: out, rate, missing };
}
// Cible décidée à la clôture i ; null : maintien. Normalisation : la somme des poids vaut toujours 1.
export function targets(sc, w, spec) {
  const n = sc.prix.length, tot = w.reduce((s, x) => s + x, 0), out = Array(n).fill(null); if (!tot) return out.fill(0);
  for (let i = 0; i < n; i++) { let s = 0, ok = true; for (let g = 0; g < GROUPS.length; g++) if (w[g]) { const v = sc[GROUPS[g]][i]; if (v === null) { ok = false; break; } s += (w[g] / tot) * v; } if (ok) out[i] = Math.abs(s) >= spec.band ? Math.sign(s) * spec.size : 0; }
  return out;
}
// Rendement net de chaque bougie j, position décidée à la clôture j-1 et prise à l'ouverture j. Bornes [a, b[ ; départ sans position.
export function run(data, tg, cost, a, b, k = 1) {
  const { candles, rate } = data, net = new Float64Array(b - a); let pos = 0, turn = 0, trades = 0, on = 0;
  for (let j = a; j < b; j++) { const t = j > a ? tg[j - 1] : null, was = pos, prev = j > a ? candles[j - 1][4] : candles[j][1]; if (t !== null && t !== undefined && t !== pos) { turn += Math.abs(t - pos); trades++; pos = t; }
    net[j - a] = was * (candles[j][1] / prev - 1) + pos * (candles[j][4] / candles[j][1] - 1) - pos * rate[j] - Math.abs(pos - was) * cost * k * 1e-4; on += pos !== 0; }
  return { net, turn, trades, exposure: on / (b - a) };
}
export function stats(net) { let e = 1, p = 1, dd = 0; for (const x of net) { e *= 1 + x; p = Math.max(p, e); dd = Math.max(dd, 1 - e / p); } return { net: (e - 1) * 100, dd: dd * 100, vol: sd(net) * Math.sqrt(2190) * 100 }; }
// Achat permanent réduit pour avoir la même volatilité : même risque, aucune décision.
export function witness(data, net, cost, a, b, k = 1) { const u = run(data, Array(b).fill(1), cost, a, b, k).net, s = sd(u) ? sd(net) / sd(u) : 0; return u.map((x) => x * s); }
export function blockCI(x, { blockBars: L, draws }, rnd) { const n = x.length, pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i]; const out = []; for (let d = 0; d < draws; d++) { let s = 0, m = 0; while (m < n) { const l = Math.min(L, n - m), i = Math.floor(rnd() * (n - l + 1)); s += pre[i + l] - pre[i]; m += l; } out.push(s); } out.sort((p, q) => p - q); return [out[Math.floor(draws * 0.025)] * 100, out[Math.floor(draws * 0.975)] * 100]; }
export function allWeights(levels) { const seen = new Map(), go = (w) => { if (w.length === GROUPS.length) { const t = w.reduce((s, x) => s + x, 0); if (t) { const k = w.map((x) => (x / t).toFixed(6)).join(); if (!seen.has(k)) seen.set(k, w); } return; } for (const x of levels) go([...w, x]); }; go([]); return [...seen.values()]; }
export function holm(ps) { const o = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]), out = Array(ps.length); let m = 0; o.forEach(([p, i], k) => { m = Math.max(m, Math.min(1, p * (ps.length - k))); out[i] = m; }); return out; }
// Chance que la meilleure de toutes les variantes fasse aussi bien sans aucun avantage : maximum recentré, mêmes blocs pour toutes.
export function realityCheck(list, { blockBars: L, draws }, rnd) { const n = list[0].length, P = list.map((x) => { const p = new Float64Array(n + 1), m = mean(x); for (let i = 0; i < n; i++) p[i + 1] = p[i] + x[i] - m; return p; }), best = Math.max(...list.map((x) => mean(x) * n)); let hit = 0; for (let d = 0; d < draws; d++) { const B = []; for (let m = 0; m < n; m += L) { const l = Math.min(L, n - m); B.push([Math.floor(rnd() * (n - l + 1)), l]); } let top = -Infinity; for (const p of P) { let s = 0; for (const [i, l] of B) s += p[i + l] - p[i]; if (s > top) top = s; } if (top >= best) hit++; } return (1 + hit) / (1 + draws); }
export const shift = (a, k, from, to) => { const n = to - from, o = a.slice(); for (let i = 0; i < n; i++) o[from + i] = a[from + ((i + k) % n)]; return o; };
