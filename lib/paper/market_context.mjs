// Contexte de marché des candidats Hyperliquid, transmis aux votants (audit du 02/12/2026).
// Autopsie du livre Paper (−2 %) : les pertes viennent du sens des paris, pas de la taille ni des stops — SHORT PF 0,26
// (−228 $ sur 17 trades) contre LONG PF 1,78 ; trades dans le sens de la tendance 7 j −187 $ sur 13, à contre-tendance
// +22 $ sur 9 (régime de range : on achetait / vendait des extensions déjà faites). Les votants ne voyaient ni la
// tendance, ni la position dans le range, ni le carnet : ils jugeaient un signal de baleines ou de cote sans savoir si
// le prix venait de faire tout le chemin.
// Ajouté aux métriques de chaque candidat (noms cités tels quels par les votants) :
//   trend_24h, trend_7d   rendement sur 24 h et 7 jours (séries horaires des ligues, league_market.json)
//   range_pos_7d          position dans le range 7 jours : 0 = plus bas, 1 = plus haut
//   trend_regime          « up » / « down » si |trend_7d| ≥ 3 % et trend_24h ne le contredit pas, sinon « range »
//   book_imbalance        (profondeur acheteuse − vendeuse) / total sur les 10 premiers niveaux du carnet, −1 à +1
// Aucune donnée : champ absent (jamais inventé). Aucun effet sur la taille ni sur les garde-fous de risque.
const H = 3600e3;
export const CONTEXT_CFG = Object.freeze({ trendPct: 0.03, levels: 10, minBars: 24 });
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
// clé de série des ligues (tickers historiques : xyz:NVDA → NVDA)
const SERIES_KEY = { "xyz:NVDA": "NVDA", "xyz:SOXL": "SOXL", "xyz:BRENTOIL": "BRENTOIL" };

// s : série horaire { t, c } ; now : instant de la décision → métriques ou null
export function trendContext(s, now = Date.now(), cfg = CONTEXT_CFG) {
  if (!s?.c?.length || s.c.length < cfg.minBars) return null;
  let i = s.c.length - 1;
  while (i > 0 && s.t[i] > now) i--;
  const p = s.c[i];
  if (!(p > 0)) return null;
  const at = (h) => { const tt = s.t[i] - h * H; let j = i; while (j > 0 && s.t[j] > tt) j--; return s.t[j] <= tt + H ? s.c[j] : null; };
  const p24 = at(24), p7 = at(168);
  let hi = -Infinity, lo = Infinity;
  for (let k = i; k >= 0 && s.t[k] >= s.t[i] - 168 * H; k--) { hi = Math.max(hi, s.c[k]); lo = Math.min(lo, s.c[k]); }
  const t24 = p24 > 0 ? p / p24 - 1 : null, t7 = p7 > 0 ? p / p7 - 1 : null;
  const regime = t7 == null ? null : Math.abs(t7) >= cfg.trendPct && !(t24 != null && Math.sign(t24) === -Math.sign(t7) && Math.abs(t24) >= Math.abs(t7) / 2) ? (t7 > 0 ? "up" : "down") : "range";
  return { trend_24h: r4(t24), trend_7d: r4(t7), range_pos_7d: hi > lo ? r4((p - lo) / (hi - lo)) : null, ...(regime ? { trend_regime: regime } : {}) };
}

export function bookImbalance(book, levels = CONTEXT_CFG.levels) {
  const depth = (side) => (side || []).slice(0, levels).reduce((a, [px, sz]) => a + px * sz, 0);
  const b = depth(book?.bids), a = depth(book?.asks);
  return b + a > 0 ? r4((b - a) / (b + a)) : null;
}

// candidats Hyperliquid à un seul actif (baleines, lead-lag, border) : métriques de contexte ajoutées ; les autres
// (paires, Polymarket) inchangés. series : league_market.json (series) ; books : { coin → carnet L2 }.
// Biais cross-venue d'un actif (Project Chimera, cross_venue.mjs) : moyenne, pondérée par la confiance, de l'écart entre
// les cotes Polymarket et la probabilité tirée du perp, orientée « haussier » (+1 : Polymarket nettement plus haussier que
// la volatilité du perp ne le justifie). Marchés à |Z| ≥ 1,5 seulement ; null sous 0,2 en valeur absolue.
export function crossVenueBias(scan, asset, { minZ = 1.5, min = 0.2 } = {}) {
  const ms = (scan?.markets || []).filter((a) => a.asset === asset && Math.abs(a.z ?? 0) >= minZ);
  if (!ms.length) return null;
  const bull = (k) => (k === "touch_up" || k === "above" ? 1 : -1);
  const tw = ms.reduce((a, m) => a + m.confidence, 0), b = ms.reduce((a, m) => a + m.confidence * Math.sign(m.dP) * bull(m.kind), 0) / (tw || 1);
  return Math.abs(b) >= min ? r4(b) : null;
}
const ASSET_OF = { "xyz:NVDA": "NVDA", "xyz:BRENTOIL": "BRENTOIL" };

export function withMarketContext(candidates = [], series = {}, { books = {}, now = Date.now(), cfg = CONTEXT_CFG, crossVenue = null } = {}) {
  return candidates.map((c) => {
    if (c.venue !== "hl" || c.type === "pair" || !c.coin) return c;
    const ctx = trendContext(series[SERIES_KEY[c.coin] ?? c.coin], now, cfg) || {};
    const imb = bookImbalance(books[c.coin], cfg.levels);
    const xv = crossVenue ? crossVenueBias(crossVenue, ASSET_OF[c.coin] ?? c.coin) : null;
    const add = Object.fromEntries(Object.entries({ ...ctx, book_imbalance: imb, xv_bias: xv }).filter(([, v]) => v != null));
    return Object.keys(add).length ? { ...c, metrics: { ...(c.metrics || {}), ...add } } : c;
  });
}
