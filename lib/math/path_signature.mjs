// Signature de chemin d'ordre 2 : partie antisymétrique = aire signée de Lévy (JS pur, aucune dépendance).
//
// Pour un chemin 2-D (X_t, Y_t), t = 0…n, l'aire de Lévy est
//     A(X, Y) = ½ Σ_{t=0}^{n−1} [ (X_t − X_0)·ΔY_t − (Y_t − Y_0)·ΔX_t ],   ΔY_t = Y_{t+1} − Y_t.
// En incréments (x_s = ΔX_s, y_s = ΔY_s) : A = ½ Σ_{s<t} (x_s·y_t − y_s·x_t) — somme des covariances croisées
// « X avant Y » moins « Y avant X ». D'où la lecture lead-lag (littérature des signatures appliquée au lead-lag, cf.
// Bennett, Cucuringu & Reinert 2022 qui comparent ce type de mesure à la corrélation croisée) :
//     A(X, Y) > 0  → X mène Y ;   A(X, Y) < 0 → Y mène X ;   A(X, Y) = −A(Y, X) exactement.
//
// Bruit : sur un seul long chemin, l'aire de deux browniens indépendants est d'ordre n (comme le signal) — l'estimateur
// n'y converge pas. On l'estime donc par fenêtres courtes (signature fenêtrée) : chemin redémarré à 0 tous les m pas,
// aires moyennées. L'espérance d'une fenêtre de m incréments pour un retard d'un pas et une corrélation ρ vaut ½ρ(m − 1)
// (incréments réduits) : le score normalisé 2·Ā / ((m − 1)·σx·σy) ≈ ρ, borné dans [−1, 1].

const finite = (v) => typeof v === "number" && Number.isFinite(v);

// Aire de Lévy d'un chemin donné par ses points (tableaux de même longueur, au moins 2 points).
export function levyArea(X, Y) {
  const n = Math.min(X?.length ?? 0, Y?.length ?? 0);
  if (n < 2) return 0;
  let a = 0;
  const x0 = X[0], y0 = Y[0];
  for (let t = 0; t < n - 1; t++) a += (X[t] - x0) * (Y[t + 1] - Y[t]) - (Y[t] - y0) * (X[t + 1] - X[t]);
  return a / 2;
}

// Aire de Lévy directement depuis les incréments (chemins partant de 0) : ½ Σ_{s<t} (x_s·y_t − y_s·x_t), en O(n).
export function levyAreaIncrements(dx, dy) {
  const n = Math.min(dx?.length ?? 0, dy?.length ?? 0);
  let a = 0, sx = 0, sy = 0;
  for (let t = 0; t < n; t++) { a += sx * dy[t] - sy * dx[t]; sx += dx[t]; sy += dy[t]; }
  return a / 2;
}

// Chemin cumulé (premier point 0) d'une suite d'incréments
export const cumulative = (d) => { const out = [0]; for (const v of d) out.push(out.at(-1) + v); return out; };
// Incréments d'un chemin (différences successives)
export const increments = (p) => p.slice(1).map((v, i) => v - p[i]);

// Réduction des incréments : moyenne retirée, écart-type 1 (incréments non finis → 0). Écart-type nul → tableau de 0.
export function standardize(d) {
  const v = d.map((x) => (finite(x) ? x : 0)), n = v.length;
  if (n < 2) return v.map(() => 0);
  const m = v.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return sd > 0 ? v.map((x) => (x - m) / sd) : v.map(() => 0);
}

// Score lead-lag fenêtré entre deux suites d'incréments alignées : aires de Lévy sur des fenêtres glissantes de m
// incréments (pas = step), moyennées, normalisées en ≈ corrélation retardée. → { score ∈ [−1, 1], area (moyenne brute
// sur incréments réduits), windows, n } ; score null si moins de 2 fenêtres complètes.
export function leadLagScore(dx, dy, { window = 6, step = 1, standardized = false } = {}) {
  const n = Math.min(dx?.length ?? 0, dy?.length ?? 0), m = Math.max(2, Math.round(window));
  const x = standardized ? dx.slice(0, n) : standardize(dx.slice(0, n)), y = standardized ? dy.slice(0, n) : standardize(dy.slice(0, n));
  let sum = 0, k = 0;
  for (let s = 0; s + m <= n; s += Math.max(1, step)) { sum += levyAreaIncrements(x.slice(s, s + m), y.slice(s, s + m)); k++; }
  if (k < 2) return { score: null, area: null, windows: k, n };
  const area = sum / k;
  return { score: Math.max(-1, Math.min(1, (2 * area) / (m - 1))), area, windows: k, n };
}

// Rendements logarithmiques d'une suite de prix (prix ≤ 0 ou manquants → 0)
export const logReturns = (c) => c.slice(1).map((v, i) => (v > 0 && c[i] > 0 ? Math.log(v / c[i]) : 0));

// Matrice lead-lag antisymétrique M[i][j] = score(i → j) sur des incréments alignés { clé → tableau }.
// → { keys, matrix, leadership (moyenne de chaque ligne : > 0 = meneur net), pairs (triées par |score|, sens meneur → suiveur) }
export function leadLagMatrix(incr, { window = 6, step = 1, minScore = 0 } = {}) {
  const keys = Object.keys(incr).filter((k) => incr[k]?.length >= window * 2);
  const z = Object.fromEntries(keys.map((k) => [k, standardize(incr[k])]));
  const M = keys.map(() => keys.map(() => 0)), pairs = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const n = Math.min(z[keys[i]].length, z[keys[j]].length);
    // alignement sur les dernières valeurs communes
    const r = leadLagScore(z[keys[i]].slice(-n), z[keys[j]].slice(-n), { window, step, standardized: true });
    const s = r.score ?? 0;
    M[i][j] = s; M[j][i] = -s;
    if (r.score != null && Math.abs(s) >= minScore) pairs.push(s >= 0 ? { leader: keys[i], follower: keys[j], score: s } : { leader: keys[j], follower: keys[i], score: -s });
  }
  const leadership = Object.fromEntries(keys.map((k, i) => [k, keys.length > 1 ? M[i].reduce((a, b) => a + b, 0) / (keys.length - 1) : 0]));
  pairs.sort((a, b) => b.score - a.score);
  return { keys, matrix: M, leadership, pairs };
}
