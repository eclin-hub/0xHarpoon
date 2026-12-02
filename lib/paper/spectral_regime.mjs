// Project Chimera · Régime spectral et facteurs latents glissants (modèle à facteurs dynamiques, sans dépendance).
//
// PCA glissante sur la matrice de CORRÉLATION des rendements horaires normalisés des actifs suivis (crypto, tech, macro),
// fenêtre de 168 h alignée sur l'heure. Valeurs et vecteurs propres par la méthode de Jacobi (matrice symétrique ≤ 12 × 12 :
// exacte, stable, quelques dizaines de rotations).
//   Absorption systémique = λ₁ / Σλᵢ : part de la variance expliquée par le premier facteur latent.
//     ≥ 72 % → SYSTEMIC_HERDING : les corrélations convergent vers 1, la diversification disparaît. Livre Paper :
//              taille maximale des nouvelles positions × 0,65 et au plus 2 positions du panier corrélé dans le même sens.
//   Rotation inter-classes : 2e (ou 3e) vecteur propre orienté pour que la charge moyenne du bloc tech (NVDA, SOXL) soit
//     positive ; séparation = charge moyenne tech − charge moyenne crypto. On retient, des facteurs 2 et 3, celui qui
//     sépare le mieux les deux blocs (sur nos données, le 2e facteur est le pétrole seul). Part ≥ 8 %, séparation ≥ 0,5 et
//     écart de blocs ≥ 0,15 (corrélation moyenne intra-blocs − corrélation crypto/tech) → ROTATION.
//     Divergence tech = (rendement 24 h normalisé moyen du bloc tech) − (celui du bloc crypto). En ROTATION avec une
//     divergence tech positive, les SHORT sur actions / indices sont bloqués (on ne vend pas à l'aveugle un bloc qui se
//     décorrèle de la crypto par le haut).
//   Sinon → DISPERSION (facteurs propres aux actifs : régime le plus favorable à la sélection).
const H = 3600e3;
export const SPECTRAL_CFG = Object.freeze({ window: 168, minBars: 72, herding: 0.72, rotationShare: 0.08, rotationSep: 0.5, blockGap: 0.15, sizeMult: 0.65, maxSameSide: 2 });
export const BLOCKS = Object.freeze({ crypto: ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE"], tech: ["NVDA", "SOXL"], macro: ["BRENTOIL", "GOLD", "xyz:GOLD"] });
const ALL = [...BLOCKS.crypto, ...BLOCKS.tech, ...BLOCKS.macro];
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const blockOf = (k) => Object.keys(BLOCKS).find((b) => BLOCKS[b].includes(k)) ?? "other";

/* ---------------- algèbre ---------------- */
// Jacobi cyclique : A symétrique n × n → { values (décroissantes), vectors (colonnes, unitaires) }
export function jacobiEigen(A, { maxSweeps = 60, eps = 1e-12 } = {}) {
  const n = A.length, a = A.map((r) => [...r]), V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < eps) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
  }
  const idx = [...Array(n).keys()].sort((i, j) => a[j][j] - a[i][i]);
  return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => V.map((row) => row[i])) };
}

// matrice de corrélation de colonnes (rendements alignés : rows = instants, cols = actifs)
export function correlation(rows) {
  const n = rows[0].length, T = rows.length, mean = Array(n).fill(0), sd = Array(n).fill(0);
  for (const r of rows) for (let j = 0; j < n; j++) mean[j] += r[j] / T;
  for (const r of rows) for (let j = 0; j < n; j++) sd[j] += (r[j] - mean[j]) ** 2;
  for (let j = 0; j < n; j++) sd[j] = Math.sqrt(sd[j] / (T - 1)) || 1e-12;
  const C = Array.from({ length: n }, () => Array(n).fill(0));
  for (const r of rows) for (let i = 0; i < n; i++) for (let j = i; j < n; j++) C[i][j] += ((r[i] - mean[i]) / sd[i]) * ((r[j] - mean[j]) / sd[j]) / (T - 1);
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) C[i][j] = C[j][i];
  return C;
}

// Rendements horaires alignés sur l'heure pleine, fenêtre finissant à `upto` (ms). series : { clé → { t, c } }
export function alignedReturns(series, keys, { window = SPECTRAL_CFG.window, upto = null } = {}) {
  const maps = {}, hours = new Set();
  for (const k of keys) {
    const s = series[k]; if (!s?.c?.length) continue;
    const m = new Map();
    for (let i = 0; i < s.c.length; i++) if (s.c[i] > 0 && (upto == null || s.t[i] <= upto)) m.set(Math.floor(s.t[i] / H), s.c[i]);
    maps[k] = m;
  }
  const ks = Object.keys(maps);
  if (!ks.length) return { keys: [], rows: [], hours: [] };
  const last = upto != null ? Math.floor(upto / H) : Math.max(...ks.map((k) => Math.max(...maps[k].keys())));
  const grid = []; for (let h = last - window; h <= last; h++) grid.push(h);
  // actifs présents sur au moins 80 % de la grille ; trous comblés par le dernier prix connu (rendement nul)
  const keep = ks.filter((k) => grid.filter((h) => maps[k].has(h)).length >= 0.8 * grid.length);
  const px = keep.map((k) => { let lastPx = null; return grid.map((h) => { if (maps[k].has(h)) lastPx = maps[k].get(h); return lastPx; }); });
  const rows = [];
  for (let g = 1; g < grid.length; g++) { if (px.some((p) => !(p[g] > 0 && p[g - 1] > 0))) continue; rows.push(px.map((p) => Math.log(p[g] / p[g - 1]))); }
  return { keys: keep, rows, hours: grid.slice(1) };
}

/* ---------------- régime spectral ---------------- */
export function spectralRegime(series, { keys = ALL, upto = null, cfg = SPECTRAL_CFG } = {}) {
  const { keys: ks, rows } = alignedReturns(series, keys, { window: cfg.window, upto });
  if (ks.length < 3 || rows.length < cfg.minBars) return { regime: null, reason: `données insuffisantes (${ks.length} actifs, ${rows.length} heures)`, assets: ks };
  const C = correlation(rows), { values, vectors } = jacobiEigen(C), tot = values.reduce((a, b) => a + Math.max(0, b), 0);
  const absorption = values[0] / tot, share2 = (values[1] ?? 0) / tot;
  // facteur 1 orienté pour que la charge moyenne soit positive (« le marché ») ; facteur 2 pour que la tech soit positive
  let v1 = vectors[0]; if (v1.reduce((a, b) => a + b, 0) < 0) v1 = v1.map((x) => -x);
  const mean = (arr, blk) => { const xs = ks.map((k, i) => [k, arr[i]]).filter(([k]) => blockOf(k) === blk).map(([, x]) => x); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  // facteur de rotation : parmi les facteurs 2 et 3, celui qui sépare le mieux tech et crypto (le 2e facteur est souvent
  // capté par un actif isolé, ex. le pétrole) ; orienté pour que la tech soit positive
  const orient = (v) => ((mean(v, "tech") ?? 0) < 0 ? v.map((x) => -x) : v), sepOf = (v) => (mean(v, "tech") ?? 0) - (mean(v, "crypto") ?? 0);
  const cands = [1, 2].filter((k) => vectors[k]).map((k) => ({ k, v: orient(vectors[k]) })).map((x) => ({ ...x, sep: sepOf(x.v), share: values[x.k] / tot }));
  const best = cands.sort((a, b) => b.sep - a.sep)[0] ?? { k: 1, v: ks.map(() => 0), sep: 0, share: 0 };
  const v2 = best.v, sep = best.sep, rotShare = best.share;
  // divergence tech : rendements 24 h normalisés par l'écart-type horaire × √24
  const sd = ks.map((_, j) => { const xs = rows.map((r) => r[j]), m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) || 1e-9; });
  const z24 = ks.map((_, j) => rows.slice(-24).reduce((a, r) => a + r[j], 0) / (sd[j] * Math.sqrt(24)));
  const techDiv = mean(z24, "tech") != null && mean(z24, "crypto") != null ? mean(z24, "tech") - mean(z24, "crypto") : null;
  const hasTech = ks.some((k) => blockOf(k) === "tech") && ks.some((k) => blockOf(k) === "crypto");
  // écart de blocs : corrélation moyenne à l'intérieur des blocs crypto et tech moins corrélation moyenne entre eux. Sans
  // cette condition, un vecteur propre de bruit sépare les deux blocs par hasard (5 actifs indépendants → « rotation »).
  const pairs = (fa, fb) => { const xs = []; ks.forEach((a, i) => ks.forEach((b, j) => { if (i < j && fa(a) && fb(b)) xs.push(C[i][j]); else if (i < j && fa(b) && fb(a)) xs.push(C[i][j]); })); return xs; };
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const isC = (k) => blockOf(k) === "crypto", isT = (k) => blockOf(k) === "tech";
  const within = avg([...pairs(isC, isC), ...pairs(isT, isT)]), cross = avg(pairs(isC, isT)), blockGap = within != null && cross != null ? within - cross : null;
  const rotation = hasTech && rotShare >= cfg.rotationShare && sep >= cfg.rotationSep && blockGap != null && blockGap >= cfg.blockGap;
  const regime = absorption >= cfg.herding ? "SYSTEMIC_HERDING" : rotation ? "ROTATION" : "DISPERSION";
  return { regime, absorption: r4(absorption), factor2Share: r4(share2), rotationFactor: best.k + 1, rotationShare: r4(rotShare), separation: r4(sep), blockGap: r4(blockGap), techDivergence: r4(techDiv),
    blockTechShorts: regime === "ROTATION" && techDiv != null && techDiv > 0, eigenvalues: values.map(r4), assets: ks, hours: rows.length,
    loadings: Object.fromEntries(ks.map((k, i) => [k, { f1: r4(v1[i]), f2: r4(v2[i]), block: blockOf(k) }])),
    meanCorrelation: r4((C.flat().reduce((a, b) => a + b, 0) - ks.length) / (ks.length * (ks.length - 1))) };
}

// Série d'absorption barre par barre (fenêtre glissante) pour le Labo D1 et l'historique : { t → absorption }
export function absorptionPath(series, times, { keys = ALL, cfg = SPECTRAL_CFG } = {}) {
  return times.map((t) => spectralRegime(series, { keys, upto: t, cfg }).absorption ?? null);
}

/* ---------------- branchements du livre Paper ---------------- */
// Configuration de risque du cycle : herding → taille × 0,65 (cumulée au multiplicateur du régime macro) et au plus 2
// positions du panier corrélé dans le même sens. Jamais de relâchement : on ne fait que resserrer.
export function withSpectral(config, spec, cfg = SPECTRAL_CFG) {
  if (spec?.regime !== "SYSTEMIC_HERDING") return config;
  const prev = config.regime || {};
  return { ...config, regime: { ...prev, regime: prev.regime ? `${prev.regime} + SYSTEMIC_HERDING` : "SYSTEMIC_HERDING", sizeMult: (prev.sizeMult ?? 1) * cfg.sizeMult },
    guards: { ...config.guards, correlatedMaxSameSide: Math.min(config.guards.correlatedMaxSameSide, cfg.maxSameSide) } };
}
const TECH_RE = /^(xyz:)?(NVDA|SOXL|SMH|QQQ|SPX|SPY|NDX|TSLA|AAPL|MSFT|AMD|META|GOOGL|AMZN|SKHX|SPCX|NQ|ES)$/i;
export const isTechAsset = (coin) => TECH_RE.test(String(coin || ""));
// ROTATION avec divergence tech positive : les ouvertures SHORT sur actions / indices sont refusées (raison journalisée)
export function spectralVeto(decisions, dossier, spec) {
  if (!spec?.blockTechShorts) return { decisions, vetoed: [] };
  const out = [], vetoed = [];
  for (const d of decisions) {
    const c = d.action === "OPEN" ? dossier.candidates.find((x) => x.id === d.id) : null;
    const legs = !c ? [] : c.type === "pair" ? [{ coin: c.metrics?.short_leg?.coin ?? c.short?.coin, side: "short" }] : c.venue === "hl" ? [{ coin: c.coin, side: c.side }] : [];
    if (legs.some((l) => l.side === "short" && isTechAsset(l.coin))) { vetoed.push({ id: d.id, reason: `régime spectral ROTATION : facteur tech en divergence positive (${spec.techDivergence}), pas de SHORT sur actions / indices` }); continue; }
    out.push(d);
  }
  return { decisions: out, vetoed };
}
// contexte compact pour les votants
export const spectralContext = (spec) => (spec?.regime ? { regime: spec.regime, absorption: spec.absorption, tech_divergence: spec.techDivergence, block_tech_shorts: !!spec.blockTechShorts } : null);
