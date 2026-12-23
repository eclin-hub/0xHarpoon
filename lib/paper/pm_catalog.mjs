// Catalogue public des marchés Polymarket actifs (paper/pm_catalog.json, publié sur le site).
// Pourquoi : depuis la France, gamma-api / data-api / clob.polymarket.com sont redirigés par le FAI vers la page de
// blocage de l'ANJ (certificat *.anj.fr, expiré le 30/09/2026) : le navigateur ne peut pas lire Polymarket. Le runner
// GitHub Actions (États-Unis) le lit, lui : il relaie ici les marchés actifs (top 200 par volume 24 h, une ligne par
// issue) à chaque cycle horaire et à chaque tick rapide (10 min), avec les cotes horaires récentes de pm_history.json.
// Lecture seule de données de marché publiques ; aucun pari n'est passé.
//   { at, source, markets: [{ id, cid, q, slug, end, vol24, liq, spread, outcomes: [{ name, price, token }], hist?: { issue: [[t, p]] } }] }
//   boundaries : [{ cid, q, outcomes: [{ name, price: 0 | 1, token }] }], issues cotées exactement 0 ou 1. Séparées des
//   marchés (non négociables, donc jamais affichées ni exécutées), elles périment les cotes antérieures de pm_history.json.
//   spread : écart bid-ask du carnet (champ gamma « spread », sinon bestAsk − bestBid), en points de probabilité ; null
//   s'il manque. Le même pour les deux issues (le carnet du « Non » est le miroir de celui du « Oui »).
import { fetchJson } from "../util.mjs";
import { causalQuotes } from "./quotes.mjs";

export const PM_CATALOG_CFG = Object.freeze({ limit: 200, histPts: 48 });
export const GAMMA_ACTIVE = (limit = 200) => `https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=${limit}&order=volume24hr&ascending=false`;
const arr = (x) => { try { return Array.isArray(x) ? x : JSON.parse(x || "[]"); } catch { return []; } };
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };

// écart bid-ask d'un marché gamma, strictement entre 0 et 1, sinon null
export function gammaSpread(m) {
  const s = Number(m?.spread), b = Number(m?.bestBid), a = Number(m?.bestAsk);
  if (Number.isFinite(s) && s > 0 && s < 1) return Math.round(s * 1e4) / 1e4;
  return Number.isFinite(a) && Number.isFinite(b) && a > b && b > 0 && a < 1 ? Math.round((a - b) * 1e4) / 1e4 : null;
}

// marché gamma → ligne du catalogue (issues à cote strictement entre 0 et 1)
export function normalizeGammaRow(m) {
  const names = arr(m.outcomes), px = arr(m.outcomePrices), toks = arr(m.clobTokenIds);
  const outcomes = names.map((name, i) => ({ name: String(name), price: num(px[i]), token: toks[i] ? String(toks[i]) : null })).filter((o) => o.price > 0 && o.price < 1);
  if (!m?.conditionId || !outcomes.length) return null;
  return { id: String(m.id), cid: m.conditionId, q: String(m.question || m.title || m.slug || m.conditionId).slice(0, 200), slug: m.slug || null, end: m.endDate || null,
    vol24: Math.round(num(m.volume24hr)), liq: Math.round(num(m.liquidity)), chg24: num(m.oneDayPriceChange), spread: gammaSpread(m), outcomes };
}

// issues d'un marché gamma cotées exactement 0 ou 1 (prix présent et numérique : un prix manquant n'est pas un zéro)
export function gammaBoundary(m) {
  const px = arr(m?.outcomePrices), toks = arr(m?.clobTokenIds);
  const outcomes = arr(m?.outcomes).map((name, i) => ({ name: String(name), raw: px[i], token: toks[i] ? String(toks[i]) : null }))
    .filter((o) => (typeof o.raw === "number" || (typeof o.raw === "string" && o.raw.trim() !== "")) && (Number(o.raw) === 0 || Number(o.raw) === 1)).map(({ name, raw, token }) => ({ name, price: Number(raw), token }));
  return m?.conditionId && outcomes.length ? { cid: m.conditionId, q: String(m.question || m.title || m.conditionId).slice(0, 200), outcomes } : null;
}

// pmHistory : pm_history.json (cotes horaires des ligues) → courbes récentes des issues présentes
export function buildPmCatalog(rows, { now = Date.now(), pmHistory = null, cfg = PM_CATALOG_CFG, source = "gamma-api (runner GitHub Actions)" } = {}) {
  const markets = rows.map(normalizeGammaRow).filter(Boolean).slice(0, cfg.limit);
  for (const m of markets) {
    const hist = {};
    for (const o of m.outcomes) { const e = pmHistory?.pm?.[`${m.cid}|${o.name}`]; const pts = causalQuotes(e?.pts, now).pts; if (pts.length) hist[o.name] = pts.slice(-cfg.histPts); }
    if (Object.keys(hist).length) m.hist = hist;
  }
  const boundaries = rows.map(gammaBoundary).filter(Boolean);
  return { at: new Date(now).toISOString(), source, markets, ...(boundaries.length ? { boundaries } : {}) };
}

// Jamais d'exception : en cas d'échec, le catalogue précédent est gardé (marqué « stale »). → { catalog, error }
export async function refreshPmCatalog(prev, { getJson = (u) => fetchJson(u, {}, 2), now = Date.now(), pmHistory = null, cfg = PM_CATALOG_CFG } = {}) {
  try {
    const rows = await getJson(GAMMA_ACTIVE(cfg.limit));
    if (!Array.isArray(rows) || !rows.length) throw new Error("réponse vide");
    return { catalog: buildPmCatalog(rows, { now, pmHistory, cfg }), error: null };
  } catch (e) {
    return { catalog: prev ? { ...prev, stale: true, error: String(e.message || e).slice(0, 120) } : null, error: `catalogue Polymarket : ${String(e.message || e).slice(0, 120)}` };
  }
}
