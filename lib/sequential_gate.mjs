// Porte séquentielle « valide à tout instant » sur le rendement net par trade d'une poche.
// Séquence de confiance à mélange normal auto-normalisée (de la Peña, 1999 ; Howard, Ramdas, McAuliffe & Sekhon, 2021,
// cas « incréments conditionnellement symétriques ») :
//
//   S_n(μ) = Σ (x_i − μ) = n (x̄ − μ),   V_n(μ) = Σ (x_i − μ)² = SS + n (x̄ − μ)²,   ρ = priorStd²
//   E_n(μ) = sqrt(ρ / (V_n(μ) + ρ)) · exp( S_n(μ)² / (2 (V_n(μ) + ρ)) )
//
// Si les x_i − μ sont conditionnellement symétriques (variance inconnue, éventuellement variable dans le temps),
// E_n(μ) est une surmartingale positive d'espérance ≤ 1 ; par l'inégalité de Ville, P(∃ n : E_n(μ) ≥ 1/α) ≤ α,
// quel que soit le nombre de regards sur les données. Un test |t| > 1,96 répété après chaque trade n'a pas cette garantie.
//
// Pourquoi pas une variance « prévisible » plug-in (σ_i² estimée sur les trades 1..i−1) : la garantie exige que σ_i²
// majore la vraie variance conditionnelle. Estimée sur peu de trades, elle la sous-estime souvent ; sur 1 000 trajectoires
// nulles gaussiennes suivies de t = 5 à 120, le taux de faux positifs mesuré allait de 10 % (σ = priorStd) à 63 %
// (σ = 4 × priorStd), au lieu de ≤ 5 %. La forme auto-normalisée n'a pas besoin de connaître la variance.
//
// Ensemble de confiance : { μ : E_n(μ) < 1/α }. E_n dépend de μ par d = x̄ − μ seulement ; avec u = n d² et c = SS + ρ,
// ln E = n u / (2 (c + u)) − ½ ln((c + u) / ρ), croissante jusqu'à u* = (n − 1) c, de maximum (n − 1)/2 − ½ ln(n c / ρ).
// Si ce maximum reste sous ln(1/α), aucun μ n'est rejeté (demi-largeur infinie). Sinon l'intervalle principal est
// [x̄ − h ; x̄ + h] avec n h² = u solution de ln E = ln(1/α) sur [0 ; u*]. Au-delà de u*, E redescend : des μ absurdement
// éloignés (|x̄ − μ| > sqrt(u*/n)) ne sont plus rejetés non plus (limite connue du cas symétrique, ces valeurs supposeraient
// n incréments du même signe) ; seul l'intervalle principal est publié, et la certification exige à la fois 0 hors de celui-ci et E_n(0) ≥ 1/α.
// E_n(0) est la e-valeur contre « rendement net nul » ; E_n(0) = 1/α exactement quand |x̄| = h.
// Module pur : aucune dépendance réseau, interface ni clé.

const finite = (x) => typeof x === "number" && Number.isFinite(x);

export const SEQUENTIAL_DEFAULTS = Object.freeze({ alpha: 0.05, priorStd: 50, minVarianceFloor: 25, minTrades: 5 });

// ln E en fonction de u = n d² (d = x̄ − μ), pour n trades de somme des carrés centrée SS
function logEOfU(u, n, ss, rho) { const v = ss + u + rho; return (n * u) / (2 * v) - 0.5 * Math.log(v / rho); }

// demi-largeur de l'intervalle principal pour (n, SS) donnés
function halfWidthFromStats(n, ss, alpha, rho) {
  if (!(n > 0)) return Infinity;
  const L = Math.log(1 / alpha), c = ss + rho, uStar = (n - 1) * c;
  if (!(n > 1) || logEOfU(uStar, n, ss, rho) < L) return Infinity;
  let lo = 0, hi = uStar; // ln E(lo) < L ≤ ln E(hi), ln E croissante sur [0 ; u*]
  for (let k = 0; k < 200 && hi - lo > 1e-15 * hi; k++) { const mid = (lo + hi) / 2; if (logEOfU(mid, n, ss, rho) < L) lo = mid; else hi = mid; }
  return Math.sqrt(hi / n);
}

export function computeAnytimeNetSequence(netReturns, { alpha = 0.05, priorStd = 50, minVarianceFloor = 25, minTrades = 5 } = {}) {
  const xs = (netReturns || []).filter(finite);
  const n = xs.length;
  const base = { n, alpha, priorStd, minVarianceFloor, minTrades, method: "MELANGE_NORMAL_AUTO_NORMALISE" };
  if (!(alpha > 0 && alpha < 1) || !(priorStd > 0) || !(minVarianceFloor >= 0)) return { ...base, status: "PARAMETRES_INVALIDES" };
  let mean = 0, ss = 0;
  for (let i = 1; i <= n; i++) { const d = xs[i - 1] - mean; mean += d / i; ss += d * (xs[i - 1] - mean); }
  const rho = priorStd * priorStd, halfWidth = halfWidthFromStats(n, ss, alpha, rho);
  const meanNet = n ? mean : null;
  const logE0 = n ? logEOfU(n * mean * mean, n, ss, rho) : 0;
  const csLow = n ? meanNet - halfWidth : -Infinity, csHigh = n ? meanNet + halfWidth : Infinity;
  const enough = n >= minTrades;
  const rejectsZero = logE0 >= Math.log(1 / alpha); // garde-fou : 0 doit être rejeté par E lui-même, pas seulement hors de l’intervalle principal
  const certifiedPositive = enough && rejectsZero && csLow > 0, certifiedNegative = enough && rejectsZero && csHigh < 0;
  const status = !enough ? "ECHANTILLON_INSUFFISANT" : certifiedPositive ? "CERTIFIE_POSITIF" : certifiedNegative ? "CERTIFIE_NEGATIF" : "INDETERMINE";
  return { ...base, meanNet, sampleStd: n > 1 ? Math.sqrt(ss / (n - 1)) : null, halfWidth, csLow, csHigh,
    eValueZero: Math.exp(logE0), logEValueZero: logE0, certifiedPositive, certifiedNegative, varianceProcess: ss + rho, status };
}

// Demi-largeur projetée après n trades de dispersion perTradeStd (SS = (n − 1) · max(plancher, s²)).
export function halfWidthAt(n, perTradeStd, { alpha = 0.05, priorStd = 50, minVarianceFloor = 25 } = {}) {
  if (!(n > 0) || !finite(perTradeStd)) return Infinity;
  return halfWidthFromStats(n, (n - 1) * Math.max(minVarianceFloor, perTradeStd * perTradeStd), alpha, priorStd * priorStd);
}

// Nombre de trades supplémentaires pour que la demi-largeur projetée passe sous |meanNet| (certification du signe),
// en supposant que la moyenne et la dispersion observées se maintiennent : plus petit total N tel que
// h(N) < |meanNet| ≤ h(N − 1), par bissection (h décroît en n, vérifié par les tests sur la plage utile).
export function estimateAdditionalTradesToCertify({ currentN, meanNet, perTradeStd, alpha = 0.05, priorStd = 50, minVarianceFloor = 25, maxTotalTrades = 20000 } = {}) {
  const n0 = Math.max(0, Math.floor(finite(currentN) ? currentN : 0)), target = Math.abs(meanNet);
  const direction = meanNet > 0 ? "POSITIF" : meanNet < 0 ? "NEGATIF" : null;
  const opt = { alpha, priorStd, minVarianceFloor };
  if (!finite(meanNet) || !(target > 0) || !finite(perTradeStd) || !(perTradeStd >= 0)) return { nRemaining: null, totalTrades: null, reachable: false, direction, reason: "MOYENNE_OU_DISPERSION_INVALIDE" };
  const h = (n) => halfWidthAt(n, perTradeStd, opt);
  if (n0 > 0 && h(n0) < target) return { nRemaining: 0, totalTrades: n0, reachable: true, direction, reason: "DEJA_CERTIFIABLE" };
  if (!(h(maxTotalTrades) < target)) return { nRemaining: null, totalTrades: null, reachable: false, direction, reason: "AU_DELA_DU_PLAFOND" };
  let lo = n0, hi = maxTotalTrades; // h(lo) ≥ target (ou lo = 0), h(hi) < target
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (h(mid) < target) hi = mid; else lo = mid; }
  return { nRemaining: hi - n0, totalTrades: hi, reachable: true, direction, reason: "PROJECTION" };
}
