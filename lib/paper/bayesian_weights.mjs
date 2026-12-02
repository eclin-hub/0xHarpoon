// Project Chimera · Calibrateur bayésien léger des poids des modèles votants, par régime spectral.
//
// Données : trades fantômes clos du shadow book (un par modèle et par vote OPEN, résultat en R), chacun rattaché au régime
// spectral qui régnait à son ouverture (spectral_regime.mjs recalculé à l'heure d'ouverture, sur les séries des ligues).
// Pour chaque (modèle, régime) : n trades, w gagnants (R > 0).
//   Probabilité de gain a posteriori, loi Bêta(1, 1) (lissage de Laplace) : p = (w + 1) / (n + 2).
//   Référence du régime (tous modèles confondus, même lissage) : p₀ = (W + 1) / (N + 2).
//   Rétrécissement vers 1 sur petit échantillon : k = n / (n + n₀), n₀ = 8.
//   Multiplicateur = clamp(exp(γ · k · (p − p₀)), 0,65, 1,35), γ = 3.
// Un modèle sans historique dans le régime reçoit exactement 1. Le multiplicateur s'applique aux poids du cycle
// (llm_ranking.voterWeights), renormalisés à la même somme puis replafonnés à 30 % : le classement dynamique reste la base,
// le régime ne fait que l'incliner.
import { spectralRegime } from "./spectral_regime.mjs";
import { MAX_WEIGHT } from "./llm_ranking.mjs";

const H = 3600e3;
export const BAYES_CFG = Object.freeze({ lo: 0.65, hi: 1.35, n0: 8, gamma: 3 });
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

// trades : [{ model, R, regime }] → { regime → { model → { n, wins, sumR, p, mult } , _base: { n, wins, p0 } } }
export function bayesTable(trades, cfg = BAYES_CFG) {
  const by = {};
  for (const t of trades) {
    if (!t?.model || !t.regime || !Number.isFinite(t.R)) continue;
    const g = (by[t.regime] ??= { models: {}, n: 0, wins: 0 }), m = (g.models[t.model] ??= { n: 0, wins: 0, sumR: 0 });
    m.n++; m.sumR += t.R; g.n++; if (t.R > 0) { m.wins++; g.wins++; }
  }
  const out = {};
  for (const [reg, g] of Object.entries(by)) {
    const p0 = (g.wins + 1) / (g.n + 2);
    out[reg] = { base: { n: g.n, wins: g.wins, p0: r4(p0) }, models: {} };
    for (const [model, m] of Object.entries(g.models)) {
      const p = (m.wins + 1) / (m.n + 2), k = m.n / (m.n + cfg.n0);
      out[reg].models[model] = { n: m.n, wins: m.wins, sumR: r4(m.sumR), p: r4(p), shrink: r4(k), mult: r4(Math.min(cfg.hi, Math.max(cfg.lo, Math.exp(cfg.gamma * k * (p - p0))))) };
    }
  }
  return out;
}

// Rattache chaque trade fantôme clos à son régime spectral d'ouverture (calcul mis en cache par heure).
export function labelTrades(shadowBook, series, { regimeAt = null } = {}) {
  const cache = new Map();
  const at = regimeAt ?? ((t) => { const h = Math.floor(t / H); if (!cache.has(h)) cache.set(h, spectralRegime(series, { upto: h * H + H - 1 }).regime ?? null); return cache.get(h); });
  return (shadowBook?.closed || []).filter((s) => s.model && Number.isFinite(s.R) && s.openedAt).map((s) => ({ model: s.model, R: s.R, regime: at(Date.parse(s.openedAt)), openedAt: s.openedAt }));
}

// multiplicateurs du régime courant ; modèles absents : 1
export const multipliersFor = (table, regime) => Object.fromEntries(Object.entries(table?.[regime]?.models || {}).map(([m, x]) => [m, x.mult]));

// weights : { modèle → poids du cycle } ; mult : { modèle → multiplicateur } → poids inclinés, même somme, plafond 30 %
export function tiltWeights(weights, mult = {}, { cap = MAX_WEIGHT } = {}) {
  const ms = Object.keys(weights || {});
  if (!ms.length) return {};
  const sum = ms.reduce((a, m) => a + weights[m], 0);
  let w = Object.fromEntries(ms.map((m) => [m, weights[m] * (mult[m] ?? 1)]));
  const norm = (o) => { const s = Object.values(o).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(o).map(([m, x]) => [m, s > 0 ? (x * sum) / s : 0])); };
  w = norm(w);
  if (ms.length * cap >= sum) for (let it = 0; it < 10; it++) {   // plafond atteignable : on redistribue l'excédent
    const over = ms.filter((m) => w[m] > cap + 1e-12);
    if (!over.length) break;
    const excess = over.reduce((a, m) => a + w[m] - cap, 0), free = ms.filter((m) => w[m] < cap - 1e-12), fs = free.reduce((a, m) => a + w[m], 0);
    for (const m of over) w[m] = cap;
    for (const m of free) w[m] += fs > 0 ? (excess * w[m]) / fs : excess / free.length;
  }
  return Object.fromEntries(ms.map((m) => [m, r4(w[m])]));
}
