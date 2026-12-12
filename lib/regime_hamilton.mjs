/**
 * Semi-variance signée (Patton & Sheppard) et filtre causal à deux états
 * de Hamilton (récursion avant stricte, zéro lissage rétrospectif).
 *
 * RS+ = Σ r² 1{r > 0}, RS− = Σ r² 1{r < 0}, RV = RS+ + RS−. Sous une diffusion symétrique, E[RS+] = E[RS−] : le ratio
 * signé (RS+ − RS−) / RV ∈ [−1, 1] est centré sur 0 et ne s'écrase jamais artificiellement (contrairement à
 * max(0, RV − BV) / RV). Positif : la variance récente vient des hausses (risque de squeeze pour un short).
 *
 * Le filtre de Hamilton ne publie que la probabilité FILTRÉE P(état_t | r_1..r_t) : aucune observation postérieure n'entre,
 * et les paramètres sont figés a priori (DEFAULT_HAMILTON_PARAMS) avant toute lecture de la fenêtre de test.
 * Module pur : aucune dépendance d'interface, aucun réseau, aucune clé.
 */

const LOG_2PI = Math.log(2 * Math.PI);
const clampProb = (p, eps = 1e-4) => Math.min(1 - eps, Math.max(eps, p));

export function computeSignedJumpAsymmetry(logReturns) {
  if (!Array.isArray(logReturns)) {
    return { n: 0, rv: 0, rsPos: 0, rsNeg: 0, signedJumpVar: 0, signedJumpRatio: 0 };
  }
  let n = 0;
  let rsPos = 0;
  let rsNeg = 0;
  for (const r of logReturns) {
    if (!Number.isFinite(r)) continue;
    n += 1;
    const sq = r * r;
    if (r > 0) rsPos += sq;
    else if (r < 0) rsNeg += sq;
  }
  const rv = rsPos + rsNeg;
  if (n < 4 || rv <= 1e-16) {
    return { n, rv: 0, rsPos: 0, rsNeg: 0, signedJumpVar: 0, signedJumpRatio: 0 };
  }
  const signedJumpVar = rsPos - rsNeg;
  const signedJumpRatio = Math.max(-1, Math.min(1, signedJumpVar / rv));
  return { n, rv, rsPos, rsNeg, signedJumpVar, signedJumpRatio };
}

function gaussianLogPdf(x, mean, std) {
  const s = Math.max(1e-6, std);
  const z = (x - mean) / s;
  return -0.5 * (LOG_2PI + 2 * Math.log(s) + z * z);
}

/**
 * État 0 : EXPANSION (dérive positive du panier équipondéré top5)
 * État 1 : DELEVERAGING (dérive négative du panier équipondéré top5)
 * Paramètres figés a priori afin d'interdire tout ajustement sur la fenêtre test.
 */
export const DEFAULT_HAMILTON_PARAMS = Object.freeze({
  p00: 0.96,
  p11: 0.96,
  muExpansion: 0.004,
  muDeleveraging: -0.004,
  sigmaExpansion: 0.025,
  sigmaDeleveraging: 0.025,
});

export function stepHamiltonRegimeFilter(state, obsDailyReturn, params = {}) {
  const cfg = { ...DEFAULT_HAMILTON_PARAMS, ...params };
  const prevExp = clampProb(Number.isFinite(state?.pExpansion) ? state.pExpansion : 0.5, 1e-6);
  const prevDel = 1 - prevExp;

  if (!Number.isFinite(obsDailyReturn)) {
    return {
      pExpansion: prevExp,
      pDeleveraging: prevDel,
      logBayesFactor: 0,
      regime: prevDel >= 0.65 ? "DELEVERAGING" : prevExp >= 0.65 ? "EXPANSION" : "NEUTRAL",
    };
  }

  const p00 = clampProb(cfg.p00);
  const p11 = clampProb(cfg.p11);
  const predExp = clampProb(p00 * prevExp + (1 - p11) * prevDel, 1e-9);
  const predDel = clampProb((1 - p00) * prevExp + p11 * prevDel, 1e-9);

  const log0 = Math.log(predExp) + gaussianLogPdf(obsDailyReturn, cfg.muExpansion, cfg.sigmaExpansion);
  const log1 = Math.log(predDel) + gaussianLogPdf(obsDailyReturn, cfg.muDeleveraging, cfg.sigmaDeleveraging);
  const m = Math.max(log0, log1);
  const w0 = Math.exp(log0 - m);
  const w1 = Math.exp(log1 - m);
  const denom = w0 + w1;

  const pExpansion = w0 / denom;
  const pDeleveraging = w1 / denom;

  return {
    pExpansion,
    pDeleveraging,
    logBayesFactor: log1 - log0,
    regime:
      pDeleveraging >= 0.65
        ? "DELEVERAGING"
        : pExpansion >= 0.65
          ? "EXPANSION"
          : "NEUTRAL",
  };
}

export function evaluateConditionalCrowdingGate({
  direction,
  pDeleveraging,
  signedJumpRatio,
  minDelevProb = 0.65,
  maxUpsideJumpRatio = 0.25,
} = {}) {
  if (direction !== "short") {
    return { allowed: false, reason: "DIRECTION_NON_SHORT" };
  }
  if (!Number.isFinite(pDeleveraging) || pDeleveraging < minDelevProb) {
    return { allowed: false, reason: "REGIME_HORS_DESENDETTEMENT" };
  }
  if (!Number.isFinite(signedJumpRatio) || signedJumpRatio > maxUpsideJumpRatio) {
    return { allowed: false, reason: "PRESSION_SQUEEZE_HAUSSIER" };
  }
  return { allowed: true, reason: null };
}

/**
 * Format d'échange ligne à ligne indexé par dictionnaire de symboles (une ligne par relevé et par actif).
 * Mesuré sur 60 jours simulés à partir d'un relevé réel : 82,4 o par ligne, PLUS lourd que le v1 de perp_micro_tape
 * (80,6 o) car l'horodatage et l'indice de symbole se répètent à chaque ligne ; le stockage du journal utilise donc le v2
 * de perp_micro_tape.mjs (heures partagées, écarts au mid : 43,6 o). Gardé pour l'export ligne à ligne.
 */
export function packMicroTapeRows(rows) {
  const symbols = [];
  const symIndex = new Map();
  const packed = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const sym = String(r?.symbol || "");
    if (!sym || !Number.isFinite(r?.available_ts)) continue;
    let idx = symIndex.get(sym);
    if (idx === undefined) {
      idx = symbols.length;
      symIndex.set(sym, idx);
      symbols.push(sym);
    }
    packed.push([
      Math.round(r.available_ts / 1000),
      idx,
      Number.isFinite(r.openInterest) ? Number(r.openInterest.toFixed(2)) : null,
      Number.isFinite(r.funding) ? Number(r.funding.toExponential(4)) : null,
      Number.isFinite(r.dayNtlVlm) ? Math.round(r.dayNtlVlm) : null,
      Number.isFinite(r.markPx) ? Number(r.markPx.toPrecision(7)) : null,
      Number.isFinite(r.midPx) ? Number(r.midPx.toPrecision(7)) : null,
      Array.isArray(r.impactPxs) ? r.impactPxs.map((v) => (Number.isFinite(v) ? Number(v.toPrecision(7)) : null)) : null,
    ]);
  }
  return { v: 2, symbols, rows: packed };
}

/* ---------- outils du banc (purs) ---------- */

/**
 * Chemin causal du filtre sur une série journalière de rendements : out[d] = état filtré APRÈS l'observation du jour d,
 * donc connu à la clôture du jour d et utilisable seulement pour des entrées du jour d + 1 ou plus tard.
 */
export function hamiltonPath(dailyReturns, params = {}, init = { pExpansion: 0.5 }) {
  const out = [];
  let s = init;
  for (const r of dailyReturns) { s = stepHamiltonRegimeFilter(s, r, params); out.push(s); }
  return out;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function seededRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotation circulaire : out[i] = series[(i − shift) mod n] (la persistance de la série est intacte, sa date est perdue). */
export function rotate(series, shift) {
  const n = series.length, k = ((shift % n) + n) % n;
  return series.map((_, i) => series[(i - k + n) % n]);
}

/**
 * Test placebo par décalage circulaire : `stat(series)` réel contre `rotations` séries tournées d'un décalage tiré
 * uniformément dans [minShift, n − minShift]. p = (1 + #{placebo ≥ réel}) / (1 + #placebos valides), unilatéral.
 * Les placebos dont la statistique n'est pas finie (aucun trade autorisé) sont comptés à part.
 */
export function circularShiftPlacebo(series, stat, { rotations = 500, minShift = 14, seed = 20261212 } = {}) {
  const n = series.length, real = stat(series);
  if (!Number.isFinite(real) || n < 2 * minShift + 1) return { real, p: null, valid: 0, undefinedCount: rotations, rotations, null: [] };
  const rng = seededRng(seed), values = [];
  let ge = 0, undef = 0;
  for (let k = 0; k < rotations; k++) {
    const shift = minShift + Math.floor(rng() * (n - 2 * minShift + 1));
    const v = stat(rotate(series, shift));
    if (!Number.isFinite(v)) { undef++; continue; }
    values.push(v);
    if (v >= real) ge++;
  }
  values.sort((a, b) => a - b);
  const q = (p) => (values.length ? values[Math.min(values.length - 1, Math.floor(p * values.length))] : null);
  return { real, p: (1 + ge) / (1 + values.length), valid: values.length, undefinedCount: undef, rotations, q05: q(0.05), q50: q(0.5), q95: q(0.95) };
}
