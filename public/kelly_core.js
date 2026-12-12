"use strict";
/* Kelly fractionnaire rétréci sur simplexe plafonné · miroir navigateur de solveShrunkKellyCapped et pairwiseCovariance
   (lib/cost_drag.mjs), recopiés à l'identique et vérifiés résultat pour résultat par test/cost_drag.test.mjs. Pur, sans DOM. */
const KellyCore = (() => {
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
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

  function solveShrunkKellyCapped({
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

  function pairwiseCovariance(series, { minCommon = 7 } = {}) {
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

  return { solve: solveShrunkKellyCapped, pairwiseCovariance };
})();
if (typeof module !== "undefined") module.exports = KellyCore;
