// Project Zephyr · Brique 2 et 3 : deux stratégies météo algorithmiques (aucun appel LLM), dimensionnement micro-bankroll,
// carnets virtuels et ligue Zephyr.
//
// Zephyr-1 · Ensemble Forecast Arbitrage : achat d'une tranche (Oui) ou de son contraire (Non) quand la probabilité de
//   l'ensemble ECMWF / GFS / ICON dépasse le meilleur ask d'au moins 12 points (edge net, après spread et frais), cote dans
//   [0,08 ; 0,88]. Taille : ¼ Kelly, plafonnée par 10 % du notionnel au meilleur prix (zéro impact) et par le portefeuille.
// Zephyr-2 · Thermal Anomaly Mean-Reversion : la moyenne implicite des cotes s'écarte de plus de 2,2 écarts-types de la
//   normale saisonnière de la station alors que la moyenne de l'ensemble est déjà revenue d'au moins 0,5 écart-type vers
//   la normale, et la queue extrême est sur-cotée : achat de la tranche centrale (mode de l'ensemble) si elle est
//   sous-cotée d'au moins 6 points.
// Exécution : paris tenus jusqu'à la résolution (marchés quotidiens), deux échelles de capital en parallèle : 10 000 $
//   (carnet Paper, aligné sur les ligues) et 1 000 $ (échelle réelle visée). Règlement par la résolution du CLOB, ou, à
//   défaut 72 h après la journée, par la T max relevée par Open-Meteo (lecture arrondie de la station).
// Ligue Zephyr (parallèle aux 6 places de D2, qu'elle n'occupe pas) : D1 = labo Monte Carlo des erreurs de prévision
//   (verdict officiel league_engine.d1Verdict) + protocole 35 graines météo (mêmes seuils que synthetic_market.PROTOCOL_35) ;
//   D2 = carnet virtuel 10 000 $ sur les vrais marchés, promotion / relégation aux seuils officiels LEAGUE.d2 ; D3 =
//   champion météo (coupe-circuit LEAGUE.d3.maxDD).
import { pocketVerdict } from "./verdict.mjs";
import { WEATHER_CFG, bookDepth, weatherLiquidityOk, maxOrderUsd, ensembleDistribution, binProbability, toUnit, loOf, hiOf, inBin, calibrate, calibrated, forecastGroup, localDate } from "./weather_oracle.mjs";
import { Phi } from "./cross_venue.mjs";
import { rng, PROTOCOL_35, BENCH } from "./synthetic_market.mjs";
import { tradeMetrics } from "./blueprint_eval.mjs";
import { LEAGUE, d1Verdict } from "./league_engine.mjs";
import { PM_PROFILE } from "./risk.mjs";

const DAY = 86400e3, H = 3600e3;
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const iso = (t) => new Date(t).toISOString();

export const ZEPHYR_CFG = Object.freeze({
  z1: { minEdge: 0.12, band: [0.08, 0.88], kellyFrac: 0.25, maxPerEvent: 2 },
  z2: { zMin: 2.2, converge: 0.5, minEdge: 0.06, overpriced: 0.05, band: [0.08, 0.88], kellyFrac: 0.25 },
  sizing: { maxTicketPct: 0.04, maxExposurePct: 0.2, maxEventPct: 0.04, minTicketUsd: 5, minShares: 5, maxSlippage: 0.005 },
  // échelle réelle 1 000 $ : la profondeur ne borne plus les ordres (10 % du meilleur niveau ≫ ticket) ; le labo donne un
  // drawdown proportionnel au risque par ticket → 1,5 % par ticket (≈ 15 $), 8 % d'exposition, 3 % par événement
  sizingByScale: { micro: { maxTicketPct: 0.015, maxExposurePct: 0.08, maxEventPct: 0.03 } },
  // disjoncteur de drawdown (depuis le sommet du carnet) : taille ÷ 2 dès 4 % ; à 6 %, pause de 3 jours, puis taille ÷ 4
  // tant que le drawdown n'est pas repassé sous 4 %
  brake: { halveAt: 0.04, pauseAt: 0.06, pauseDays: 3, afterPause: 0.25 },
  // rodage de la calibration d'une station : aucun pari avant 3 observations, Kelly ÷ 2 jusqu'à 10
  warmup: { minObs: 3, fullObs: 10 },
  feeRate: 0,                     // frais taker Polymarket des marchés météo (0 aujourd'hui) : edge net = p − ask − frais
  scales: { paper: 10_000, micro: 1_000 },
  settle: { clobAfterH: 6, meteoAfterH: 72 },
});
export const ZEPHYR_STRATEGIES = Object.freeze([
  { id: "zephyr-1", key: "z1", name: "Zephyr-1 · Ensemble Forecast Arbitrage", family: "weather_arbitrage",
    thesis: "Probabilité d'ensemble ECMWF / GFS / ICON contre le meilleur ask Polymarket : achat quand l'edge net atteint 12 points, ¼ Kelly plafonné par la profondeur." },
  { id: "zephyr-2", key: "z2", name: "Zephyr-2 · Thermal Anomaly Mean-Reversion", family: "weather_mean_reversion",
    thesis: "Les parieurs extrapolent une anomalie thermique (|z| > 2,2 contre la normale) alors que l'ensemble revient déjà vers la normale : achat de la tranche centrale sous-cotée." },
]);

/* ---------------- dimensionnement micro-bankroll et garde-fou anti-slippage ---------------- */
// Kelly d'un pari binaire acheté au prix a avec une probabilité p : f* = (p − a) / (1 − a)
export const kellyFraction = (p, a) => (a > 0 && a < 1 && p > a ? (p - a) / (1 - a) : 0);
// prix moyen d'exécution d'un achat de `usd` dollars en remontant les asks
export function fillPrice(book, usd) {
  let left = usd, shares = 0, cost = 0;
  for (const [p, s] of (book?.asks || []).slice().sort((a, b) => a[0] - b[0])) {
    if (left <= 1e-9) break;
    const take = Math.min(left, p * s); shares += take / p; cost += take; left -= take;
  }
  return left > 1e-6 || !shares ? null : { avg: cost / shares, shares, cost };
}
// → { ok, usd, shares, price, kelly, capBy, why }
// riskMult : multiplicateur de risque (disjoncteur, rodage) appliqué à la taille finale, après tous les plafonds
export function sizeOrder({ p, book, bankroll, exposure = 0, eventExposure = 0, kellyFrac = 0.25, riskMult = 1, scale = "paper", cfg = ZEPHYR_CFG, wcfg = WEATHER_CFG }) {
  const depth = bookDepth(book, wcfg), s = { ...cfg.sizing, ...(cfg.sizingByScale?.[scale] || {}) };
  if (!depth) return { ok: false, why: "carnet vide" };
  if (!weatherLiquidityOk(depth, wcfg)) return { ok: false, why: `profondeur ${r2(depth.depthUsd)} $ < ${wcfg.minDepthUsd} $` };
  const ask = depth.bestAsk, k = kellyFraction(p, ask);
  if (!(k > 0)) return { ok: false, why: "pas d'edge" };
  const caps = { kelly: bankroll * kellyFrac * k, ticket: bankroll * s.maxTicketPct, impact: maxOrderUsd(depth, wcfg),
    exposition: Math.max(0, bankroll * s.maxExposurePct - exposure), evenement: Math.max(0, bankroll * s.maxEventPct - eventExposure) };
  const [capBy0, usd0] = Object.entries(caps).sort((a, b) => a[1] - b[1])[0], usd = usd0 * riskMult, capBy = riskMult < 1 ? `${capBy0} × ${riskMult}` : capBy0;
  const minShares = Math.max(s.minShares, depth.minSize ?? 0);
  if (usd < s.minTicketUsd) return { ok: false, why: `ticket ${r2(usd)} $ < ${s.minTicketUsd} $ (plafond : ${capBy})`, capBy, kelly: r4(k) };
  if (usd / ask < minShares) return { ok: false, why: `${r2(usd / ask)} parts < minimum ${minShares}`, capBy, kelly: r4(k) };
  const fill = fillPrice(book, usd);
  if (!fill || fill.avg - ask > s.maxSlippage) return { ok: false, why: `glissement ${fill ? r4(fill.avg - ask) : "∞"} > ${s.maxSlippage}`, capBy, kelly: r4(k) };
  return { ok: true, usd: r2(usd), shares: r2(fill.shares), price: r4(fill.avg), kelly: r4(k), capBy, depthUsd: depth.depthUsd, bestLevelUsd: depth.bestLevelUsd };
}

/* ---------------- signaux ---------------- */
const inBand = (x, [a, b]) => x >= a && x <= b;

/* ---------------- télémétrie des filtres d'entrée (11/12/2026) ----------------
   Compteurs cumulés des refus d'entrée des stratégies Zephyr en D2 / D3, par motif :
     edge_insuffisant  : tranche évaluée sur un carnet dont l'edge net reste sous le seuil (ou « pas d'edge » au dimensionnement) ;
     spread_trop_large : garde-fou anti-glissement (prix moyen en remontant le carnet > ask + 0,5 point) ;
     profondeur_L2     : carnet vide ou sous 150 $, ticket ramené sous le minimum par le plafond d'impact, parts sous le minimum ;
     hors_univers      : marché hors fenêtre / sans ensemble, cote hors de la bande [0,08 ; 0,88] ;
     autre             : déjà joué, rodage de la calibration, disjoncteur, plafonds Kelly / ticket / exposition, trésorerie.
   Un refus par tranche (et par côté) évaluée et par cycle, ou par marché hors fenêtre ; carnet 10 000 $ (celui de la ligue). */
export const ZEPHYR_REJECTS = Object.freeze(["edge_insuffisant", "spread_trop_large", "profondeur_L2", "hors_univers", "autre"]);
export const TELEMETRY_TARGET = 30;   // échantillon visé : 30 trades live clos
export const emptyRejects = () => Object.fromEntries(ZEPHYR_REJECTS.map((k) => [k, 0]));
// motif d'un refus de dimensionnement ou d'ouverture (sizeOrder / openSignals : size.why, size.capBy)
export function rejectReason(size) {
  const w = String(size?.why || "");
  if (/^pas d'edge/.test(w)) return "edge_insuffisant";
  if (/^glissement/.test(w)) return "spread_trop_large";
  if (/^carnet vide|^profondeur|parts < minimum/.test(w) || (/^ticket/.test(w) && size?.capBy === "impact")) return "profondeur_L2";
  return "autre";
}
// group : sortie de weather_oracle.forecastGroup (bins avec pMeteo) ; books : { token → carnet normalisé }
// → [{ strategy, key, cid, token, side, p, ask, edge, label, … }]
// tally(motif) : facultatif, compte les refus (télémétrie) ; sans effet sur les signaux
export function zephyr1Signals(groups, books, cfg = ZEPHYR_CFG, wcfg = WEATHER_CFG, tally = null) {
  const c = cfg.z1, out = [];
  for (const g of groups || []) {
    if (!g.tradable || !g.dist) { tally?.("hors_univers"); continue; }
    const cand = [];
    for (const b of g.bins) {
      if (b.pMeteo == null) continue;
      for (const side of ["Yes", "No"]) {
        const token = side === "Yes" ? b.yesToken : b.noToken, book = books?.[token], depth = bookDepth(book, wcfg);
        if (!token || !depth) continue;
        const p = side === "Yes" ? b.pMeteo : 1 - b.pMeteo, ask = depth.bestAsk, edge = p - ask - cfg.feeRate * ask;
        if (edge < c.minEdge) tally?.("edge_insuffisant"); else if (!inBand(ask, c.band)) tally?.("hors_univers");
        if (edge >= c.minEdge && inBand(ask, c.band)) cand.push({ strategy: "zephyr-1", calN: g.calN ?? 0, key: g.key, city: g.city, cityName: g.cityName ?? null, date: g.date, unit: g.unit, cid: b.cid, token, side, label: b.label,
          lo: b.lo, hi: b.hi, p: r4(p), ask, edge: r4(edge), depthUsd: depth.depthUsd, liquid: weatherLiquidityOk(depth, wcfg), q: b.q });
      }
    }
    const pick = [], usedCid = new Set();
    for (const x of cand.sort((a, b) => b.edge - a.edge)) { if (pick.length >= c.maxPerEvent || usedCid.has(x.cid)) continue; usedCid.add(x.cid); pick.push(x); }
    out.push(...pick);
  }
  return out;
}
// centre d'une tranche (tranches extrêmes : un degré au-delà de la borne)
const center = (b) => (loOf(b) === -Infinity ? b.hi - 1 : hiOf(b) === Infinity ? b.lo + 1 : (b.lo + b.hi) / 2);
const mid = (b, books) => { const yb = books?.[b.yesToken], d = bookDepth(yb); return d?.bestBid != null ? (d.bestAsk + d.bestBid) / 2 : b.price ?? d?.bestAsk ?? null; };
export function anomalyState(g, books) {
  if (!g?.dist || !g.normal?.sigma) return null;
  const f = g.unit === "F" ? 1.8 : 1, muN = toUnit(g.normal.mu, g.unit), sdN = g.normal.sigma * f;
  const ws = g.bins.map((b) => [center(b), mid(b, books)]).filter(([, p]) => p != null && p > 0);
  const tot = ws.reduce((a, [, p]) => a + p, 0);
  if (!(tot > 0)) return null;
  const muMkt = ws.reduce((a, [x, p]) => a + x * p, 0) / tot, muEns = toUnit(g.dist.mu, g.unit);
  return { muMkt: r2(muMkt), muEns: r2(muEns), muNormal: r2(muN), sdNormal: r2(sdN), zMkt: r2((muMkt - muN) / sdN), zEns: r2((muEns - muN) / sdN) };
}
export function zephyr2Signals(groups, books, cfg = ZEPHYR_CFG, wcfg = WEATHER_CFG, tally = null) {
  const c = cfg.z2, out = [];
  for (const g of groups || []) {
    if (!g.tradable || !g.dist) { tally?.("hors_univers"); continue; }
    const a = anomalyState(g, books);
    if (!a || !(Math.abs(a.zMkt) > c.zMin) || !(Math.abs(a.zEns) <= Math.abs(a.zMkt) - c.converge)) continue;
    // queue extrême (au-delà de la moyenne de l'ensemble + 1 σ, du côté de l'anomalie) sur-cotée
    const dir = Math.sign(a.zMkt), sdU = g.dist.sigma * (g.unit === "F" ? 1.8 : 1), edgeLine = a.muEns + dir * sdU;
    const tail = g.bins.filter((b) => (dir > 0 ? center(b) > edgeLine : center(b) < edgeLine));
    const tailPx = tail.reduce((s, b) => s + (mid(b, books) ?? 0), 0), tailP = tail.reduce((s, b) => s + (b.pMeteo ?? 0), 0);
    if (!(tailPx - tailP >= c.overpriced)) continue;
    const central = g.bins.filter((b) => b.pMeteo != null).sort((x, y) => y.pMeteo - x.pMeteo)[0], depth = bookDepth(books?.[central?.yesToken], wcfg);
    if (!central || !depth) continue;
    const edge = central.pMeteo - depth.bestAsk - cfg.feeRate * depth.bestAsk;
    if (edge < c.minEdge) tally?.("edge_insuffisant"); else if (!inBand(depth.bestAsk, c.band)) tally?.("hors_univers");
    if (edge >= c.minEdge && inBand(depth.bestAsk, c.band)) out.push({ strategy: "zephyr-2", calN: g.calN ?? 0, key: g.key, city: g.city, cityName: g.cityName ?? null, date: g.date, unit: g.unit, cid: central.cid, token: central.yesToken, side: "Yes",
      label: central.label, lo: central.lo, hi: central.hi, p: r4(central.pMeteo), ask: depth.bestAsk, edge: r4(edge), depthUsd: depth.depthUsd, liquid: weatherLiquidityOk(depth, wcfg), q: central.q,
      anomaly: { ...a, tailOverpriced: r4(tailPx - tailP) } });
  }
  return out;
}

/* ---------------- carnets virtuels ---------------- */
export const newZephyrBook = (capital) => ({ capital, cash: capital, equity: capital, peak: capital, maxDD: 0, positions: [], trades: [], curve: [] });
const exposureOf = (b) => b.positions.reduce((a, x) => a + x.cost, 0);
// ouvre les signaux d'une stratégie dans un carnet → [{ signal, size }] (taille refusée : size.ok false, why)
export function brakeState(book, now = Date.now(), cfg = ZEPHYR_CFG) {
  const b = cfg.brake, dd = 1 - book.equity / Math.max(book.peak, book.equity);
  if (book.pausedUntil && now >= Date.parse(book.pausedUntil)) { book.pausedUntil = null; book.braked = true; }
  if (book.braked && dd < b.halveAt) book.braked = false;
  if (!book.pausedUntil && !book.braked && dd >= b.pauseAt) book.pausedUntil = iso(now + b.pauseDays * DAY);
  return { dd: r4(dd), paused: !!book.pausedUntil, mult: book.pausedUntil ? 0 : book.braked ? b.afterPause : dd >= b.halveAt ? 0.5 : 1 };
}
export function openSignals(book, signals, books, { now = Date.now(), kellyKey = "z1", scale = "paper", cfg = ZEPHYR_CFG, wcfg = WEATHER_CFG } = {}) {
  const res = [], brake = brakeState(book, now, cfg);
  if (brake.paused) return signals.map((s) => ({ signal: s, size: { ok: false, why: `disjoncteur : drawdown ${(brake.dd * 100).toFixed(1)} %, pause jusqu'au ${book.pausedUntil.slice(0, 10)}` } }));
  for (const s of signals) {
    if (book.positions.some((x) => x.cid === s.cid) || book.trades.some((x) => x.cid === s.cid && x.strategy === s.strategy && Date.parse(x.openedAt) > now - 3 * DAY)) { res.push({ signal: s, size: { ok: false, why: "déjà joué" } }); continue; }
    const w = cfg.warmup, warm = (s.calN ?? Infinity) < w.minObs ? 0 : (s.calN ?? Infinity) < w.fullObs ? 0.5 : 1;
    if (!warm) { res.push({ signal: s, size: { ok: false, why: `rodage de la calibration (${s.calN} observation(s) < ${w.minObs})` } }); continue; }
    const evExp = book.positions.filter((x) => x.key === s.key).reduce((a, x) => a + x.cost, 0);
    const size = sizeOrder({ p: s.p, book: books[s.token], bankroll: book.equity, exposure: exposureOf(book), eventExposure: evExp, kellyFrac: cfg[kellyKey].kellyFrac, riskMult: brake.mult * warm, scale, cfg, wcfg });
    res.push({ signal: s, size });
    if (!size.ok || size.usd > book.cash) continue;
    book.cash -= size.usd;
    book.positions.push({ id: `${s.strategy}|${s.cid}|${s.side}`, strategy: s.strategy, key: s.key, cid: s.cid, token: s.token, side: s.side, city: s.city, date: s.date, unit: s.unit, label: s.label,
      lo: s.lo, hi: s.hi, shares: size.shares, entry: size.price, cost: size.usd, p: s.p, edge: s.edge, openedAt: iso(now), mark: size.price });
  }
  return res;
}
// payout d'une position : 1 / 0 par part. res : résolution CLOB normalisée ; reading : lecture entière de la station
export function payoutOf(pos, { res = null, reading = null } = {}) {
  if (res?.resolved) return res.winner.token === String(pos.token) ? 1 : 0;
  if (reading == null) return null;
  const hit = inBin(reading, pos);
  return pos.side === "Yes" ? (hit ? 1 : 0) : hit ? 0 : 1;
}
export function settlePosition(book, pos, payout, { now = Date.now(), by = "clob", reading = null } = {}) {
  const value = payout * pos.shares, pnl = value - pos.cost;
  book.cash += value;
  book.positions = book.positions.filter((x) => x !== pos);
  const t = { ...pos, closedAt: iso(now), payout, value: r2(value), pnl: r2(pnl), ret: pnl / book.capital, by, ...(reading != null ? { reading } : {}) };
  book.trades.push(t);
  return t;
}
export function markBook(book, marks = {}, now = Date.now()) {
  for (const p of book.positions) if (Number.isFinite(marks[p.token])) p.mark = marks[p.token];
  book.equity = book.cash + book.positions.reduce((a, p) => a + p.shares * (p.mark ?? p.entry), 0);
  book.peak = Math.max(book.peak, book.equity); book.maxDD = Math.max(book.maxDD, 1 - book.equity / book.peak);
  const last = book.curve.at(-1);
  if (!last || now - Date.parse(last[0]) >= H - 60e3) book.curve.push([iso(now), r2(book.equity)]);
  book.curve = book.curve.slice(-24 * 30);
  return book;
}
export function bookStats(book) {
  const m = tradeMetrics(book.trades);
  return { trades: m.trades, winRate: r3(m.winRate), profitFactor: r3(m.profitFactor), psr: r3(m.psr), maxDrawdown: r3(book.maxDD), equity: r2(book.equity),
    totalReturn: r4(book.equity / book.capital - 1), open: book.positions.length, exposure: r2(exposureOf(book)) };
}

/* ---------------- labo Monte Carlo : erreurs de prévision ECMWF / GFS / ICON ---------------- */
// Vérité : normale saisonnière + anomalie AR(1) (σ clim 3 °C) avec épisodes de blocage (vague de chaleur / de froid de 3
// à 6 jours, ± 2,5 σ, puis retour). Modèles : erreur de la moyenne ECMWF σ 1,2 °C, ICON 1,5, GFS 1,7 (échéance 1 jour),
// membres autour de leur moyenne avec une dispersion de 0,8 × l'erreur (sous-dispersion habituelle). Foule : croyance
// gaussienne un peu trop sûre d'elle (σ 1,15 °C) centrée sur les prévisions déterministes ECMWF + GFS, avec un biais de
// persistance de l'anomalie de la veille qui passe de 8 % à 45 % pendant un épisode extrême, bruit de cote 1,5 point, spread 1 à 4 points, profondeur 150 à 2 500 $. Les stratégies sont celles du live
// (mêmes fonctions de signal, de taille et de règlement). Résultat soumis au verdict D1 officiel.
export const ZEPHYR_LAB = Object.freeze({ days: 150, cities: 6, disp: 0.6, rho: 0.6, capital: BENCH.capital, sdClim: 3, phi: 0.6, episode: { rate: 0.035, len: [3, 6], amp: 2.5 },
  models: { ecmwf: { err: 1.2, members: 20 }, icon: { err: 1.5, members: 10 }, gfs: { err: 1.7, members: 10 } }, crowd: { sd: 1.15, pers: [0.08, 0.37], noise: 0.015 },
  scenarios: ["base", "biais_chaud", "sous_dispersion", "foule_efficiente", "carnets_minces"] });
function labGroups(R, day, state, scenario, lab = ZEPHYR_LAB, cal = {}) {
  const groups = [], books = {}, truths = {}, raw = {};
  for (let c = 0; c < lab.cities; c++) {
    const s = state[c];
    // anomalie : AR(1) + épisodes de blocage
    if (!s.ep && R.u() < lab.episode.rate) s.ep = { left: lab.episode.len[0] + Math.floor(R.u() * (lab.episode.len[1] - lab.episode.len[0] + 1)), amp: (R.u() < 0.5 ? -1 : 1) * lab.episode.amp * lab.sdClim };
    const target = s.ep ? s.ep.amp : 0;
    s.prev = s.a;
    s.a = target + lab.phi * (s.a - target) + Math.sqrt(1 - lab.phi ** 2) * lab.sdClim * 0.6 * R.n();
    if (s.ep && --s.ep.left <= 0) s.ep = null;
    const normal = 8 + 10 * c + 8 * Math.sin((2 * Math.PI * (day - 110)) / 365), T = normal + s.a;
    // ensemble
    const members = [], means = {}, zc = R.n();   // erreurs des modèles corrélées (mêmes observations assimilées)
    for (const [m, x] of Object.entries(lab.models)) {
      const bias = scenario === "biais_chaud" ? 1.5 : 0, disp = scenario === "sous_dispersion" ? 0.3 : lab.disp;
      const mu = T + bias + x.err * (Math.sqrt(lab.rho) * zc + Math.sqrt(1 - lab.rho) * R.n()); means[m] = mu;
      for (let k = 0; k < x.members; k++) members.push({ model: m, tmax: mu + disp * x.err * R.n() });
    }
    const dist0 = ensembleDistribution(members, { leadDays: 1 }), dist = calibrated(dist0, cal[`c${c}`]);
    raw[`c${c}`] = [T, dist0.mu, dist0.sigma];
    // foule
    const eff = scenario === "foule_efficiente";
    // foule : prévisions déterministes publiques (ECMWF + GFS), biais de persistance qui grandit avec l'anomalie de la veille
    const wP = lab.crowd.pers[0] + lab.crowd.pers[1] * Math.min(1, Math.abs(s.prev) / (lab.episode.amp * lab.sdClim));
    const muC = eff ? dist.mu + 0.3 * R.n() : (1 - wP) * (means.gfs + means.ecmwf) / 2 + wP * (normal + s.prev) + 0.4 * R.n();
    const sdC = eff ? dist.sigma : lab.crowd.sd, ctr = Math.round(muC), bins = [];
    for (let k = -4; k <= 4; k++) bins.push(k === -4 ? { lo: -Infinity, hi: ctr - 4 } : k === 4 ? { lo: ctr + 4, hi: Infinity } : { lo: ctr + k, hi: ctr + k });
    const pc = bins.map((b) => (hiOf(b) === Infinity ? 1 : Phi((b.hi + 0.5 - muC) / sdC)) - (loOf(b) === -Infinity ? 0 : Phi((b.lo - 0.5 - muC) / sdC)));
    const noisy = pc.map((p) => Math.max(0.005, p + (eff ? 0.005 : lab.crowd.noise) * R.n())), tot = noisy.reduce((a, b) => a + b, 0);
    const key = `c${c}|${day}`, gb = [];
    bins.forEach((b, i) => {
      const px = noisy[i] / tot, half = 0.005 + R.u() * 0.015, cid = `${key}|${i}`;
      const depthUsd = scenario === "carnets_minces" ? 150 + R.u() * 150 : 150 + R.u() * 2350, bestShare = 0.25 + R.u() * 0.25;
      for (const [side, p] of [["Yes", px], ["No", 1 - px]]) {
        const ask = Math.min(0.99, Math.max(0.01, Math.round((p + half) * 100) / 100)), bid = Math.max(0.01, Math.round((p - half) * 100) / 100);
        const bestUsd = depthUsd * bestShare;
        books[`${cid}|${side}`] = { asks: [[ask, bestUsd / ask], [Math.min(0.99, ask + 0.02), (depthUsd - bestUsd) / Math.min(0.99, ask + 0.02)]], bids: [[bid, 500 / bid]], minSize: 5 };
      }
      gb.push({ cid, label: hiOf(b) === Infinity ? `${b.lo}°C or higher` : loOf(b) === -Infinity ? `${b.hi}°C or below` : `${b.lo}°C`, lo: b.lo, hi: b.hi, unit: "C",
        yesToken: `${cid}|Yes`, noToken: `${cid}|No`, price: px, pMeteo: binProbability(dist, { ...b, unit: "C" }) });
    });
    groups.push({ key, city: `c${c}`, date: String(day), unit: "C", tradable: true, dist, calN: cal[`c${c}`]?.n ?? 0, normal: { mu: normal, sigma: lab.sdClim }, bins: gb });
    truths[key] = Math.round(T);
  }
  return { groups, books, truths, raw };
}
// une graine × un scénario → carnet clos (toutes les positions réglées sur la vérité)
export function simulateZephyr(strategyId, seed, scenario = "base", { lab = ZEPHYR_LAB, cfg = ZEPHYR_CFG, capital = lab.capital, scale = capital <= cfg.scales.micro ? "micro" : "paper" } = {}) {
  const R = rng(seed * 31 + lab.scenarios.indexOf(scenario) * 1009 + 7), book = newZephyrBook(capital), state = Array.from({ length: lab.cities }, () => ({ a: 0, prev: 0, ep: null })), cal = {};
  const strat = ZEPHYR_STRATEGIES.find((s) => s.id === strategyId), sig = strat.key === "z1" ? zephyr1Signals : zephyr2Signals;
  for (let day = 0; day < lab.days; day++) {
    const t = Date.UTC(2026, 0, 1) + day * DAY, { groups, books, truths, raw } = labGroups(R, day, state, scenario, lab, cal);
    openSignals(book, sig(groups, books, cfg), books, { now: t, kellyKey: strat.key, scale, cfg });
    for (const p of [...book.positions]) settlePosition(book, p, payoutOf(p, { reading: truths[p.key] }), { now: t + 20 * H, by: "labo", reading: truths[p.key] });
    markBook(book, {}, t + 21 * H);
    for (const [city, [T, mu, sd]] of Object.entries(raw)) calibrate(cal, city, T - mu, sd);   // calibration de la station, comme en live
  }
  return book;
}
const survived = (b) => b.maxDD <= BENCH.survivalDD && b.equity >= BENCH.survivalEquity * b.capital;
// Labo D1 : 5 graines × 5 scénarios de stress → métriques au format du verdict D1 officiel
export function runZephyrBench(strategyId, { seeds = 5, seedBase = 1, lab = ZEPHYR_LAB, cfg = ZEPHYR_CFG } = {}) {
  const trades = [], dds = [], runs = [];
  for (let k = 0; k < seeds; k++) for (const sc of lab.scenarios) {
    const b = simulateZephyr(strategyId, seedBase + k * 7919, sc, { lab, cfg });
    trades.push(...b.trades); dds.push(b.maxDD); runs.push({ seed: seedBase + k * 7919, scenario: sc, trades: b.trades.length, maxDrawdown: r3(b.maxDD), totalReturn: r4(b.equity / b.capital - 1), survived: survived(b) });
  }
  const m = tradeMetrics(trades), sorted = dds.slice().sort((a, b) => a - b);
  return { trades: m.trades, profitFactor: m.profitFactor, winRate: m.winRate, psr: m.psr, sharpe: null, maxDrawdown: sorted[Math.floor(sorted.length / 2)],
    stressSurvivalRate: runs.filter((r) => r.survived).length / runs.length, runs,
    byScenario: Object.fromEntries(lab.scenarios.map((sc) => { const rs = runs.filter((r) => r.scenario === sc); return [sc, { trades: rs.reduce((a, r) => a + r.trades, 0), meanReturn: r4(rs.reduce((a, r) => a + r.totalReturn, 0) / rs.length) }]; })) };
}
// Protocole 35 graines météo : mêmes jeux et seuils que synthetic_market.PROTOCOL_35 (Labo 5, hors échantillon 10,
// réserve 10, neuves 10 ; 5 scénarios par graine) ; PF poolé des 30 graines hors Labo > 1,2, DD max < 10 %, survie 100 %.
export function runZephyrProtocol35(strategyId, { cfg = PROTOCOL_35, lab = ZEPHYR_LAB, zcfg = ZEPHYR_CFG } = {}) {
  const out = {}, pool = [];
  for (const [name, [base, n]] of Object.entries(cfg.sets)) {
    const trades = [], dds = []; let surv = 0, runs = 0;
    for (let k = 0; k < n; k++) for (const sc of lab.scenarios) {
      const b = simulateZephyr(strategyId, base + k * 7919, sc, { lab, cfg: zcfg });
      trades.push(...b.trades); dds.push(b.maxDD); runs++; if (survived(b)) surv++;
    }
    const m = tradeMetrics(trades);
    out[name] = { trades: trades.length, profitFactor: r3(m.profitFactor), maxDrawdown: r3(Math.max(...dds)), survival: r3(surv / runs) };
    if (name !== "lab") pool.push(...trades);
  }
  const oos = tradeMetrics(pool), ddMax = Math.max(...Object.values(out).map((x) => x.maxDrawdown)), survival = Math.min(...Object.values(out).map((x) => x.survival)), why = [];
  if (!(oos.profitFactor > cfg.minPF)) why.push(`PF hors Labo ${oos.profitFactor?.toFixed?.(3)} ≤ ${cfg.minPF}`);
  if (!(ddMax < cfg.maxDD)) why.push(`DD max ${(ddMax * 100).toFixed(1)} % ≥ ${cfg.maxDD * 100} %`);
  if (!(survival >= cfg.minSurvival)) why.push(`survie ${(survival * 100).toFixed(0)} % < 100 %`);
  return { pass: !why.length, why, oosPooled: { trades: pool.length, profitFactor: r3(oos.profitFactor), winRate: r3(oos.winRate), psr: r3(oos.psr) }, maxDrawdown: ddMax, survival, sets: out };
}

/* ---------------- ligue Zephyr ---------------- */
export const emptyZephyr = () => ({ version: 1, updatedAt: null, entries: [], log: [], cache: { clim: {} }, seen: {} });
const note = (st, t, msg) => { st.log.unshift({ at: iso(t), msg }); st.log = st.log.slice(0, 60); };
// admission D1 (une fois par stratégie) : labo + protocole 35 → D1Q puis D2 directement (places propres à Zephyr)
export function admitZephyr(state, { now = Date.now(), bench = runZephyrBench, protocol = runZephyrProtocol35, cfg = ZEPHYR_CFG } = {}) {
  const st = state ?? emptyZephyr();
  for (const s of ZEPHYR_STRATEGIES) {
    if (st.entries.some((e) => e.id === s.id)) continue;
    const raw = bench(s.id), m = { trades: raw.trades, profitFactor: r3(raw.profitFactor), winRate: r3(raw.winRate), maxDrawdown: r3(raw.maxDrawdown), sharpe: null, psr: r3(raw.psr), stressSurvivalRate: r3(raw.stressSurvivalRate) };
    let v = d1Verdict(m);
    let p35 = null;
    if (v.pass) { p35 = protocol(s.id); if (!p35.pass) v = { pass: false, why: p35.why.map((w) => `protocole 35 graines : ${w}`) }; }
    const e = { id: s.id, name: s.name, family: s.family, gen: "Gen-1", src: "zephyr", thesis: s.thesis, createdAt: iso(now),
      d1: { ...m, at: iso(now), byScenario: raw.byScenario, ...(p35 ? { protocol35: { pass: p35.pass, oosPF: p35.oosPooled.profitFactor, oosTrades: p35.oosPooled.trades, maxDrawdown: r3(p35.maxDrawdown), survival: p35.survival, sets: p35.sets } } : {}) },
      division: v.pass ? "D2" : "OUT", outReason: v.pass ? null : `D1 : ${v.why.join(", ")}`, ...(v.pass ? { d2: { since: iso(now), metrics: null } } : { outAt: iso(now) }),
      books: { paper: newZephyrBook(cfg.scales.paper), micro: newZephyrBook(cfg.scales.micro) } };
    st.entries.push(e);
    note(st, now, v.pass ? `${s.name} qualifiée en D1 (PF ${m.profitFactor}, ${m.trades} trades, protocole 35 : PF hors Labo ${p35.oosPooled.profitFactor}) → D2 Zephyr` : `${s.name} éliminée en D1 : ${v.why.join(", ")}`);
  }
  return st;
}
// promotion par le verdict après coûts (lib/paper/verdict.mjs), relégation aux seuils officiels (LEAGUE.d2, profil Polymarket pour le drawdown)
export function stepZephyrLeague(st, { now = Date.now(), cfg = LEAGUE } = {}) {
  for (const e of st.entries.filter((x) => x.division === "D2" || x.division === "D3")) {
    const m = bookStats(e.books.paper);
    e.d2.metrics = m;
    // verdict après coûts : trades réglés au prix payé dans le carnet (coût d'exécution déjà dans le prix), règle unique de lib/paper/verdict.mjs
    const v = e.verdict = pocketVerdict(e.books.paper.trades, { capital: e.books.paper.capital, covered: () => ({ fees: null, exec: null }) });
    const days = (now - Date.parse(e.d2.since)) / DAY, rl = cfg.d2.relegate;
    if (e.division === "D3" && ((m.maxDrawdown ?? 0) > cfg.d3.maxDD || v.demote)) { e.division = "D2"; e.demotedAt = iso(now); note(st, now, `${e.name} rétrogradée de D3 en D2 (${v.demote ? `perte nette certifiée : ${v.meanNetBp} pb par trade sur ${v.n} trades` : `drawdown ${(m.maxDrawdown * 100).toFixed(1)} %`})`); continue; }
    if ((m.maxDrawdown ?? 0) > PM_PROFILE.relegateMaxDD) { Object.assign(e, { division: "OUT", outAt: iso(now), outReason: `D2 : drawdown ${(m.maxDrawdown * 100).toFixed(1)} % > ${PM_PROFILE.relegateMaxDD * 100} %` }); note(st, now, `${e.name} éliminée (${e.outReason})`); continue; }
    if ((m.trades >= rl.graceTrades || days >= rl.graceDays) && m.trades > 0 && (m.profitFactor ?? 0) < rl.minPF) { Object.assign(e, { division: "OUT", outAt: iso(now), outReason: `D2 : PF ${m.profitFactor} < ${rl.minPF} après ${m.trades} trades` }); note(st, now, `${e.name} éliminée (${e.outReason})`); continue; }
    if (e.division === "D2" && v.promotable && !(e.demotedAt && now - Date.parse(e.demotedAt) < cfg.d3.cooldownH * H)) {
      e.division = "D3"; e.d3 = { since: iso(now) }; note(st, now, `${e.name} promue champion météo D3 (gain net certifié : ${v.meanNetBp} pb par trade, IC [${v.csLowBp} ; ${v.csHighBp}] sur ${v.n} trades)`);
    }
  }
  st.updatedAt = iso(now);
  return st;
}

/* ---------------- cycle horaire ---------------- */
const tokenSet = (groups) => groups.flatMap((g) => g.bins.flatMap((b) => [b.yesToken, b.noToken])).filter(Boolean);
// pré-filtre des carnets à charger : tranches dont la cote Gamma laisse un edge plausible (≥ 6 points), 16 au plus
export function booksToFetch(groups, { max = 16, margin = 0.06 } = {}) {
  const want = [];
  for (const g of groups) if (g.tradable && g.dist) for (const b of g.bins) {
    if (b.pMeteo == null) continue;
    const askY = b.bestAsk ?? b.price, askN = b.bestBid != null ? 1 - b.bestBid : b.price != null ? 1 - b.price : null;
    if (b.yesToken && askY != null && b.pMeteo - askY >= margin) want.push([b.pMeteo - askY, b.yesToken]);
    if (b.noToken && askN != null && 1 - b.pMeteo - askN >= margin) want.push([1 - b.pMeteo - askN, b.noToken]);
  }
  return [...new Set(want.sort((a, b) => b[0] - a[0]).map(([, t]) => t))].slice(0, max);
}
// Calibration live d'une station : la moyenne brute de l'ensemble à J−1 (lead 0,3 à 1,6 jour) est gardée par date ; une
// fois la journée passée, la T max relevée par Open-Meteo (moyenne des modèles en past_days) sert d'observation.
export function updateCalibration(st, gf, raw, now = Date.now()) {
  st.cache.fc ??= {}; st.cache.cal ??= {};
  for (const g of gf) if (g.dist && g.leadDays >= 0.3 && g.leadDays <= 1.6) {
    const k = `${g.city}|${g.date}`;
    st.cache.fc[k] ??= { mu: g.dist.rawMu, sigma: g.dist.rawSigma, at: iso(now) };
  }
  for (const [k, f] of Object.entries(st.cache.fc)) {
    const [city, date] = k.split("|"), r = raw?.[city];
    const today = localDate(r?.det?.utc_offset_seconds ?? 0, now), d = r?.det?.daily, i = d?.time?.indexOf(date) ?? -1;
    if (date < today && i >= 0) {
      const vals = Object.entries(d).filter(([key, v]) => key !== "time" && typeof v?.[i] === "number").map(([, v]) => v[i]);
      if (vals.length) calibrate(st.cache.cal, city, vals.reduce((a, b) => a + b, 0) / vals.length - f.mu, f.sigma);
      delete st.cache.fc[k];
    } else if (now - Date.parse(f.at) > 6 * DAY) delete st.cache.fc[k];
  }
  return st;
}
// tout le cycle Zephyr, jamais d'exception. groups : weather_oracle.detectWeatherMarkets ; forecasts : collectForecasts ;
// deps : { fetchBook, fetchResolution }
export async function runZephyrCycle(prev, { groups = [], forecasts = null, deps = {}, now = Date.now(), noNet = false, cfg = ZEPHYR_CFG } = {}) {
  const problems = [];
  let st = admitZephyr(prev ? structuredClone(prev) : emptyZephyr(), { now, cfg });
  st.cache.cal ??= {};
  const gf = forecasts ? groups.map((g) => forecastGroup(g, forecasts.raw[g.city], forecasts.clim?.[g.city], { now, cal: st.cache.cal[g.city] })) : [];
  if (forecasts) { st.cache.clim = forecasts.clim; updateCalibration(st, gf, forecasts.raw, now); }
  // carnets CLOB : pré-filtre, puis positions ouvertes (marque)
  const books = {};
  const open = st.entries.flatMap((e) => [...e.books.paper.positions, ...e.books.micro.positions]);
  const want = [...new Set([...booksToFetch(gf), ...open.map((p) => p.token)])].slice(0, 24);
  if (!noNet && deps.fetchBook) for (const t of want) { try { books[t] = await deps.fetchBook(t); } catch (e) { problems.push(`zephyr · carnet ${String(t).slice(0, 10)}… : ${String(e.message || e).slice(0, 60)}`); } }
  const rej = { "zephyr-1": emptyRejects(), "zephyr-2": emptyRejects() }, count = (id) => (k) => { rej[id][k]++; };
  const sig = { "zephyr-1": zephyr1Signals(gf, books, cfg, WEATHER_CFG, count("zephyr-1")), "zephyr-2": zephyr2Signals(gf, books, cfg, WEATHER_CFG, count("zephyr-2")) };
  const opened = [];
  for (const e of st.entries) {
    if (e.division !== "D2" && e.division !== "D3") continue;
    const key = ZEPHYR_STRATEGIES.find((s) => s.id === e.id).key;
    for (const scale of ["paper", "micro"]) {
      const r = openSignals(e.books[scale], sig[e.id], books, { now, kellyKey: key, scale, cfg });
      for (const x of r) if (x.size.ok && scale === "paper") opened.push(`${e.id} ${x.signal.city} ${x.signal.date} ${x.signal.side} « ${x.signal.label} » p ${x.signal.p} ask ${x.signal.ask} → ${x.size.usd} $`);
      e.lastSizes ??= {}; e.lastSizes[scale] = r.map((x) => ({ cid: x.signal.cid, side: x.signal.side, ok: x.size.ok, usd: x.size.usd ?? null, capBy: x.size.capBy ?? null, why: x.size.why ?? null }));
      if (scale === "paper") for (const x of r) if (!x.size.ok) rej[e.id][rejectReason(x.size)]++;
    }
    // télémétrie cumulée (stratégies en D2 / D3 seulement : ce sont leurs filtres d'entrée qui jouent sur le carnet live)
    const T = (e.telemetry ??= { since: iso(now), cycles: 0, rejects: emptyRejects() });
    T.cycles++; T.at = iso(now); T.last = { ...rej[e.id] };
    for (const k of ZEPHYR_REJECTS) T.rejects[k] = (T.rejects[k] ?? 0) + rej[e.id][k];
  }
  // règlement : résolution CLOB après la journée locale, sinon lecture Open-Meteo après 72 h
  const marks = {}, res = {};
  for (const [t, b] of Object.entries(books)) { const d = bookDepth(b); if (d?.bestBid != null) marks[t] = d.bestBid; }
  for (const e of st.entries) for (const scale of ["paper", "micro"]) {
    const bk = e.books[scale];
    for (const p of [...bk.positions]) {
      const [y, mo, d] = p.date.split("-").map(Number), endT = Date.UTC(y, mo - 1, d + 1, 12);   // midi UTC le lendemain : fin de journée dans tous les fuseaux suivis
      if (now < endT + cfg.settle.clobAfterH * H) continue;
      if (!(p.cid in res) && !noNet && deps.fetchResolution) { try { res[p.cid] = await deps.fetchResolution(p.cid); } catch { res[p.cid] = null; } }
      let pay = payoutOf(p, { res: res[p.cid] }), by = "clob", reading = null;
      if (pay == null && now >= endT + cfg.settle.meteoAfterH * H) {
        const obs = forecasts?.raw?.[p.city]?.det?.daily, i = obs?.time?.indexOf(p.date) ?? -1;
        const vals = i >= 0 ? Object.entries(obs).filter(([k, v]) => k !== "time" && typeof v?.[i] === "number").map(([, v]) => v[i]) : [];
        if (vals.length) { reading = Math.round(toUnit(vals.reduce((a, b) => a + b, 0) / vals.length, p.unit)); pay = payoutOf(p, { reading }); by = "open-meteo"; }
      }
      if (pay != null) settlePosition(bk, p, pay, { now, by, reading });
    }
    markBook(bk, marks, now);
  }
  st = stepZephyrLeague(st, { now });
  const pub = zephyrPublication(st, gf, sig, books, { now, cfg });
  return { state: st, pub, opened, problems };
}

// contenu publié (zephyr.json, onglet Zephyr) : marchés détectés, prévisions, edges, tailles aux deux échelles
export function zephyrPublication(st, gf, sig, books, { now = Date.now(), cfg = ZEPHYR_CFG } = {}) {
  const all = [...(sig["zephyr-1"] || []), ...(sig["zephyr-2"] || [])];
  const sizeAt = (s, scale) => { const z = sizeOrder({ p: s.p, book: books[s.token], bankroll: cfg.scales[scale], scale, kellyFrac: cfg[s.strategy === "zephyr-1" ? "z1" : "z2"].kellyFrac, cfg }); return z.ok ? { usd: z.usd, shares: z.shares, capBy: z.capBy } : { usd: null, why: z.why }; };
  return {
    at: iso(now), scales: cfg.scales,
    markets: gf.map((g) => ({ key: g.key, city: g.city, cityName: g.cityName ?? g.city, name: g.station ?? null, icao: g.icao ?? null, date: g.date, unit: g.unit, tradable: g.tradable, leadDays: g.leadDays,
      consensus: g.consensus, det: g.det, dist: g.dist, normal: g.normal, anomaly: anomalyState(g, books), slug: g.slug ?? null,
      bins: g.bins.map((b) => { const yd = bookDepth(books[b.yesToken]); return { label: b.label, cid: b.cid, price: b.price, ask: r4(yd?.bestAsk ?? b.bestAsk ?? null), depthUsd: yd?.depthUsd ?? null, pMeteo: b.pMeteo,
        edge: b.pMeteo != null && (yd?.bestAsk ?? b.bestAsk) != null ? r4(b.pMeteo - (yd?.bestAsk ?? b.bestAsk)) : null }; }) })),
    signals: all.map((s) => ({ strategy: s.strategy, city: s.city, cityName: s.cityName ?? null, date: s.date, cid: s.cid, calN: s.calN ?? 0, label: s.label, side: s.side, p: s.p, ask: r4(s.ask), edge: s.edge, depthUsd: s.depthUsd, liquid: s.liquid,
      paper: sizeAt(s, "paper"), micro: sizeAt(s, "micro"), ...(s.anomaly ? { anomaly: s.anomaly } : {}) })),
    league: st.entries.map((e) => ({ id: e.id, name: e.name, division: e.division, outReason: e.outReason ?? null, d1: e.d1 ? { trades: e.d1.trades, profitFactor: e.d1.profitFactor, maxDrawdown: e.d1.maxDrawdown, stressSurvivalRate: e.d1.stressSurvivalRate, protocol35: e.d1.protocol35 ? { pass: e.d1.protocol35.pass, oosPF: e.d1.protocol35.oosPF, oosTrades: e.d1.protocol35.oosTrades, maxDrawdown: e.d1.protocol35.maxDrawdown, survival: e.d1.protocol35.survival } : null, byScenario: e.d1.byScenario } : null,
      paper: bookStats(e.books.paper), micro: bookStats(e.books.micro),
      telemetry: e.telemetry ? { since: e.telemetry.since, at: e.telemetry.at ?? null, cycles: e.telemetry.cycles, rejects: { ...emptyRejects(), ...e.telemetry.rejects }, last: e.telemetry.last ?? null,
        sample: { trades: e.books.paper.trades.length, target: TELEMETRY_TARGET } } : null,
      positions: e.books.micro.positions.map((p) => ({ city: p.city, date: p.date, label: p.label, side: p.side, cost: p.cost, entry: p.entry, p: p.p })),
      recent: e.books.paper.trades.slice(-8).reverse().map((t) => ({ city: t.city, date: t.date, label: t.label, side: t.side, pnl: t.pnl, by: t.by })) })),
    calibration: st.cache.cal ?? {},
    log: st.log.slice(0, 12),
  };
}
