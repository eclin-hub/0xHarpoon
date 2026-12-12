/**
 * Audit de taxe de rotation et microstructure issue de impactPxs ([bid, ask]).
 *
 * Taxe de rotation (Gârleanu & Pedersen, 2013) : drag = rotation × coût aller-retour ; un signal ne paie que si son
 * rendement brut par trade dépasse son coût, et l'horizon minimal de détention vaut H_min = C_rt / μ_brut (μ_brut par
 * unité de temps).
 * Module pur : aucune dépendance d'interface, aucun réseau, aucune clé.
 */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function extractImpactMicrostructure({ bidImpact, askImpact, midPx, markPx } = {}) {
  const bid = Number(bidImpact);
  const ask = Number(askImpact);
  const mid = Number(midPx);
  const mark = Number(markPx);

  if (
    !Number.isFinite(bid) ||
    !Number.isFinite(ask) ||
    !Number.isFinite(mid) ||
    !(mid > 0) ||
    !(bid > 0) ||
    !(ask > bid)
  ) {
    return null;
  }

  const askDist = ask - mid;
  const bidDist = mid - bid;
  const width = ask - bid;
  const impactSpreadBps = (width / mid) * 10_000;
  const bookSkew = clamp((askDist - bidDist) / width, -1, 1);
  const oracleBasisBps =
    Number.isFinite(mark) && mark > 0 ? ((mid - mark) / mark) * 10_000 : null;

  return {
    impactSpreadBps,
    bookSkew,
    oracleBasisBps,
  };
}

export function computeExecutionDrag({
  grossReturnPerTrade,
  roundTripCost,
  turnoverPerPeriod = 1,
} = {}) {
  const gross = Number(grossReturnPerTrade);
  const cost = Math.max(0, Number(roundTripCost) || 0);
  const turn = Math.max(0, Number(turnoverPerPeriod) || 0);

  if (!Number.isFinite(gross)) {
    return {
      costDragPerPeriod: cost * turn,
      netReturnPerPeriod: NaN,
      costShareOfGross: null,
      breakevenTurnover: 0,
      minTradesToAmortizeCost: Infinity,
    };
  }

  const costDragPerPeriod = cost * turn;
  const netReturnPerPeriod = gross * turn - costDragPerPeriod;
  const costShareOfGross = gross > 0 ? cost / gross : null;
  const breakevenTurnover = cost > 0 && gross > 0 ? gross / cost : 0;
  const minTradesToAmortizeCost = gross > 0 ? cost / gross : Infinity;

  return {
    costDragPerPeriod,
    netReturnPerPeriod,
    costShareOfGross,
    breakevenTurnover,
    minTradesToAmortizeCost,
  };
}

export function distributionSummary(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b), n = v.length;
  if (!n) return { n: 0, mean: null, min: null, p10: null, median: null, p90: null, max: null };
  const q = (p) => v[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
  return { n, mean: v.reduce((a, b) => a + b, 0) / n, min: v[0], p10: q(0.1), median: q(0.5), p90: q(0.9), max: v[n - 1] };
}

/** Horizon minimal de détention H_min = C_rt / μ_brut, μ_brut = brut par trade / durée moyenne de détention. */
export function minHoldingHorizon({ grossPerTrade, costPerTrade, meanHoldHours }) {
  if (!(grossPerTrade > 0) || !(meanHoldHours > 0) || !(costPerTrade >= 0)) return null;
  return costPerTrade / (grossPerTrade / meanHoldHours);
}
