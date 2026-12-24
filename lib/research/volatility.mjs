// Volatilité, à part de toute direction. rv[t] : variance réalisée de la période t. Chaque prévision h[t] n'utilise que rv[0..t-1].
export const qlike = (h, rv) => (h > 0 && rv > 0 ? rv / h - Math.log(rv / h) - 1 : null);
export function ewma(rv, lambda = 0.94, warm = 22) { const h = Array(rv.length).fill(null); let s = 0; for (let t = 0; t < rv.length; t++) { if (t >= warm) h[t] = s; s = t < warm ? (s * t + rv[t]) / (t + 1) : lambda * s + (1 - lambda) * rv[t]; } return h; }
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; if (Math.abs(M[p][i]) < 1e-14) return null; [M[i], M[p]] = [M[p], M[i]]; for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; } } return M.map((r, i) => r[n] / r[i]); }
// HAR (Corsi 2009) sur les logarithmes : moyennes de 1, 5 et 22 périodes, moindres carrés sur le passé seulement.
export function har(rv, minFit = 60) {
  const l = rv.map((x) => Math.log(x)), m = (t, k) => { let s = 0; for (let i = t - k; i < t; i++) s += l[i]; return s / k; }, X = (t) => [1, m(t, 1), m(t, 5), m(t, 22)], A = Array.from({ length: 4 }, () => Array(4).fill(0)), b = Array(4).fill(0), h = Array(rv.length).fill(null); let n = 0, e2 = 0;
  for (let t = 22; t < rv.length; t++) { const x = X(t); if (n >= minFit) { const w = solve(A, b); if (w) { const f = x.reduce((s, v, i) => s + v * w[i], 0); h[t] = Math.exp(f + (h.k ? e2 / h.k : 0) / 2); e2 += (l[t] - f) ** 2; h.k = (h.k ?? 0) + 1; } } for (let i = 0; i < 4; i++) { b[i] += x[i] * l[t]; for (let j = 0; j < 4; j++) A[i][j] += x[i] * x[j]; } n++; }
  delete h.k; return h;
}
export function compare(rv, models) { const H = Object.entries(models), use = rv.map((_, t) => t).filter((t) => H.every(([, h]) => h[t] !== null && qlike(h[t], rv[t]) !== null)); return { n: use.length, ...Object.fromEntries(H.map(([k, h]) => [k, use.length ? use.reduce((s, t) => s + qlike(h[t], rv[t]), 0) / use.length : null])) }; }
