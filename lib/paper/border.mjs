// Propositions de la poche Border (SPEC §1, §2) : thèses asymétriques avec catalyseur daté, écrites 3 à 4 fois par jour
// par une tâche Claude planifiée (recherche web) dans `border_proposals.json` de la branche `border`.
// Le moteur ne les exécute pas telles quelles : elles deviennent des candidats soumis au même vote que les autres,
// puis au moteur de risque (prix ≤ 0,25 sur Polymarket, gain/risque ≥ 3 sur Hyperliquid, 300 $ par idée, sans levier,
// clôture automatique à la date du catalyseur).
//
// Format :
// { "updatedAt": "<ISO>", "proposals": [ {
//     "id": "<unique>", "createdAt": "<ISO>", "venue": "pm" | "hl",
//     "thesis": "<20 à 1000 caractères>", "catalyst": "<événement>", "catalystAt": "<ISO, futur, ≤ 90 jours>",
//     "conviction": 0-100, "sources": ["https://…", …],
//     "pm": { "cid": "0x…", "token": "<token_id>", "outcome": "Yes", "title": "<question>" },     // si venue = pm
//     "hl": { "coin": "xyz:CL", "side": "long" | "short", "targetPx": 95.5 }                     // si venue = hl
// } ] }
import { CONFIG } from "./config.mjs";
import { hlStop } from "./risk.mjs";
import { signalPoints } from "./quotes.mjs";
import { categoryOfHl, categoryOfPm } from "./scorer.mjs";
import { factorOf } from "./config.mjs";

const DAY = 86400e3, H = 3600e3;
const MAX_AGE_H = 24, MAX_HORIZON_D = 90, MAX_PER_CYCLE = 2;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const isStr = (x, min = 1, max = 1000) => typeof x === "string" && x.trim().length >= min && x.length <= max;

export function validateProposal(p, now = Date.now()) {
  if (!p || typeof p !== "object") return { ok: false, error: "pas un objet" };
  if (!isStr(p.id, 1, 80)) return { ok: false, error: "id manquant" };
  const created = Date.parse(p.createdAt), at = Date.parse(p.catalystAt);
  if (!Number.isFinite(created) || created > now + 5 * 60e3) return { ok: false, error: "createdAt invalide" };
  if (!Number.isFinite(at) || at <= now || at > now + MAX_HORIZON_D * DAY) return { ok: false, error: "catalystAt passé ou à plus de 90 jours" };
  if (!isStr(p.thesis, 20, 1000) || !isStr(p.catalyst, 3, 300)) return { ok: false, error: "thèse ou catalyseur manquant" };
  if (!(typeof p.conviction === "number" && p.conviction >= 0 && p.conviction <= 100)) return { ok: false, error: "conviction hors de 0 – 100" };
  if (!Array.isArray(p.sources) || !p.sources.length || p.sources.length > 10 || !p.sources.every((s) => /^https?:\/\/\S+$/.test(s))) return { ok: false, error: "sources : 1 à 10 adresses http(s)" };
  if (p.venue === "pm") { if (!isStr(p.pm?.token) || !isStr(p.pm?.cid) || !isStr(p.pm?.outcome, 1, 60)) return { ok: false, error: "pm.token, pm.cid ou pm.outcome manquant" }; }
  else if (p.venue === "hl") { if (!isStr(p.hl?.coin, 1, 40) || !["long", "short"].includes(p.hl?.side) || !(p.hl?.targetPx > 0)) return { ok: false, error: "hl.coin, hl.side ou hl.targetPx invalide" }; }
  else return { ok: false, error: "venue pm ou hl attendue" };
  return { ok: true, value: p };
}

// Propositions encore à soumettre au vote : valides, récentes (< 24 h), pas encore votées. markets/ohlc/pmBooks du cycle.
export function borderCandidates(file, seen = [], { markets = {}, ohlc = {}, pmBooks = {} } = {}, now = Date.now(), cfg = CONFIG) {
  const out = [], rejected = [], done = new Set(seen);
  for (const p of file?.proposals || []) {
    const id = `border|${p?.id}`;
    if (done.has(p?.id)) continue;
    const v = validateProposal(p, now);
    if (!v.ok) { rejected.push({ id, reason: `proposition border : ${v.error}` }); continue; }
    if (now - Date.parse(p.createdAt) > MAX_AGE_H * H) { rejected.push({ id, reason: "proposition border de plus de 24 h" }); continue; }
    const days = (Date.parse(p.catalystAt) - now) / DAY;
    const base = { id, type: "border", pocket: "border", score: cfg.signals.leadLagScore, proposalId: p.id, expiresAt: p.catalystAt,
      thesis: p.thesis, catalyst: p.catalyst, sources: p.sources, proposerConviction: p.conviction };
    if (p.venue === "pm") {
      const ask = pmBooks[p.pm.token]?.asks?.[0]?.[0];
      if (!(ask > 0)) { rejected.push({ id, reason: "proposition border : carnet Polymarket indisponible" }); continue; }
      if (ask > cfg.pockets.border.maxBuyPrice) { rejected.push({ id, reason: `proposition border : prix ${ask} > ${cfg.pockets.border.maxBuyPrice}` }); continue; }
      out.push({ ...base, venue: "pm", cid: p.pm.cid, token: p.pm.token, outcome: p.pm.outcome, title: p.pm.title ?? null, category: categoryOfPm({ title: p.pm.title || "" }) ?? "geopolitics",
        metrics: { price: ask, implied_prob: ask, reward_risk: r4((1 - ask) / ask), days_to_catalyst: r4(days) } });
    } else {
      const mark = markets[p.hl.coin]?.mark, atr = ohlc[p.hl.coin]?.atr;
      if (!(mark > 0) || !(atr > 0)) { rejected.push({ id, reason: "proposition border : prix ou ATR manquant" }); continue; }
      const { dStop } = hlStop(mark, atr, p.hl.side, cfg), dir = p.hl.side === "long" ? 1 : -1, rr = (dir * (p.hl.targetPx - mark)) / (mark * dStop);
      if (rr < cfg.pockets.border.minRewardRisk) { rejected.push({ id, reason: `proposition border : gain/risque ${rr.toFixed(2)} < ${cfg.pockets.border.minRewardRisk}` }); continue; }
      out.push({ ...base, venue: "hl", coin: p.hl.coin, side: p.hl.side, targetPx: p.hl.targetPx, category: categoryOfHl(p.hl.coin), factor: factorOf(p.hl.coin),
        metrics: { mark: r4(mark), atr14: r4(atr), atr_pct: r4(atr / mark), target_px: p.hl.targetPx, stop_dist_pct: r4(dStop), reward_risk: r4(rr), days_to_catalyst: r4(days) } });
    }
    if (out.length >= MAX_PER_CYCLE) break;
  }
  return { candidates: out, rejected };
}

// Besoins réseau du cycle pour ces propositions (avant de construire les candidats)
export function borderNeeds(file, seen = []) {
  const ps = (file?.proposals || []).filter((p) => p && !seen.includes(p.id));
  return { tokens: ps.filter((p) => p.venue === "pm").map((p) => p.pm?.token).filter(Boolean), coins: ps.filter((p) => p.venue === "hl").map((p) => p.hl?.coin).filter(Boolean) };
}

export const markSeen = (seen = [], ids = []) => [...new Set([...seen, ...ids])].slice(-200);

/* ---------------- candidats Polymarket du livre principal (mouvements de cote) ---------------- */
// Le livre Paper n'ouvrait aucune position Polymarket : les seuls candidats Polymarket venaient des baleines du relevé
// (rares) ou de la poche border. Chaque cycle, les PM_MOVERS.max meilleurs marchés de pm_history.json dont la cote a bougé
// nettement sur 2 h ou 24 h sont soumis au même vote que les autres candidats, puis au moteur de risque inchangé.
// Règle Polymarket de D2 : on ACHÈTE toujours une issue (jamais de SHORT) ; une cote qui baisse sur « Yes » devient un
// LONG « No » (et inversement), prix et mouvements exprimés dans la probabilité de l'issue achetée ; un seul pari par
// marché (pas de Yes ET No sur le même événement, ni de marché déjà en portefeuille ou déjà candidat).
// Filtres : cote de l'issue achetée dans [0,12 ; 0,88], dernière cote de moins de 3 h, marché présent au catalogue actif
// (pm_catalog.json, top 200 par volume 24 h) avec liquidité et volume 24 h ≥ 1 000 $. Issue multiple en baisse : écartée
// (pas de jeton « contre X » à acheter).
export const PM_MOVERS = Object.freeze({ max: 3, minPrice: 0.12, maxPrice: 0.88, move2h: 0.03, move24h: 0.06, maxStaleH: 3, minLiq: 1000, minVol24: 1000 });
const YN = { yes: "No", no: "Yes" };

// cote à (au plus tard) now − h heures, si le point n'a pas plus de 2 h de retard sur cette date
function pxAgo(pts, now, h) {
  const at = now - h * H;
  for (let i = pts.length - 1; i >= 0; i--) if (pts[i][0] <= at) return pts[i][0] >= at - 2 * H ? pts[i][1] : null;
  return null;
}

// pmHist : pm_history.json ; pmCatalog : pm_catalog.json ; portfolio : positions ouvertes ; taken : candidats du dossier
export function pmMoverCandidates(pmHist, { pmCatalog = null, portfolio = null, taken = [], now = Date.now(), cfg = PM_MOVERS } = {}) {
  const rows = new Map((pmCatalog?.markets || []).map((m) => [String(m.cid).toLowerCase(), m]));
  const busy = new Set([...(portfolio?.positions || []).filter((q) => q.venue === "pm"), ...taken.filter((c) => c.venue === "pm")].map((x) => String(x.cid || "").toLowerCase()));
  const best = new Map(), rejected = [];
  for (const [k, e] of Object.entries(pmHist?.pm || {})) {
    const pts = signalPoints(e?.pts, now), last = pts.at(-1), cid = String(e?.cid || "").toLowerCase();
    if (!cid || !last || now - last[0] > cfg.maxStaleH * H || busy.has(cid)) continue;
    const p = last[1], p2 = pxAgo(pts, now, 2), p24 = pxAgo(pts, now, 24);
    const m2 = p2 == null ? null : p - p2, m24 = p24 == null ? null : p - p24;
    const s2 = m2 == null ? 0 : Math.abs(m2) / cfg.move2h, s24 = m24 == null ? 0 : Math.abs(m24) / cfg.move24h, strength = Math.max(s2, s24);
    if (strength < 1) continue;                                   // pas d'écart significatif
    const id0 = `pmmove|${e.cid}|${e.outcome}`, row = rows.get(cid);
    if (!row) { rejected.push({ id: id0, reason: "Polymarket : marché hors du catalogue actif (liquidité inconnue)" }); continue; }
    if (!(row.liq >= cfg.minLiq && row.vol24 >= cfg.minVol24)) { rejected.push({ id: id0, reason: `Polymarket : liquidité ${row.liq} $ / volume 24 h ${row.vol24} $ < ${cfg.minLiq} $` }); continue; }
    if (row.end && Date.parse(row.end) <= now) continue;
    const dir = Math.sign(s2 >= s24 ? m2 : m24);
    // issue achetée : celle qui monte, ou l'issue opposée d'un marché Oui / Non quand la cote baisse
    let outcome = e.outcome, token = e.token, price = row.outcomes?.find((o) => o.name === e.outcome)?.price ?? p;
    if (dir < 0) {
      const other = YN[String(e.outcome).toLowerCase()] ?? (row.outcomes?.length === 2 ? row.outcomes.find((o) => o.name !== e.outcome)?.name : null);
      const o = other ? row.outcomes?.find((x) => x.name.toLowerCase() === other.toLowerCase()) : null;
      if (!o) { rejected.push({ id: id0, reason: "Polymarket : cote en baisse sur une issue multiple, pas d'issue opposée à acheter (jamais de SHORT)" }); continue; }
      outcome = o.name; token = o.token ?? pmHist.pm[`${e.cid}|${o.name}`]?.token ?? null; price = o.price > 0 ? o.price : 1 - p;
    }
    const id = `pmmove|${e.cid}|${outcome}`;
    if (!token) { rejected.push({ id, reason: "Polymarket : jeton de l'issue inconnu" }); continue; }
    if (!(price >= cfg.minPrice && price <= cfg.maxPrice)) { rejected.push({ id, reason: `Polymarket : cote ${r4(price)} hors [${cfg.minPrice} ; ${cfg.maxPrice}]` }); continue; }
    const title = row.q ?? e.title ?? null, days = row.end ? (Date.parse(row.end) - now) / DAY : null;
    const cand = { id, type: "pm_move", venue: "pm", pocket: "core", cid: e.cid, token, outcome, title, category: categoryOfPm({ title: title || "" }) ?? "geopolitics", score: r4(strength),
      metrics: { price: r4(price), implied_prob: r4(price), move_2h: r4(m2 == null ? null : outcome !== e.outcome ? -m2 : m2), move_24h: r4(m24 == null ? null : outcome !== e.outcome ? -m24 : m24),
        liquidity_usd: Math.round(row.liq), volume_24h_usd: Math.round(row.vol24), days_to_end: r4(days), end: row.end ?? null, signal_outcome: e.outcome, signal_price: r4(p) } };
    const prev = best.get(cid);   // un seul pari par marché : le mouvement le plus net
    if (!prev || prev.score < cand.score) best.set(cid, cand);
  }
  const sorted = [...best.values()].sort((a, b) => b.score - a.score);
  for (const c of sorted.slice(cfg.max)) rejected.push({ id: c.id, reason: `Polymarket : hors des ${cfg.max} plus forts mouvements de cote` });
  return { candidates: sorted.slice(0, cfg.max), rejected };
}
