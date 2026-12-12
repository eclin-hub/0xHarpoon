/**
 * Décomposition variance continue / composante de saut (Barndorff-Nielsen & Shephard)
 * calculée strictement sur la fenêtre passée [t - lookback, t] (zéro look-ahead).
 *
 * RV = Σ r²  (variance réalisée : diffusion + sauts)
 * BV = (π/2) · n/(n−1) · Σ |r_i|·|r_{i−1}|  (variation bipuissance : insensible aux sauts isolés, car un saut n'entre
 *      qu'en produit avec un rendement voisin ordinaire)
 * jumpShare = max(0, RV − BV) / RV, borné à [0, 1] : part de la variance réalisée attribuée aux sauts.
 *
 * Sur une fenêtre courte, BV est bruitée : jumpShare n'est jamais exactement 0 sous une diffusion pure (son espérance
 * est faiblement positive, sa dispersion de l'ordre de quelques dizaines de points sur 48 rendements). Le seuil 0,35
 * du filtre ex-ante est fixé a priori, pas ajusté sur le banc. Module pur : aucune dépendance d'interface, aucun réseau.
 */

const INV_MU1_SQ = Math.PI / 2; // 1 / (E[|Z|])^2 = pi / 2

export function computeBipowerJumpMetrics(logReturns) {
  if (!Array.isArray(logReturns)) {
    return { n: 0, rv: 0, bv: 0, jumpVar: 0, jumpShare: 0 };
  }
  const clean = logReturns.filter((r) => Number.isFinite(r));
  const n = clean.length;
  if (n < 4) {
    return { n, rv: 0, bv: 0, jumpVar: 0, jumpShare: 0 };
  }

  let rv = 0;
  for (let i = 0; i < n; i++) {
    rv += clean[i] * clean[i];
  }
  if (rv <= 1e-16) {
    return { n, rv: 0, bv: 0, jumpVar: 0, jumpShare: 0 };
  }

  let absPairSum = 0;
  for (let i = 1; i < n; i++) {
    absPairSum += Math.abs(clean[i]) * Math.abs(clean[i - 1]);
  }
  const bv = INV_MU1_SQ * (n / (n - 1)) * absPairSum;
  const jumpVar = Math.max(0, rv - bv);
  const jumpShare = Math.min(1, jumpVar / rv);

  return { n, rv, bv, jumpVar, jumpShare };
}

export function evaluateExAnteEntryGate(
  pastHourlyLogReturns,
  { direction, maxJumpShare = 0.35, shortOnly = false } = {}
) {
  const dir = direction === "short" ? "short" : "long";
  if (shortOnly && dir !== "short") {
    return { allowed: false, reason: "LONG_EXCLUDED_ASYMMETRY", jumpShare: null };
  }
  const metrics = computeBipowerJumpMetrics(pastHourlyLogReturns);
  if (metrics.n < 24) {
    return { allowed: false, reason: "FENETRE_INSUFFISANTE", jumpShare: metrics.jumpShare };
  }
  if (metrics.jumpShare > maxJumpShare) {
    return { allowed: false, reason: "REGIME_DE_SAUT_EX_ANTE", jumpShare: metrics.jumpShare };
  }
  return { allowed: true, reason: null, jumpShare: metrics.jumpShare };
}

/**
 * Rendements logarithmiques horaires STRICTEMENT antérieurs à la clôture d'indice `i` : les `lookback` rendements qui
 * se terminent à la clôture i (le rendement i−1 → i est connu à la clôture i, heure d'entrée ; aucun rendement
 * postérieur). Les prix manquants ou nuls sont sautés.
 */
export function pastLogReturns(closes, i, lookback = 48) {
  const out = [];
  for (let k = Math.max(1, i - lookback + 1); k <= i; k++) {
    const a = closes[k - 1], b = closes[k];
    if (a > 0 && b > 0) out.push(Math.log(b / a));
  }
  return out;
}

/** Part de saut ex-ante à l'indice i (null si la fenêtre a moins de `minN` rendements). */
export function exAnteJumpShare(closes, i, { lookback = 48, minN = 24 } = {}) {
  const m = computeBipowerJumpMetrics(pastLogReturns(closes, i, lookback));
  return m.n >= minN ? m.jumpShare : null;
}
