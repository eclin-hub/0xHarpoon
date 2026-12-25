// Portefeuilles relatifs hebdomadaires. t : numéro du jour dont la clôture vient d'être lue ; exécution à l'ouverture t + 2 (24 h plus tard), sortie à t + 9.
const DAY = 864e5, sum = (a) => a.reduce((s, x) => s + x, 0), med = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
export function grid(raw, excluded = []) {
  const names = Object.keys(raw).filter((s) => !excluded.includes(s)).sort(), t0 = Math.min(...names.map((s) => raw[s].days[0][0])), n = Math.max(...names.map((s) => (raw[s].days.at(-1)[0] - t0) / DAY)) + 1, S = {};
  for (const s of names) { const o = Array(n).fill(null), c = Array(n).fill(null), v = Array(n).fill(0), f = Array(n).fill(0); for (const r of raw[s].days) { const i = (r[0] - t0) / DAY; o[i] = r[1]; c[i] = r[4]; v[i] = r[5]; } for (const [t, x] of raw[s].funding) { const i = Math.floor((t - 1 - t0) / DAY); if (i >= 0 && i < n) f[i] += x; } S[s] = { o, c, v, f, px: o.slice() }; let last = null; for (let i = 0; i < n; i++) { if (S[s].px[i] === null) S[s].px[i] = last; if (c[i] !== null) last = c[i]; } }
  return { t0, n, names, S };   // px : ouverture, ou dernière clôture connue si le contrat ne cote plus. f[i] : financement payé pendant le jour i, minuit final compris
}
export const dayOf = (G, iso) => (Date.parse(iso) - G.t0) / DAY;
export const weeks = (G, [a, b]) => { const out = []; for (let t = dayOf(G, a); t <= dayOf(G, b); t += 7) out.push(t); return out; };
export function universe(G, t, k) { const L = []; for (const s of G.names) { const x = G.S[s]; if (t < 90 || !(x.v[t] > 0)) continue; let ok = true; for (let i = t - 90; i <= t; i++) if (x.c[i] === null) { ok = false; break; } if (ok) L.push([s, med(x.v.slice(t - 27, t + 1))]); } return L.sort((a, b) => b[1] - a[1]).slice(0, k).map((x) => x[0]); }
export function features(G, t, U) {
  const R = U.map((s) => { const { c, v, f } = G.S[s], r = Array.from({ length: 28 }, (_, k) => Math.log(c[t - k] / c[t - k - 1])), m = sum(r) / 28, sd = Math.sqrt(sum(r.map((x) => (x - m) ** 2)) / 27), ch = (k) => Math.log(c[t] / c[t - k]) / (sd * Math.sqrt(k)); return { raw28: c[t] / c[t - 28] - 1, v7: ch(7), v28: ch(28), v90: ch(90), vol: sd, fin: (sum(f.slice(t - 6, t + 1)) / 7) * 1e4, ech: sum(v.slice(t - 6, t + 1)) / 7 / (sum(v.slice(t - 27, t + 1)) / 28) }; }), mv = med(R.map((x) => x.vol)), mf = med(R.map((x) => x.fin)); return R.map((x) => ({ ...x, vol: x.vol / mv, fin: x.fin - mf }));
}
// Trois premiers et trois derniers ; un avis égal à ref n'est jamais joué ; places partagées entre ex aequo.
export function weights(score, ref, { slots, weight }) { const w = Array(score.length).fill(0), side = (sg) => { const V = [...new Set(score.filter((x) => sg * (x - ref) > 1e-12))].sort((a, b) => sg * (b - a)); let left = slots; for (const v of V) { if (left <= 0) break; const I = score.flatMap((x, i) => (x === v ? [i] : [])), take = Math.min(1, left / I.length); for (const i of I) w[i] = sg * weight * take; left -= I.length * take; } }; side(1); side(-1); return w; }
// plan : [{ t, U, w }], semaines consécutives. rf(i) : taux du jour i.
export function play(G, plan, { sideBp, rf, delay = 0, capital = 10000, hold = 7 }) {
  let e = 1, top = 1, dd = 0, fees = 0, fund = 0, turn = 0, interest = 0, held = new Map(), engaged = 0, days = 0; const weekly = [];
  // sideBp : un coût unique, ou une fonction (contrat, semaine, montant en $) → pb
  const bill = (L, t, eq) => sum(L.map(([s, q]) => (q ? q * (typeof sideBp === "function" ? sideBp(s, t, q * eq * capital) : sideBp) : 0))) * 1e-4;
  for (const { t, U, w } of plan) {
    const a = t + 2 + delay, e0 = e, want = new Map(U.map((s, i) => [s, w[i]]).filter((x) => x[1])), moves = [...new Set([...want.keys(), ...held.keys()])].map((s) => [s, Math.abs((want.get(s) ?? 0) - (held.get(s) ?? 0))]), trade = sum(moves.map((q) => q[1])); const c = bill(moves, t, e0); e *= 1 - c; fees += c * e0 * capital; turn += trade;
    const base = e, gross = sum([...want.values()].map(Math.abs)), pos = [...want].map(([s, x]) => ({ s, x, p0: G.S[s].px[a] })); let paid = 0, got = 0; engaged += gross;
    for (let i = a; i < a + hold; i++) { for (const q of pos) paid += (q.x * G.S[q.s].px[i]) / q.p0 * G.S[q.s].f[i]; got += Math.max(0, 1 - gross) * rf(i); e = base * (1 + sum(pos.map((q) => q.x * (G.S[q.s].px[i + 1] / q.p0 - 1))) - paid + got); top = Math.max(top, e); dd = Math.max(dd, 1 - e / top); days++; }
    fund += paid * base * capital; interest += got * base * capital; held = new Map(pos.map((q) => [q.s, (q.x * G.S[q.s].px[a + hold]) / q.p0 * (base / e)])); weekly.push(e / e0 - 1);
  }
  const out = sum([...held.values()].map(Math.abs)), last = bill([...held].map(([s, q]) => [s, Math.abs(q)]), plan.at(-1).t + hold, e); fees += last * e * capital; e *= 1 - last; turn += out; return { net: (e - 1) * 100, dd: Math.max(dd, 1 - e / top) * 100, fees, funding: fund, interest, turnover: turn, engaged: (engaged / plan.length) * 100, weekly };
}
export const ahead = (G, t, U, delay = 0, hold = 7) => U.map((s) => G.S[s].px[t + 2 + hold + delay] / G.S[s].px[t + 2 + delay] - 1);
const ranks = (a) => a.map((x) => a.filter((y) => y < x).length + (a.filter((y) => y === x).length - 1) / 2);
export function rankCorr(a, b) { const x = ranks(a), y = ranks(b), m = (a.length - 1) / 2, c = sum(x.map((v, i) => (v - m) * (y[i] - m))), d = Math.sqrt(sum(x.map((v) => (v - m) ** 2)) * sum(y.map((v) => (v - m) ** 2))); return d > 0 ? c / d : 0; }
export function quality(rows) { let b = 0, n = 0, hit = 0, call = 0, neutral = 0; const ic = []; for (const { p, r } of rows) { const m = med(r); p.forEach((q, i) => { const y = r[i] > m ? 1 : 0; b += (q - y) ** 2; n++; if (q === 0.5) neutral++; else { call++; hit += q > 0.5 === (y === 1); } }); ic.push(rankCorr(p, r)); } const m = sum(ic) / ic.length, sd = Math.sqrt(sum(ic.map((x) => (x - m) ** 2)) / (ic.length - 1)); return { n, brier: b / n, gain: 0.25 - b / n, neutral, hitPct: call ? (100 * hit) / call : null, ic: m, icT: (m / sd) * Math.sqrt(ic.length) }; }
export function pairedP(a, b, rnd, { block = 4, draws = 5000 } = {}) { const d = a.map((x, i) => x - b[i]), n = d.length, m = sum(d) / n; let hit = 0; for (let k = 0; k < draws; k++) { let s = 0, c = 0; while (c < n) { const i = Math.floor(rnd() * (n - block + 1)); for (let j = 0; j < block && c < n; j++, c++) s += d[i + j] - m; } if (s / n >= m) hit++; } return (1 + hit) / (1 + draws); }
export function shuffle(L, rnd) { const a = L.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// Lots : semaines d'un même appel aussi éloignées que possible, ordre tiré au hasard ; lignes de chaque tableau mélangées.
export function lots(W, per, rnd) { const L = Math.ceil(W.length / per); return Array.from({ length: L }, (_, d) => shuffle(W.filter((_, j) => j % L === d), rnd)); }
/* ---------- constructions comparées (B2.1) ---------- */
// Chaque côté reçoit gross / 2. scheme « égal » ou « rang » ; plafond par actif, excédent rendu au même côté ; ex aequo : moyenne des places.
export function build(score, ref, { k, scheme, gross = 0.6, cap = 0.18 }) {
  const w = Array(score.length).fill(0), g = Array.from({ length: k }, (_, i) => (scheme === "rang" ? k - i : 1));
  for (const sg of [1, -1]) {
    const V = [...new Set(score.filter((x) => sg * (x - ref) > 1e-12))].sort((a, b) => sg * (b - a)), raw = new Map(); let at = 0; for (const v of V) { if (at >= k) break; const I = score.flatMap((x, i) => (x === v ? [i] : [])), m = sum(I.map((_, j) => g[at + j] ?? 0)) / I.length; for (const i of I) raw.set(i, m); at += I.length; }
    const free = new Set(raw.keys()); let left = gross / 2; while (free.size && left > 1e-12) { const tot = sum([...free].map((i) => raw.get(i))), over = [...free].filter((i) => (left * raw.get(i)) / tot > cap + 1e-12); if (!over.length) { for (const i of free) w[i] = (sg * left * raw.get(i)) / tot; break; } for (const i of over) { w[i] = sg * cap; left -= cap; free.delete(i); } }
  } return w;
}
export function ols(y, x) { const n = y.length, mx = sum(x) / n, my = sum(y) / n, sxx = sum(x.map((v) => (v - mx) ** 2)), b = sum(x.map((v, i) => (v - mx) * (y[i] - my))) / sxx, a = my - b * mx, s2 = sum(y.map((v, i) => (v - a - b * x[i]) ** 2)) / (n - 2); return { alpha: a, beta: b, tAlpha: a / Math.sqrt(s2 * (1 / n + mx ** 2 / sxx)), tBeta: b / Math.sqrt(s2 / sxx) }; }
// Corrélation de rang entre un avis et la suite, une fois retirée la part commune avec z.
export function partialRank(p, r, z) { const a = rankCorr(p, r), b = rankCorr(p, z), c = rankCorr(r, z), d = Math.sqrt((1 - b * b) * (1 - c * c)); return d > 1e-9 ? (a - b * c) / d : 0; }
