// Filtre de Kalman à vitesse constante (pur) — gène KalmanRegimeFilter (04/12/2026).
// État [niveau, vitesse] du log-prix, F = [[1, 1], [0, 1]], H = [1, 0], Q = q·I, R = r_t (variance d'observation).
// Repris du modèle « Kalman Constant-Velocity Trend » de londonstrategicedge/lse-terminal (MIT, backtest/starters.py),
// rendu invariant d'échelle : r_t = variance glissante des rendements 1 barre (fournie par l'appelant), q_t = ratio · r_t ;
// le gain ne dépend que du ratio q/R. Sorties par barre : niveau filtré, vitesse filtrée, innovation (observation − prédiction)
// et sa variance S = P11 + R (innovation réduite = résidu / √S).
export function kalmanCV(z, { ratio = 1e-3, r = null } = {}) {
  const n = z.length, level = new Array(n).fill(null), velocity = new Array(n).fill(null), innov = new Array(n).fill(null), innovVar = new Array(n).fill(null);
  let i0 = z.findIndex((x) => x != null && Number.isFinite(x));
  if (i0 < 0) return { level, velocity, innov, innovVar };
  let x = z[i0], v = 0, p11 = 1, p12 = 0, p22 = 1, init = false;
  for (let i = i0; i < n; i++) {
    const R = r ? r[i] : 1;
    if (!(R > 0) || z[i] == null || !Number.isFinite(z[i])) { level[i] = init ? x : null; velocity[i] = init ? v : null; continue; }
    if (!init) { p11 = R * 10; p12 = 0; p22 = R; init = true; level[i] = x; velocity[i] = 0; continue; }
    const q = ratio * R;
    // prédiction
    x += v; p11 += 2 * p12 + p22 + q; p12 += p22; p22 += q;
    // mise à jour
    const s = p11 + R, k1 = p11 / s, k2 = p12 / s, e = z[i] - x;
    innov[i] = e; innovVar[i] = s;
    x += k1 * e; v += k2 * e;
    p22 -= k2 * p12; p12 -= k1 * p12; p11 -= k1 * p11;
    level[i] = x; velocity[i] = v;
  }
  return { level, velocity, innov, innovVar };
}
