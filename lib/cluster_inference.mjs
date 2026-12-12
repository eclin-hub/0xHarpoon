/**
 * Inférence robuste aux clusters bidimensionnels (Cameron, Gelbach & Miller, 2011),
 * taille d'échantillon effective de Kish et règle de verdict pré-enregistrée
 * sans faille sur petits échantillons.
 *
 * Moyenne d'un échantillon de rendements de trades : la variance « par cluster » somme les écarts à la moyenne dans chaque
 * paquet (jour, actif) avant de les élever au carré, si bien que des trades d'un même jour ou d'un même actif ne comptent
 * plus comme des tirages indépendants. CGM : Var(jour) + Var(actif) − Var(jour ∩ actif), projetée vers le haut sur le plus
 * grand des deux regroupements simples (jamais moins prudente que l'un d'eux). N_eff de Kish = (Σ W_g)² / Σ W_g².
 * Module pur : aucune dépendance d'interface, aucun réseau, aucune clé ; réutilisable pour tout backtest.
 */

export function computeClusterEffectiveN(items, keyFn, weightFn = () => 1) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  const bucketWeights = new Map();
  let totalWeight = 0;

  for (let i = 0; i < items.length; i++) {
    const w = Number(weightFn(items[i], i));
    if (!Number.isFinite(w) || w <= 0) continue;
    const key = String(keyFn(items[i], i));
    bucketWeights.set(key, (bucketWeights.get(key) || 0) + w);
    totalWeight += w;
  }

  if (totalWeight <= 0) return 0;
  let sumSq = 0;
  for (const wg of bucketWeights.values()) {
    sumSq += wg * wg;
  }
  return sumSq > 0 ? (totalWeight * totalWeight) / sumSq : 0;
}

function clusterMeanVariance(items, values, mean, keyFn) {
  const n = items.length;
  const sums = new Map();
  for (let i = 0; i < n; i++) {
    const key = String(keyFn(items[i], i));
    sums.set(key, (sums.get(key) || 0) + (values[i] - mean));
  }
  const clusters = sums.size;
  if (n <= 1 || clusters <= 1) {
    return { variance: 0, clusters };
  }
  let sumSq = 0;
  for (const sg of sums.values()) {
    sumSq += sg * sg;
  }
  const variance = (clusters / (clusters - 1)) * (sumSq / (n * n));
  return { variance, clusters };
}

export function computeTwoWayClusterStats(
  observations,
  { valueFn, timeKeyFn, entityKeyFn }
) {
  const valid = [];
  const values = [];
  for (let i = 0; i < (Array.isArray(observations) ? observations.length : 0); i++) {
    const v = Number(valueFn(observations[i], i));
    if (!Number.isFinite(v)) continue;
    valid.push(observations[i]);
    values.push(v);
  }

  const n = valid.length;
  if (n === 0) {
    return {
      n: 0,
      mean: 0,
      se: 0,
      tStat: 0,
      ci95Low: 0,
      ci95High: 0,
      timeClusters: 0,
      entityClusters: 0,
      nEffTime: 0,
      nEffEntity: 0,
      nEffMin: 0,
    };
  }

  const mean = values.reduce((acc, v) => acc + v, 0) / n;
  const byTime = clusterMeanVariance(valid, values, mean, timeKeyFn);
  const byEntity = clusterMeanVariance(valid, values, mean, entityKeyFn);
  const byBoth = clusterMeanVariance(
    valid,
    values,
    mean,
    (item, idx) => `${timeKeyFn(item, idx)}\u0000${entityKeyFn(item, idx)}`
  );

  const cgmRaw = byTime.variance + byEntity.variance - byBoth.variance;
  const variance = Math.max(0, cgmRaw, byTime.variance, byEntity.variance);
  const se = Math.sqrt(variance);
  const tStat = se > 0 ? mean / se : 0;
  const ci95Low = mean - 1.96 * se;
  const ci95High = mean + 1.96 * se;

  const nEffTime = computeClusterEffectiveN(valid, timeKeyFn);
  const nEffEntity = computeClusterEffectiveN(valid, entityKeyFn);

  return {
    n,
    mean,
    se,
    tStat,
    ci95Low,
    ci95High,
    timeClusters: byTime.clusters,
    entityClusters: byEntity.clusters,
    nEffTime,
    nEffEntity,
    nEffMin: Math.min(nEffTime, nEffEntity),
  };
}

export function evaluateFalsificationVerdict({
  pre,
  post,
  minEffectiveN = 20,
  placeboPValue = null,
} = {}) {
  if (Number.isFinite(placeboPValue) && placeboPValue >= 0.05) {
    return { verdict: "REJETER", reason: "ECHEC_TEST_PLACEBO" };
  }
  const negPre =
    Number.isFinite(pre?.ci95High) &&
    pre.ci95High < 0 &&
    (pre.nEffMin || 0) >= minEffectiveN;
  const negPost =
    Number.isFinite(post?.ci95High) &&
    post.ci95High < 0 &&
    (post.nEffMin || 0) >= minEffectiveN;
  if (negPre || negPost) {
    return { verdict: "REJETER", reason: "ECART_NEGATIF_SIGNIFICATIF" };
  }
  const bothPassed =
    (pre?.nEffMin || 0) >= minEffectiveN &&
    (post?.nEffMin || 0) >= minEffectiveN &&
    Number.isFinite(pre?.ci95Low) &&
    pre.ci95Low > 0 &&
    Number.isFinite(post?.ci95Low) &&
    post.ci95Low > 0 &&
    Number.isFinite(placeboPValue) &&
    placeboPValue < 0.05;
  if (bothPassed) {
    return { verdict: "PROMOUVOIR_EN_D1", reason: "VALIDATION_DOUBLE_PERIODE_CGM" };
  }
  return { verdict: "EN_OBSERVATION", reason: "ECHANTILLON_EFFECTIF_INSUFFISANT" };
}
