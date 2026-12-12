/**
 * Bornes exactes de Fieller (1954) pour la part des coûts dans le PnL brut
 * (évite l'instabilité de Cauchy quand le brut moyen est proche de zéro)
 * et demi-largeur asymptotique de non-rebalancement (Whalley & Wilmott, 1997).
 *
 * Fieller : on ne divise pas par ḡ ; on garde les θ pour lesquels H0(θ) : E[c − θ g] = 0 n'est pas rejetée à z, soit
 * (ḡ² − z² v_g) θ² − 2 (c̄ ḡ − z² v_gc) θ + (c̄² − z² v_c) ≤ 0, avec v = variance (ou covariance) empirique / n.
 * A = ḡ² − z² v_g ≤ 0 (brut non significatif à z) : ensemble non borné, la part de friction n'est pas identifiable.
 * Module pur : aucune dépendance d'interface, aucun réseau, aucune clé. Miroir navigateur : public/fieller_core.js.
 */

export function computeFiellerCostShare(trades, { z = 1.96, minTrades = 5 } = {}) {
  const pairs = [];
  for (const t of Array.isArray(trades) ? trades : []) {
    const gross = Number(t?.gross);
    const cost = Number(t?.cost);
    if (!Number.isFinite(gross) || !Number.isFinite(cost) || cost < 0) continue;
    pairs.push({ gross, cost });
  }

  const n = pairs.length;
  if (n < minTrades) {
    return {
      n,
      pointShare: null,
      grossTStat: null,
      bounded: false,
      ciLow: null,
      ciHigh: null,
      status: "ECHANTILLON_INSUFFISANT",
    };
  }

  let sumG = 0;
  let sumC = 0;
  for (const p of pairs) {
    sumG += p.gross;
    sumC += p.cost;
  }
  const meanG = sumG / n;
  const meanC = sumC / n;

  let ssG = 0;
  let ssC = 0;
  let ssGC = 0;
  for (const p of pairs) {
    const dg = p.gross - meanG;
    const dc = p.cost - meanC;
    ssG += dg * dg;
    ssC += dc * dc;
    ssGC += dg * dc;
  }

  const denom = n * (n - 1);
  const vG = ssG / denom;
  const vC = ssC / denom;
  const vGC = ssGC / denom;

  const grossTStat = vG > 0 ? meanG / Math.sqrt(vG) : meanG > 0 ? Infinity : 0;
  const pointShare = meanG > 0 ? meanC / meanG : null;

  const z2 = z * z;
  const A = meanG * meanG - z2 * vG;
  const B = -2 * (meanC * meanG - z2 * vGC);
  const C = meanC * meanC - z2 * vC;
  const disc = B * B - 4 * A * C;

  if (!(A > 0) || !(disc >= 0)) {
    return {
      n,
      pointShare,
      grossTStat,
      bounded: false,
      ciLow: null,
      ciHigh: null,
      status: "GROSS_NON_SIGNIFICATIF_BORNES_INFINIES",
    };
  }

  const root = Math.sqrt(disc);
  const r1 = (-B - root) / (2 * A);
  const r2 = (-B + root) / (2 * A);

  return {
    n,
    pointShare,
    grossTStat,
    bounded: true,
    ciLow: Math.min(r1, r2),
    ciHigh: Math.max(r1, r2),
    status: "BORNES_FIELLER_VALIDES",
  };
}

export function computeWhalleyWilmottBand({
  halfCostRate,
  variancePerUnitTime = 0,
  riskAversion = 2,
  gammaExposure = 1,
} = {}) {
  const eps = Math.max(0, Number(halfCostRate) || 0);
  const varT = Math.max(0, Number(variancePerUnitTime) || 0);
  const gamma = Math.max(1e-8, Number(riskAversion) || 0);
  const curv = Math.max(0, Number(gammaExposure) || 0);

  const halfWidth = Math.cbrt((3 * eps * curv * curv) / (2 * gamma));
  const minExpectedMoveToRebalance = 2 * eps + 0.5 * gamma * varT * halfWidth;

  return {
    halfWidth,
    minExpectedMoveToRebalance,
  };
}

/**
 * Lecture du résultat de computeFiellerCostShare. Un ensemble borné avec un brut moyen négatif (t ≤ −z) n'est pas une « part
 * des coûts » : le ratio y change de sens (le coût s'ajoute à une perte) ; on le classe à part au lieu d'afficher un % négatif.
 */
export function classifyFieller(r) {
  if (!r || r.status === "ECHANTILLON_INSUFFISANT") return "INSUFFISANT";
  if (!r.bounded) return "NON_BORNE";
  return r.pointShare == null ? "BRUT_NEGATIF" : "BORNE";
}
