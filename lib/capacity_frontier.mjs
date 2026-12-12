/**
 * Frontière de capacité : sépare les actifs trop saturés (top liquide) et les actifs trop creux (impact + sauts
 * destructeurs) pour un petit capital. Module pur : aucune dépendance d'interface, aucun réseau, aucune clé.
 *
 * Loi d'impact en racine carrée : un ordre Q sur un marché de volume journalier V et de volatilité journalière σ coûte
 * I(Q) ≈ c·σ·√(Q/V) par jambe (c de l'ordre de l'unité ; 0,7 par défaut). Coût aller-retour d'un ticket :
 * frais aller-retour + 2 demi-spreads + 2·I(Q).
 *
 * Le signal de déséquilibre testé par scripts/research_capacity_frontier.mjs est défini ici, avec des paramètres figés
 * a priori et identiques pour toutes les strates (FRONTIER_SIGNAL) :
 *   excès de funding normalisé : z = (f − moyenne glissante 168 h) / max(écart-type, plancher), |z| ≥ 2,5 et
 *   |f| ≥ 2 × le taux de base Hyperliquid (0,00125 %/h) ; puis contraction du positionnement : dans les 12 h, le funding
 *   revient à |z| ≤ 1 alors que l'open interest baisse. L'API publique n'a pas d'historique d'open interest : quand la
 *   série d'OI est absente, la contraction est approchée par le seul dégonflement du funding (oiProxy = true, noté).
 *   Position contre la foule (short après un excès positif), tenue 24 h, funding encaissé ou payé compris.
 */

const DAY_MS = 86_400_000;
const H_MS = 3_600_000;
export const HL_BASE_FUNDING = 0.0000125;             // taux horaire de base Hyperliquid (intérêt seul, prime nulle)

export function estimateSquareRootImpact({
  orderUsd,
  dailyVolumeUsd,
  dailyVol,
  impactCoeff = 0.7,
}) {
  if (!(orderUsd > 0) || !(dailyVolumeUsd > 0) || !(dailyVol >= 0)) {
    return Infinity;
  }
  return impactCoeff * dailyVol * Math.sqrt(orderUsd / dailyVolumeUsd);
}

export function scoreCapacityTier(
  asset,
  {
    orderUsd = 1000,
    feeRoundTrip = 0.0009,
    impactCoeff = 0.7,
    minDailyVolumeUsd = 5_000_000,
    maxHalfSpread = 0.0025,
    maxParticipation = 0.002,
  } = {}
) {
  const dailyVolumeUsd = Number(asset?.dailyVolumeUsd) || 0;
  const dailyVol = Math.max(0, Number(asset?.dailyVol) || 0);
  const halfSpread = Math.max(0, Number(asset?.halfSpread) || 0);
  const grossEdgePerTrade = Number(asset?.grossEdgePerTrade) || 0;
  const tailJump99 = Math.max(0, Number(asset?.tailJump99) || 0);

  const participation = dailyVolumeUsd > 0 ? orderUsd / dailyVolumeUsd : Infinity;
  const impactOneWay = estimateSquareRootImpact({
    orderUsd,
    dailyVolumeUsd,
    dailyVol,
    impactCoeff,
  });
  const totalCost = feeRoundTrip + 2 * halfSpread + 2 * impactOneWay;
  const netEdge = grossEdgePerTrade - totalCost;
  // ratio net ajusté des sauts : edge net rapporté au saut horaire du centile 99 ; sans mesure de queue, 0 (non classable)
  const jumpAdjustedRatio = tailJump99 > 0 ? netEdge / tailJump99 : 0;

  const eligible =
    dailyVolumeUsd >= minDailyVolumeUsd &&
    halfSpread <= maxHalfSpread &&
    participation <= maxParticipation &&
    Number.isFinite(netEdge);

  return {
    symbol: String(asset?.symbol || ""),
    rank: Number(asset?.volumeRank) || null,
    eligible,
    dailyVolumeUsd,
    dailyVol,
    halfSpread,
    tailJump99,
    participation,
    impactOneWay,
    totalCost,
    grossEdgePerTrade,
    netEdge,
    jumpAdjustedRatio,
    rejectReason: eligible
      ? null
      : dailyVolumeUsd < minDailyVolumeUsd
        ? "VOLUME_TROP_FAIBLE"
        : halfSpread > maxHalfSpread
          ? "SPREAD_TROP_LARGE"
          : "PARTICIPATION_TROP_ELEVEE",
  };
}

/**
 * Ordre de la frontière. Le ratio netEdge / saut p99 ne classe correctement que des edges positifs : avec un edge net
 * négatif, une queue plus épaisse rapproche le ratio de 0 et ferait monter l'actif le plus dangereux. Edges positifs
 * d'abord, par ratio décroissant ; puis edges nuls ou négatifs, par edge net décroissant, puis queue la plus fine.
 */
export function frontierOrder(a, b) {
  const pa = a.netEdge > 0, pb = b.netEdge > 0;
  if (pa !== pb) return pa ? -1 : 1;
  if (pa) return b.jumpAdjustedRatio - a.jumpAdjustedRatio;
  return (b.netEdge - a.netEdge) || ((a.tailJump99 ?? 0) - (b.tailJump99 ?? 0));
}

/** Partition en trois strates par rang de volume : top5, frontière intermédiaire éligible, queue illiquide.
 *  opts.now rend la date d'évaluation reproductible (sinon l'horloge, arrondie au jour). */
export function partitionLiquidityFrontier(assets, opts = {}) {
  const ranked = [...(Array.isArray(assets) ? assets : [])]
    .sort((a, b) => (Number(b.dailyVolumeUsd) || 0) - (Number(a.dailyVolumeUsd) || 0))
    .map((item, idx) => ({ ...item, volumeRank: idx + 1 }));

  const scored = ranked.map((item) => scoreCapacityTier(item, opts));
  const top5 = scored.filter((s) => s.rank <= 5);
  const midFrontier = scored.filter((s) => s.rank > 5 && s.eligible);
  const illiquidTail = scored.filter((s) => s.rank > 5 && !s.eligible);
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();

  return {
    top5,
    midFrontier: midFrontier.sort(frontierOrder),
    illiquidTail,
    evaluatedAt: new Date(Math.floor(now / DAY_MS) * DAY_MS).toISOString(),
  };
}

/** Strate d'un actif déjà classé et noté. */
export const stratumOf = (s) => (s.rank <= 5 ? "top5" : s.eligible ? "midFrontier" : "illiquidTail");

/* ---------- caractéristiques glissantes (horaires) ---------- */

/** Centile p (0–1) par interpolation linéaire ; null sur une liste vide. */
export function percentile(values, p) {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const k = (a.length - 1) * Math.min(1, Math.max(0, p)), lo = Math.floor(k), hi = Math.ceil(k);
  return a[lo] + (a[hi] - a[lo]) * (k - lo);
}

/**
 * Caractéristiques connues à la clôture de la bougie i, sur les `window` bougies horaires précédentes (i comprise) :
 * volume journalier moyen en dollars (Σ volume × clôture / jours), volatilité journalière (écart-type des rendements
 * logarithmiques horaires × √24), saut horaire du centile 99 (|rendement log|). null si l'historique est trop court.
 */
export function trailingFeatures(closes, notional, i, { window = 168, minBars = 120 } = {}) {
  const from = Math.max(1, i - window + 1);
  if (!(i >= 1) || i - from + 1 < minBars) return null;
  const rets = [];
  let vol = 0, bars = 0;
  for (let k = from; k <= i; k++) {
    const a = closes[k - 1], b = closes[k];
    if (a > 0 && b > 0) rets.push(Math.log(b / a));
    if (Number.isFinite(notional[k])) { vol += notional[k]; bars++; }
  }
  if (rets.length < minBars || !bars) return null;
  const m = rets.reduce((x, y) => x + y, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, rets.length - 1));
  return {
    dailyVolumeUsd: (vol / bars) * 24,
    dailyVol: sd * Math.sqrt(24),
    tailJump99: percentile(rets.map(Math.abs), 0.99),
  };
}

/* ---------- signal de déséquilibre (paramètres figés, identiques pour toutes les strates) ---------- */

export const FRONTIER_SIGNAL = Object.freeze({
  window: 168,                  // fenêtre de normalisation du funding (heures)
  floorSd: HL_BASE_FUNDING,     // plancher de l'écart-type : un cran du taux de base
  zEntry: 2.5,                  // excès normalisé
  minAbsMult: 2,                // |f| ≥ 2 × taux de base : excès économiquement significatif
  zExit: 1,                     // dégonflement : retour à |z| ≤ 1…
  maxWait: 12,                  // … dans les 12 heures qui suivent l'excès
  oiDrop: 0.03,                 // contraction d'open interest d'au moins 3 % depuis l'excès (si la série existe)
  hold: 24,                     // tenue (heures)
});

/** z-score du funding à l'indice i contre les `window` valeurs précédentes (i exclue). */
export function fundingZ(funding, i, { window = FRONTIER_SIGNAL.window, floorSd = FRONTIER_SIGNAL.floorSd } = {}) {
  if (i < window || !Number.isFinite(funding[i])) return null;
  let s = 0, s2 = 0, n = 0;
  for (let k = i - window; k < i; k++) { const f = funding[k]; if (Number.isFinite(f)) { s += f; s2 += f * f; n++; } }
  if (n < window * 0.8) return null;
  const m = s / n, sd = Math.sqrt(Math.max(0, s2 / n - m * m));
  return (funding[i] - m) / Math.max(sd, floorSd);
}

/**
 * Événements « excès de funding puis contraction du positionnement » sur une série horaire alignée.
 * funding[i] : taux horaire connu à la clôture de l'heure i ; oi[i] (facultatif) : open interest à la même heure.
 * Retourne [{ iPeak, iEntry, dir, zPeak, oiProxy }] avec dir = −1 (short) après un excès positif, +1 après un excès
 * négatif ; l'entrée se fait à la clôture iEntry, heure où la contraction devient observable. Un nouvel excès n'est
 * cherché qu'après la sortie de la position précédente (pas de chevauchement).
 */
export function detectFundingUnwind(funding, { oi = null, ...p } = {}) {
  const P = { ...FRONTIER_SIGNAL, ...p }, out = [], minAbs = P.minAbsMult * HL_BASE_FUNDING;
  const hasOi = Array.isArray(oi) && oi.some(Number.isFinite);
  let i = P.window;
  while (i < funding.length) {
    const z = fundingZ(funding, i, P);
    if (z != null && Math.abs(z) >= P.zEntry && Math.abs(funding[i]) >= minAbs) {
      const sign = Math.sign(z);
      let entry = -1;
      for (let k = i + 1; k <= Math.min(funding.length - 1, i + P.maxWait); k++) {
        const zk = fundingZ(funding, k, P);
        if (zk == null) continue;
        if (sign * zk <= P.zExit) {
          const oiOk = !hasOi || (oi[i] > 0 && oi[k] > 0 && oi[k] <= oi[i] * (1 - P.oiDrop));
          if (oiOk) entry = k;
          break;
        }
      }
      if (entry > 0) { out.push({ iPeak: i, iEntry: entry, dir: -sign, zPeak: z, oiProxy: !hasOi }); i = entry + P.hold; continue; }
    }
    i++;
  }
  return out;
}

/**
 * Série d'open interest à passer au signal : la vraie variation d'OI dès que le journal couvre au moins `minDays` jours
 * (journal horaire perp_micro_tape), sinon null, ce qui garde le repli documenté sur le dégonflement du funding.
 */
export function oiForSignal(oiAligned, coverageDays, { minDays = 7 } = {}) {
  const ok = Array.isArray(oiAligned) && coverageDays >= minDays && oiAligned.some(Number.isFinite);
  return { oi: ok ? oiAligned : null, mode: ok ? "oi" : "proxy" };
}

/**
 * Rendement net d'un trade sur un perp : dir × (sortie / entrée − 1) + funding encaissé (− dir × Σ taux horaires sur la
 * tenue : un short encaisse un funding positif) − frais aller-retour − 2 demi-spreads − 2 impacts.
 */
export function netTradeReturn({ dir, entryPx, exitPx, fundingSum = 0, feeRoundTrip = 0.0009, halfSpread = 0, impactOneWay = 0 }) {
  if (!(entryPx > 0) || !(exitPx > 0) || !(dir === 1 || dir === -1)) return null;
  const price = dir * (exitPx / entryPx - 1), carry = -dir * fundingSum, cost = feeRoundTrip + 2 * halfSpread + 2 * impactOneWay;
  return { price, carry, gross: price + carry, cost, net: price + carry - cost };
}

/** Fréquence des sauts : part des rendements horaires dont |r| dépasse un seuil commun (le centile 99 groupé). */
export function jumpFrequency(returns, threshold) {
  const r = returns.filter(Number.isFinite);
  if (!r.length || !(threshold > 0)) return { n: r.length, jumps: 0, freq: null };
  const jumps = r.filter((x) => Math.abs(x) > threshold).length;
  return { n: r.length, jumps, freq: jumps / r.length };
}

export const HOUR_MS = H_MS;
