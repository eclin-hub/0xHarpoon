// Historique horaire des cotes Polymarket des ligues (data/paper/pm_history.json, non publié).
// market_history.json ne garde que 48 h et seulement les marchés tenus par les baleines du relevé : une stratégie D2 qui
// vise Polymarket démarrait avec une série vide ou trouée, et ses indicateurs (ATR 14, z-score 20, momentum sur 50 barres)
// restaient nuls. Ici : une cote par heure et par issue, gardée 14 jours, alimentée à chaque cycle par market_history.json
// et amorcée par l'historique public du CLOB (prices-history, fidélité 1 h) pour toute issue sous 48 points.
//   pm_history : { version, updatedAt, pm: { "cid|outcome": { cid, outcome, title, token, coin, view, pts: [[t, p]], spr?: [[t, s]] } } }
//   pts : p strictement entre 0 et 1 = cote exécutable ; 0 ou 1 = frontière ; null = deux prix au même instant. Toute
//   lecture passe par quotes.mjs, qui refuse les deux derniers comme prix et ne se replie pas sur une cote antérieure.
//   spr : écart bid-ask horaire observé (catalogue gamma, carnets CLOB du cycle), en points de probabilité — coût
//   d'exécution des ligues (blueprint_eval.pmSpreadAt) ; à défaut, l'estimateur de Roll sur les cotes.
import { refreshView } from "../topics.mjs";
import { hourlyCausal, causalPoints, isExec } from "./quotes.mjs";

const H = 3600e3;
export const PM_HISTORY_CFG = Object.freeze({ keepD: 14, minPts: 48, backfillMax: 12 });
export const emptyPmHistory = () => ({ version: 1, updatedAt: null, pm: {} });

// un écart bid-ask par heure pleine : le plus récent ; au même instant, le dernier donné (carnet avant catalogue)
function hourlySpr(pts, now) {
  const by = new Map();
  for (const [t, s] of pts) { if (!(Number.isFinite(t) && t <= now && s > 0 && s < 1)) continue; const h = Math.floor(t / H), q = by.get(h); if (!q || t >= q[0]) by.set(h, [t, s]); }
  return [...by.values()].sort((a, b) => a[0] - b[0]);
}

// Fusionne les cotes de market_history.json ; points de plus de keepD jours effacés.
export function updatePmHistory(ph, history, { now = Date.now(), cfg = PM_HISTORY_CFG } = {}) {
  const out = { ...emptyPmHistory(), ...(ph || {}), pm: { ...(ph?.pm || {}) } }, keep = now - cfg.keepD * 24 * H;
  for (const [k, e] of Object.entries(history?.pm || {})) {
    const prev = out.pm[k];
    out.pm[k] = { cid: e.cid, outcome: e.outcome, title: e.title ?? prev?.title ?? null, token: e.token ?? prev?.token ?? null, coin: e.coin ?? prev?.coin ?? null, view: e.view ?? prev?.view ?? null,
      pts: hourlyCausal([...(prev?.pts || []), ...(e.pts || [])], now), ...(prev?.spr ? { spr: prev.spr } : {}) };
  }
  for (const [k, e0] of Object.entries(out.pm)) {   // copie : l'historique reçu n'est jamais modifié en place
    const e = (out.pm[k] = { ...e0, view: refreshView(e0), pts: hourlyCausal(e0.pts, now).filter(([t]) => t >= keep) });
    if (e.spr) { e.spr = e.spr.filter(([t]) => t >= keep); if (!e.spr.length) delete e.spr; }
    if (!e.pts.length) delete out.pm[k];
  }
  out.updatedAt = new Date(now).toISOString();
  return out;
}

// Cotes du catalogue public (pm_catalog.json, rafraîchi à chaque cycle par le runner) versées dans l'historique.
// Pourquoi (audit du 02/12/2026) : market_history.json ne suit que les issues tenues par les baleines du relevé ; une
// issue qu'elles quittent n'avait plus de cote (3 marchés actifs sur 12 figés depuis 9 à 25 h), sortait du catalogue
// des ligues (cote de moins de 3 h exigée) et les stratégies D2 qui la visaient cessaient de trader.
// Seuls les marchés déjà suivis (un conditionId présent dans l'historique) sont mis à jour, les deux issues comprises
// (l'issue opposée est créée si elle manque) : l'historique ne gonfle pas avec les 200 marchés du catalogue.
export function ingestCatalog(ph, catalog, { now = Date.now(), cfg = PM_HISTORY_CFG } = {}) {
  const out = { ...emptyPmHistory(), ...(ph || {}), pm: { ...(ph?.pm || {}) } };
  const t = Date.parse(catalog?.at);
  if (!catalog?.markets?.length || catalog.stale || !Number.isFinite(t) || t > now || now - t > 2 * H) return { ph: out, updated: 0 };
  const tracked = new Set(Object.values(out.pm).map((e) => String(e.cid).toLowerCase()));
  let updated = 0;
  // issues à 0 ou 1 : hors des lignes publiées (catalog.boundaries), versées ici comme frontières non exécutables
  for (const m of [...catalog.markets, ...(catalog.boundaries || [])]) {
    if (!tracked.has(String(m.cid).toLowerCase())) continue;
    for (const o of m.outcomes || []) {
      if (!(typeof o.price === "number" && o.price >= 0 && o.price <= 1)) continue;
      const k = `${m.cid}|${o.name}`, prev = out.pm[k];
      const spr = m.spread > 0 && m.spread < 1 ? hourlySpr([...(prev?.spr || []), [t, m.spread]], now).filter(([x]) => x >= now - cfg.keepD * 24 * H) : prev?.spr;
      out.pm[k] = { cid: m.cid, outcome: o.name, title: prev?.title ?? m.q ?? null, token: prev?.token ?? o.token ?? null, coin: prev?.coin ?? null, view: prev?.view ?? null,
        pts: hourlyCausal([...(prev?.pts || []), [t, o.price]], now).filter(([x]) => x >= now - cfg.keepD * 24 * H), ...(spr?.length ? { spr } : {}) };
      updated++;
    }
  }
  return { ph: out, updated };
}

// Écarts bid-ask des carnets CLOB lus pendant le cycle (pmBooks : jeton → { bids, asks }), versés dans spr des issues
// suivies dont le jeton correspond ; prime sur l'écart du catalogue de la même heure (hourly garde la dernière valeur).
export function ingestBooks(ph, pmBooks, { now = Date.now(), cfg = PM_HISTORY_CFG } = {}) {
  const out = { ...emptyPmHistory(), ...(ph || {}), pm: { ...(ph?.pm || {}) } }, keep = now - cfg.keepD * 24 * H;
  let updated = 0;
  for (const [k, e] of Object.entries(out.pm)) {
    const b = e.token ? pmBooks?.[e.token] : null, bid = b?.bids?.[0]?.[0], ask = b?.asks?.[0]?.[0];
    if (!(bid > 0 && ask < 1 && ask > bid)) continue;
    out.pm[k] = { ...e, spr: hourlySpr([...(e.spr || []), [now, Math.round((ask - bid) * 1e4) / 1e4]], now).filter(([t]) => t >= keep) };
    updated++;
  }
  return { ph: out, updated };
}

// Amorçage : issues sous minPts points dont le jeton CLOB est connu (prioritaires : celles des stratégies, keys).
// held : issues tenues par un carnet et sans cote récente (quotes.staleHeld), relues même au-delà de minPts et en premier.
// fetchHist(token) → [[tMs, p]] ; jamais d'exception. → { ph, filled: [clé], errors }
export async function backfillPmHistory(ph, fetchHist, { keys = null, held = [], now = Date.now(), cfg = PM_HISTORY_CFG } = {}) {
  const out = structuredClone(ph || emptyPmHistory()), errors = [], filled = [];
  const bare = (k) => String(k).replace(/^PM:/, ""), thin = (k) => out.pm[k].pts.filter(([, p]) => isExec(p)).length < cfg.minPts;
  const want = [...new Set([...held.map(bare).filter((k) => out.pm[k]?.token), ...(keys ? keys.map(bare) : Object.keys(out.pm)).filter((k) => out.pm[k]?.token && thin(k))])].slice(0, cfg.backfillMax);
  for (const k of want) {
    try {
      const pts = await fetchHist(out.pm[k].token);
      if (!causalPoints(pts, now).length) { errors.push(`${k.slice(0, 18)}… : historique CLOB vide`); continue; }
      out.pm[k].pts = hourlyCausal([...pts, ...out.pm[k].pts], now).filter(([t]) => t >= now - cfg.keepD * 24 * H);
      filled.push(k);
    } catch (e) { errors.push(`${k.slice(0, 18)}… : ${String(e.message || e).slice(0, 80)}`); }
  }
  return { ph: out, filled, errors };
}

// Vue au format de market_history.json ({ pm }) : catalogue de l'univers et séries des ligues
export const asHistory = (ph, history = null) => ({ ...(history || {}), pm: { ...(history?.pm || {}), ...(ph?.pm || {}) } });
