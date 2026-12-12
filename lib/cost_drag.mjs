/**
 * Audit de taxe de rotation, microstructure issue de impactPxs ([bid, ask])
 * et allocation Kelly fractionnaire rétrécie sur simplexe plafonné.
 *
 * Taxe de rotation (Gârleanu & Pedersen, 2013) : drag = rotation × coût aller-retour ; un signal ne paie que si son
 * rendement brut par trade dépasse son coût, et l'horizon minimal de détention vaut H_min = C_rt / μ_brut (μ_brut par
 * unité de temps). Kelly rétréci : u = κ · Σ_δ⁻¹ μ_net, Σ_δ = (1 − δ) Σ + δ diag(Σ), projeté exactement (au sens
 * euclidien) sur { 0 ≤ w_i ≤ plafond, Σ w_i ≤ 1 − réserve } ; ce qui n'est pas déployé reste en cash.
 * Module pur : aucune dépendance d'interface, aucun réseau, aucune clé. Miroir navigateur : public/kelly_core.js.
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

function solveLinearSystem(matrix, rhs) {
  const n = rhs.length;
  const A = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (!(maxAbs > 1e-14)) return null;
    if (pivotRow !== col) {
      const tmp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = tmp;
    }
    const pivot = A[col][col];
    for (let c = col; c <= n; c++) A[col][c] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        A[r][c] -= factor * A[col][c];
      }
    }
  }
  return A.map((row) => row[n]);
}

function projectCappedBudget(rawWeights, budget, maxWeight) {
  const capped = rawWeights.map((u) => clamp(Number.isFinite(u) ? u : 0, 0, maxWeight));
  const total = capped.reduce((acc, v) => acc + v, 0);
  if (total <= budget) return capped;

  let lo = 0;
  let hi = Math.max(...rawWeights.map((u) => (Number.isFinite(u) ? Math.max(0, u) : 0)), 0);
  for (let iter = 0; iter < 80; iter++) {
    const mid = 0.5 * (lo + hi);
    let sum = 0;
    for (const u of rawWeights) {
      sum += clamp((Number.isFinite(u) ? u : 0) - mid, 0, maxWeight);
    }
    if (sum > budget) lo = mid;
    else hi = mid;
  }
  const shift = 0.5 * (lo + hi);
  return rawWeights.map((u) => clamp((Number.isFinite(u) ? u : 0) - shift, 0, maxWeight));
}

export function solveShrunkKellyCapped({
  muNet,
  cov,
  kellyFraction = 0.25,
  shrinkage = 0.5,
  reserve = 0.1,
  maxWeight = 0.4,
} = {}) {
  const n = Array.isArray(muNet) ? muNet.length : 0;
  if (n === 0 || !Array.isArray(cov) || cov.length !== n) {
    return { weights: [], cashWeight: 1, shrunk: false };
  }

  const delta = clamp(shrinkage, 0, 1);
  const kappa = clamp(kellyFraction, 0, 1);
  const budget = clamp(1 - reserve, 0, 1);
  const cap = clamp(maxWeight, 0, budget);

  const shrunkCov = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => {
      const val = Number(cov[i]?.[j]) || 0;
      if (i === j) return Math.max(1e-10, val);
      return (1 - delta) * val;
    })
  );

  const rhs = muNet.map((m) => (Number.isFinite(m) ? m : 0));
  const sol = solveLinearSystem(shrunkCov, rhs);
  if (!sol) {
    return { weights: Array(n).fill(0), cashWeight: 1, shrunk: true };
  }

  const scaled = sol.map((x) => Math.max(0, kappa * x));
  const weights = projectCappedBudget(scaled, budget, cap);
  const deployed = weights.reduce((acc, w) => acc + w, 0);

  return {
    weights,
    cashWeight: Math.max(0, 1 - deployed),
    shrunk: delta > 0,
  };
}

/* ---------- outils de l'audit (purs) ---------- */

/**
 * Covariance par paires de séries journalières { jour → rendement } : variance sur les jours propres à chaque série,
 * covariance sur les jours communs à la paire (0 sous `minCommon` jours communs, faute d'estimation). Le rétrécissement
 * vers la diagonale de solveShrunkKellyCapped absorbe l'éventuel défaut de positivité de ce mélange.
 */
export function pairwiseCovariance(series, { minCommon = 7 } = {}) {
  const n = series.length, out = Array.from({ length: n }, () => new Array(n).fill(0)), common = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    const days = Object.keys(series[i]).filter((d) => d in series[j] && Number.isFinite(series[i][d]) && Number.isFinite(series[j][d]));
    common[i][j] = common[j][i] = days.length;
    if (days.length < (i === j ? 2 : minCommon)) continue;
    const a = days.map((d) => series[i][d]), b = days.map((d) => series[j][d]), ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length;
    let s = 0; for (let k = 0; k < a.length; k++) s += (a[k] - ma) * (b[k] - mb);
    out[i][j] = out[j][i] = s / (a.length - 1);
  }
  return { cov: out, common };
}

/** Résumé de distribution : n, moyenne, minimum, p10, médiane, p90, maximum (quantiles par rang, sans interpolation). */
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
