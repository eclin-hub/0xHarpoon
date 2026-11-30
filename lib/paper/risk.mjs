// Moteur de risque déterministe (SPEC §5). Appliqué après la décision IA, avant l'exécution.
// Il ne fait que calculer : tailles, stops, plafonds, mode de drawdown. Le simulateur exécute.
// Aucune entrée venue d'un LLM ne peut agrandir une taille : la conviction ne fait que choisir R entre rMin et rMax.
//
// Mesures :
// - Levier brut = Σ notionnel HL (au mark) + Σ valeur PM, rapporté à l'equity.
// - Exposition par facteur = |Σ notionnel HL signé| des positions du facteur (une paire long/short ne compte que pour son net).
//   Les paris Polymarket n'entrent pas dans les facteurs (perte bornée à la mise).
// - Occupation d'une poche = Σ coût restant des positions PM + Σ marge des positions HL
//   (notionnel / levier max par position ; poche border sans levier : notionnel entier).
import { CONFIG, factorOf } from "./config.mjs";

/* ---------- profil Polymarket des ligues (D1 et D2) ----------
   Une cote d'issue est bornée entre 0 et 1 et bouge par paliers (bruit de carnet) : un stop en ATR (quelques points) sortait
   les stratégies sur un simple repli (0,69 → 0,60). Profil dédié, appliqué par blueprint_eval (labo D1 et live D2/D3) :
   - stop en points de probabilité absolus : 16 points par défaut (0,69 → stop 0,53), ou le stop ATR du Blueprint s'il est
     plus large ; jamais sous 0,01 ni au-dessus de 0,99 ;
   - objectif adapté à la distance jusqu'aux bornes 0,95 (long) / 0,05 (short) : ratio objectif / stop du Blueprint
     (take_profit_atr / stop_atr), plafonné à la borne ; sans objectif dans le Blueprint, la borne elle-même ;
   - taille par pari plafonnée à 10 % du capital virtuel (15 % pour les perps) ;
   - coupe-circuit de relégation anticipée D2 à 20 % de drawdown (16 % sinon) pour une stratégie purement Polymarket ;
     l'observation de 45 trades ou 7 jours avant tout jugement de performance est inchangée.
   Le livre principal n'est pas concerné : ses paris Polymarket n'ont pas de stop (risque = mise, sortie par vote ou
   résolution). */
export const PM_PROFILE = Object.freeze({ stopPts: 0.16, tpHigh: 0.95, tpLow: 0.05, priceFloor: 0.01, priceCap: 0.99, maxNotional: 0.10, relegateMaxDD: 0.20 });
// plafond d'exposition cumulée sur un même thème / sous-jacent, en part du capital de la stratégie (D1 et D2/D3)
export const THEME_CAP = 0.25;
// actif ou stratégie Polymarket : clé « PM:… », proxy synthétique, préfixe pm_, groupe ALL_PM, ou série marquée kind « pm »
export const isPolymarket = (x) => (x && typeof x === "object" ? x.kind === "pm" : /^(PM:|pm_|PMPROXY)/i.test(String(x ?? "")) || x === "ALL_PM");
// issue complémentaire d'un marché binaire : « Yes » ↔ « No » ; autre issue X ↔ « ¬X » (contre X) ; proxy du labo D1
export function pmComplement(key) {
  const k = String(key);
  if (/^PMPROXY/.test(k)) return k === "PMPROXY" ? "PMPROXY|No" : "PMPROXY";
  const m = k.match(/^(PM:[^|]+\|)(.+)$/i);
  if (!m) return null;
  const o = m[2], lo = o.toLowerCase();
  return m[1] + (lo === "yes" ? "No" : lo === "no" ? "Yes" : o.startsWith("¬") ? o.slice(1) : "¬" + o);
}
// Thème / sous-jacent d'une position (plafond d'exposition cumulée par thème, D2/D3) : Polymarket d'après la question,
// perps d'après le symbole (dex HIP-3 retiré) ; perps et paris sur un même sous-jacent comptent ensemble.
export const THEMES = Object.freeze([["BTC", /\b(bitcoin|btc)\b/i], ["ETH", /\b(ethereum|eth|ether)\b/i], ["SOL", /\b(solana|sol)\b/i], ["XRP", /\b(xrp|ripple)\b/i],
  ["DOGE", /\b(dogecoin|doge)\b/i], ["HYPE", /\b(hyperliquid|hype)\b/i], ["FED", /\b(fed|fomc|powell|interest rates?|rate (cut|hike)s?)\b/i], ["OIL", /\b(oil|brent|wti|crude|opec)\b/i],
  ["GOLD", /\b(gold|xau)\b/i], ["NVDA", /\b(nvidia|nvda)\b/i], ["US-POL", /\b(trump|president|election|senate|congress|house majority)\b/i]]);
const THEME_ALIAS = { BRENTOIL: "OIL", CL: "OIL", WTI: "OIL", XAU: "GOLD", PAXG: "GOLD", KBTC: "BTC", UBTC: "BTC", UETH: "ETH" };
export function themeOf(key, title = null) {
  const k = String(key);
  if (/^(PM:|PMPROXY)/i.test(k)) { const hit = THEMES.find(([, re]) => re.test(String(title || ""))); return hit ? hit[0] : `PM:${(k.match(/^PM:([^|]+)/i)?.[1] ?? k).toLowerCase()}`; }
  const sym = k.replace(/^[a-z0-9]+:/i, "").toUpperCase();
  return THEME_ALIAS[sym] || sym;
}
export const isPmStrategy = (bp) => Array.isArray(bp?.universe) && bp.universe.length > 0 && bp.universe.every(isPolymarket);
// stop et objectif d'une position Polymarket. dir : +1 long, −1 short ; atrStop : distance du stop ATR du Blueprint ;
// rr : ratio objectif / stop du Blueprint (null : objectif à la borne). → { stop, tp, stopDist }
export function pmStopTp(entry, dir, { atrStop = 0, rr = null } = {}, p = PM_PROFILE) {
  const d = Math.max(p.stopPts, Number(atrStop) || 0);
  const stop = Math.min(p.priceCap, Math.max(p.priceFloor, entry - dir * d));
  const room = dir > 0 ? p.tpHigh - entry : entry - p.tpLow;
  const tp = room > 0 ? entry + dir * (rr > 0 ? Math.min(room, d * rr) : room) : null;
  return { stop, tp, stopDist: Math.abs(entry - stop) };
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sgn = (side) => (side === "long" ? 1 : -1);
const DAY = 86400e3;

export const MODES = Object.freeze({ normal: "normal", halveR: "halveR", reduceOnly: "reduceOnly", killed: "killed" });

// Mode selon le drawdown. L'arrêt d'urgence est définitif : seul un humain peut le lever (en éditant portfolio_state.json).
export function nextMode(prevMode, dd, cfg = CONFIG) {
  const r = cfg.risk, at = (x) => dd >= x - 1e-9;   // tolérance : 1 − 9000/10000 vaut 0.0999… en virgule flottante
  if (prevMode === MODES.killed || at(r.ddKill)) return MODES.killed;
  if (at(r.ddReduceOnly)) return MODES.reduceOnly;
  if (at(r.ddHalveR)) return MODES.halveR;
  return MODES.normal;
}

const hlNotional = (q) => q.size * (q.mark || q.entryPx);
const pocketUsage = (q, cfg) => (q.venue === "pm" ? q.cost : hlNotional(q) / (q.pocket === "border" ? 1 : cfg.risk.maxPositionLeverage));

export function riskState(portfolio, cfg = CONFIG) {
  const equity = portfolio.equity, peak = Math.max(portfolio.peakEquity ?? equity, equity);
  const dd = peak > 0 ? 1 - equity / peak : 0;
  const factors = {}, pockets = { core: 0, portage: 0, border: 0 }, markets = {};
  let gross = 0;
  for (const q of portfolio.positions) {
    pockets[q.pocket] = (pockets[q.pocket] || 0) + pocketUsage(q, cfg);
    if (q.venue === "hl") {
      const n = hlNotional(q);
      gross += n;
      const f = q.factor || factorOf(q.coin);
      factors[f] = (factors[f] || 0) + sgn(q.side) * n;
    } else {
      gross += q.value ?? q.cost;
      if (q.cid) markets[q.cid] = (markets[q.cid] || 0) + q.cost;
    }
  }
  return { equity, dd, mode: nextMode(portfolio.mode, dd, cfg), gross, grossLev: equity > 0 ? gross / equity : Infinity, factors, pockets, markets };
}

// Régime macro (regime_agent.mjs, cfg.regime = { sizeMult, minConviction }) : en MACRO_EVENT_STRESS et RISK_OFF_CRASH,
// taille × 0,5 et conviction minimale relevée à 70 pour toute nouvelle ouverture. Sans régime : inchangé.
export const minConvictionOf = (cfg = CONFIG) => Math.max(cfg.ai.minConviction, cfg.regime?.minConviction ?? 0);
const regimeTag = (cfg) => (cfg.regime?.minConviction ? ` (régime ${cfg.regime.regime})` : "");
// taille finale × multiplicateur du régime (0,5 en stress) ; tracé dans les plafonds et comme limite active
function applyRegime(c, cfg) {
  const m = cfg.regime?.sizeMult ?? 1;
  if (m !== 1 && c.usd > 0) { const name = `régime ${cfg.regime.regime} × ${m}`; c.caps.push({ name, value: c.usd * m }); c.usd *= m; c.binding = name; }
  return c;
}

// R (fraction de l'equity risquée) : rMin à la conviction minimale (60, ou 70 en régime de stress), rMax à 100, divisé par 2
// en mode halveR, 0 si ouverture interdite. Le multiplicateur de taille du régime s'applique à la taille finale (applyRegime),
// après tous les plafonds, pour qu'un plafond actif ne l'annule pas.
export function riskPerTrade(conviction, mode, cfg = CONFIG) {
  const { rMin, rMax } = cfg.risk, min = minConvictionOf(cfg);
  if (mode === MODES.reduceOnly || mode === MODES.killed) return 0;
  if (!Number.isFinite(conviction) || conviction < min) return 0;
  const r = rMin + (rMax - rMin) * clamp((conviction - min) / (100 - min), 0, 1);
  return mode === MODES.halveR ? r / 2 : r;
}

// Stop selon la volatilité : d = clip(2 × ATR / prix, 3 %, 15 %).
export function hlStop(price, atr, side, cfg = CONFIG) {
  const r = cfg.risk, d = clamp((r.stopAtrMult * atr) / price, r.stopMin, r.stopMax);
  return { dStop: d, stopPx: side === "long" ? price * (1 - d) : price * (1 + d) };
}

const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

// Applique un plafond : garde la plus petite taille et note quelle limite a joué.
function capper(start, label) {
  const c = { usd: start, binding: label, caps: [] };
  c.cap = (value, name) => { c.caps.push({ name, value }); if (value < c.usd) { c.usd = Math.max(0, value); c.binding = name; } return c; };
  return c;
}

// Ordre Hyperliquid. req = { coin, side, pocket, conviction, price, atr, targetPx?, expiresAt? }
export function sizeHl(portfolio, req, cfg = CONFIG) {
  const st = riskState(portfolio, cfg), r = cfg.risk, E = st.equity, pocket = req.pocket || "core";
  if (pocket === "portage") return refuse("la poche portage n'accepte que Polymarket");
  if (!(req.price > 0) || !(req.atr > 0)) return refuse("prix ou ATR manquant");
  if (req.side !== "long" && req.side !== "short") return refuse("sens invalide");
  const R = riskPerTrade(req.conviction, st.mode, cfg);
  if (!R) return refuse(st.mode === MODES.normal || st.mode === MODES.halveR ? `conviction ${req.conviction} < ${minConvictionOf(cfg)}${regimeTag(cfg)}` : `mode ${st.mode} : aucune ouverture`);
  const { dStop, stopPx } = hlStop(req.price, req.atr, req.side, cfg);
  const border = pocket === "border";
  if (border) {
    if (!req.expiresAt) return refuse("poche border : catalyseur daté (expiresAt) obligatoire");
    const rr = req.targetPx ? Math.abs(req.targetPx - req.price) / (req.price * dStop) : 0;
    if (rr < cfg.pockets.border.minRewardRisk) return refuse(`poche border : gain/risque ${rr.toFixed(2)} < ${cfg.pockets.border.minRewardRisk}`);
  }
  const lev = border ? cfg.pockets.border.leverage : r.maxPositionLeverage;
  const f = factorOf(req.coin), net = st.factors[f] || 0, s = sgn(req.side), capF = r.factorCap * E;
  const c = capper((R * E) / dStop, "risque R")
    .cap(r.perPositionEquityCap * E * r.maxPositionLeverage, "plafond par position")
    .cap(r.maxGrossLeverage * E - st.gross, "levier brut global")
    .cap(s * net >= 0 ? capF - Math.abs(net) : capF + Math.abs(net), `facteur ${f}`)
    .cap((cfg.pockets[pocket].maxShare * E - (st.pockets[pocket] || 0)) * lev, `poche ${pocket}`);
  if (border) c.cap(cfg.pockets.border.perIdeaUsd * (R / r.rMax), "mise par idée border");
  applyRegime(c, cfg);
  if (c.usd < r.minOrderUsd) return refuse(`taille ${c.usd.toFixed(2)} $ < minimum (limite : ${c.binding})`, { caps: c.caps });
  return { ok: true, order: { venue: "hl", coin: req.coin, side: req.side, pocket, usd: c.usd, stopPx, dStop, R, riskUsd: c.usd * dStop, factor: f,
    expiresAt: req.expiresAt ?? null, binding: c.binding }, caps: c.caps, mode: st.mode };
}

// Ordre Polymarket. req = { token, cid, pocket, conviction, price, end?, expiresAt? } — price = meilleur ask
export function sizePm(portfolio, req, cfg = CONFIG, now = Date.now()) {
  const st = riskState(portfolio, cfg), r = cfg.risk, E = st.equity, pocket = req.pocket || "core", P = cfg.pockets;
  if (!req.token || !(req.price > 0 && req.price < 1)) return refuse("jeton ou prix invalide");
  const R = riskPerTrade(req.conviction, st.mode, cfg);
  if (!R) return refuse(st.mode === MODES.normal || st.mode === MODES.halveR ? `conviction ${req.conviction} < ${minConvictionOf(cfg)}${regimeTag(cfg)}` : `mode ${st.mode} : aucune ouverture`);
  let c;
  if (pocket === "portage") {
    const pp = P.portage, days = req.end ? (Date.parse(req.end) - now) / DAY : Infinity;
    if (req.price < pp.minPrice || req.price > pp.maxPrice) return refuse(`portage : cote ${req.price} hors [${pp.minPrice}, ${pp.maxPrice}]`);
    if (!(days >= 0 && days <= pp.maxDays)) return refuse(`portage : échéance ${Number.isFinite(days) ? days.toFixed(1) + " j" : "inconnue"} > ${pp.maxDays} j`);
    c = capper(pp.maxStakeShare * E * (R / r.rMax), "mise portage")
      .cap(pp.maxStakeShare * E - (st.markets[req.cid] || 0), "plafond par marché");
  } else if (pocket === "border") {
    if (!req.expiresAt) return refuse("poche border : catalyseur daté (expiresAt) obligatoire");
    if (req.price > P.border.maxBuyPrice) return refuse(`poche border : prix ${req.price} > ${P.border.maxBuyPrice} (gain/risque < ${P.border.minRewardRisk})`);
    c = capper(P.border.perIdeaUsd * (R / r.rMax), "mise par idée border");
  } else c = capper(R * E, "risque R");
  c.cap(P[pocket].maxShare * E - (st.pockets[pocket] || 0), `poche ${pocket}`)
   .cap(r.maxGrossLeverage * E - st.gross, "levier brut global")
   .cap(portfolio.cash, "cash disponible");
  applyRegime(c, cfg);
  if (c.usd < r.minOrderUsd) return refuse(`mise ${c.usd.toFixed(2)} $ < minimum (limite : ${c.binding})`, { caps: c.caps });
  return { ok: true, order: { venue: "pm", token: String(req.token), cid: req.cid ?? null, pocket, usd: c.usd, R, riskUsd: c.usd,
    expiresAt: req.expiresAt ?? null, end: req.end ?? null, binding: c.binding }, caps: c.caps, mode: st.mode };
}

// Paire neutre (SPEC §3.3) : deux jambes de même notionnel, risque total R réparti sur les deux stops.
// legs = { long: { coin, price, atr }, short: { coin, price, atr } }
export function sizePair(portfolio, { long, short, conviction, pocket = "core" }, cfg = CONFIG) {
  const st = riskState(portfolio, cfg), r = cfg.risk, E = st.equity;
  if (!(long?.price > 0 && long?.atr > 0 && short?.price > 0 && short?.atr > 0)) return refuse("prix ou ATR manquant");
  if (long.coin === short.coin) return refuse("paire sur un seul actif");
  const R = riskPerTrade(conviction, st.mode, cfg);
  if (!R) return refuse(`mode ${st.mode} ou conviction < ${minConvictionOf(cfg)}${regimeTag(cfg)}`);
  const a = hlStop(long.price, long.atr, "long", cfg), b = hlStop(short.price, short.atr, "short", cfg);
  // exposition nette par facteur après la paire
  const fa = factorOf(long.coin), fb = factorOf(short.coin), capF = r.factorCap * E;
  const c = capper((R * E) / (a.dStop + b.dStop), "risque R")
    .cap(r.perPositionEquityCap * E * r.maxPositionLeverage, "plafond par position")
    .cap((r.maxGrossLeverage * E - st.gross) / 2, "levier brut global")
    .cap((cfg.pockets[pocket].maxShare * E - (st.pockets[pocket] || 0)) * r.maxPositionLeverage / 2, `poche ${pocket}`);
  if (fa !== fb) {   // facteurs différents : chaque jambe pèse sur son facteur
    const room = (net, s) => (s * net >= 0 ? capF - Math.abs(net) : capF + Math.abs(net));
    c.cap(room(st.factors[fa] || 0, 1), `facteur ${fa}`).cap(room(st.factors[fb] || 0, -1), `facteur ${fb}`);
  }
  applyRegime(c, cfg);
  if (c.usd < r.minOrderUsd) return refuse(`taille ${c.usd.toFixed(2)} $ < minimum (limite : ${c.binding})`, { caps: c.caps });
  const leg = (x, side, s) => ({ venue: "hl", coin: x.coin, side, pocket, usd: c.usd, stopPx: s.stopPx, dStop: s.dStop, factor: factorOf(x.coin) });
  return { ok: true, orders: [leg(long, "long", a), leg(short, "short", b)], R, riskUsd: c.usd * (a.dStop + b.dStop), binding: c.binding, caps: c.caps, mode: st.mode };
}

/* ---------------- garde-fous d'exécution ---------------- */

const HOUR = 3600e3;
const baseCoin = (coin) => String(coin || "").split(":").pop().toUpperCase();   // xyz:NVDA → NVDA

// Fermeture par vote : refusée avant guards.voteCloseMinHoldH de détention, sauf invalidation majeure
// (part des votes CLOSE ≥ 85 % et conviction moyenne ≥ 85). Stops, échéances et freins de drawdown passent par le
// simulateur et ne sont jamais concernés. d = { closeShare, conviction }.
export function voteCloseCheck(q, d, now = Date.now(), cfg = CONFIG) {
  const g = cfg.guards, heldH = (now - Date.parse(q.openedAt)) / HOUR;
  if (!(heldH < g.voteCloseMinHoldH)) return { ok: true };
  if ((d?.closeShare ?? 0) >= g.voteCloseOverride && (d?.conviction ?? 0) >= g.voteCloseOverride * 100) return { ok: true, override: true };
  return refuse(`sortie par vote refusée : ${heldH.toFixed(1)} h de détention < ${g.voteCloseMinHoldH} h (stop, échéance et freins de drawdown restent actifs)`);
}

// Clé de ré-entrée : l'actif Hyperliquid quel que soit le sens, ou le marché Polymarket.
export const exitKey = (x) => (x.venue === "pm" ? `pm:${String(x.cid || "").toLowerCase()}` : `hl:${baseCoin(x.coin)}`);

// exits : { clé → date ISO de la dernière fermeture complète }
export function reentryCheck(keys, exits = {}, now = Date.now(), cfg = CONFIG) {
  for (const k of keys) {
    const t = exits[k] ? Date.parse(exits[k]) : NaN, h = (now - t) / HOUR;
    if (h >= 0 && h < cfg.guards.reentryCooldownH) return refuse(`ré-entrée sur ${k.slice(3)} refusée : fermé il y a ${h.toFixed(1)} h (< ${cfg.guards.reentryCooldownH} h)`);
  }
  return { ok: true };
}

// Exposition corrélée : au plus guards.correlatedMaxSameSide positions du panier dans le même sens. legs = [{ coin, side }]
export function correlatedCheck(portfolio, legs, cfg = CONFIG) {
  const g = cfg.guards, inBasket = (c) => g.correlatedBasket.includes(baseCoin(c));
  for (const side of ["long", "short"]) {
    const add = legs.filter((l) => l.side === side && inBasket(l.coin)).length;
    if (!add) continue;
    const held = portfolio.positions.filter((q) => q.venue === "hl" && q.side === side && inBasket(q.coin)).length;
    if (held + add > g.correlatedMaxSameSide) return refuse(`panier corrélé : déjà ${held} ${side.toUpperCase()} sur ${g.correlatedBasket.join("/")} (max ${g.correlatedMaxSameSide})`);
  }
  return { ok: true };
}

// Seuil d'un intitulé de marché à barrière : « Will Bitcoin reach $61,000… », « …hit (HIGH) $160… », « above $60,000 ».
const BARRIER = /\b(hit|hits|touch|touches|reach|reaches|above|below)\b/i;
export function parseBarrier(title) {
  if (!BARRIER.test(title || "")) return null;
  const m = String(title).match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s*([kKmMbB])?\b/);
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || "").toLowerCase()] || 1, strike = Number(m[1].replace(/,/g, "")) * mult;
  return strike > 0 ? strike : null;
}

// Signal Polymarket à barrière : écarté si le seuil est à plus de guards.pmBarrierMaxDist du prix actuel.
export function barrierCheck(title, spot, cfg = CONFIG) {
  const strike = parseBarrier(title);
  if (strike == null || !(spot > 0)) return { ok: true, strike };
  const dist = Math.abs(strike / spot - 1);
  if (dist > cfg.guards.pmBarrierMaxDist) return refuse(`barrière Polymarket à ${(dist * 100).toFixed(1)} % du prix (${strike} contre ${spot}) > ${cfg.guards.pmBarrierMaxDist * 100} %`, { strike, dist });
  return { ok: true, strike, dist };
}

// Sorties imposées par le mode : tout fermer en cas d'arrêt d'urgence.
export const killExits = (portfolio) => portfolio.positions.map((q) => ({ id: q.id, reason: "kill" }));
