// Project Chimera · Moteur d'arbitrage informationnel cross-venue (Polymarket ↔ Hyperliquid).
// Pas de dépendance : maths en JS pur.
//
// 1. Parseur : questions Polymarket à seuil de prix ou de valorisation d'un actif coté sur Hyperliquid
//    (« Will Bitcoin dip to $55,000 by December 31, 2026? », « Will ETH reach $4,000 … », « above $58,000 on December 2 »,
//    « Nvidia's market capitalization be less than $4.00T at the end of 2026 »). Trois formes :
//      touch_down / touch_up : le prix TOUCHE le seuil avant l'échéance (barrière) ;
//      above / below          : le prix est au-dessus / en dessous du seuil À l'échéance (terminal).
// 2. Probabilité neutre au risque P_HL : mouvement brownien géométrique du perp, volatilité réalisée annualisée σ sur
//    l'historique horaire Hyperliquid, dérive μ = −funding annualisé (le long paie le funding : la base perp-spot porte
//    cette dérive ; écart borné à ±50 %/an). ν = μ − σ²/2, b = |ln(K/S₀)|.
//      terminal : P(S_T > K) = Φ((ln(S₀/K) + νT) / σ√T)
//      barrière (premier passage d'un brownien à dérive) : P(max ≥ K) = Φ((−b + νT)/σ√T) + e^{2νb/σ²} Φ((−b − νT)/σ√T),
//      même formule en miroir (ν → −ν) pour un seuil sous le prix.
// 3. Spread informationnel ΔP = P_PM − P_HL et Z-score : ΔP / s(P), où s(P) combine l'incertitude de σ (erreur type
//    d'un écart-type estimé sur n rendements, σ/√(2n), propagée à P) et un bruit de cote Polymarket de 2 points.
//    ΔP > 0 : Polymarket paie trop cher le Oui → LONG Non ; ΔP < 0 → LONG Oui. Espérance par dollar engagé :
//    |ΔP| / prix de l'issue achetée. Confiance = (2Φ(|Z|) − 1) × qualité du modèle (barrière 0,8, terminal 0,9,
//    capitalisation boursière convertie en prix par action 0,6).
// 4. Lead-lag : la cote bouge de plus de 6 points en 2 h sans que P_HL (recalculé au prix d'il y a 2 h) ne bouge autant
//    → la cote mène : signal sur le perp (LONG si l'issue haussière prend des points, SHORT sinon). À l'inverse, un perp
//    qui fait plus de 2,5 écarts-types en 2 h alors que la cote, dans [0,15 ; 0,85], n'a pas bougé (< 2 points) alors
//    que P_HL a bougé d'au moins 6 points → la cote est en retard : LONG Oui / Non sur Polymarket.
// 5. Aire signée de Lévy (lib/math/path_signature.mjs, signature de chemin d'ordre 2) : sur 48 h, chemin (cote du Oui orientée
//    dans le sens du sous-jacent, log-prix du perp) ; score > 0 → la cote mène, < 0 → le perp mène. Il confirme (confiance
//    × 1 + ½·score) ou contredit (× 0,6) le lead-lag ponctuel du point 4. Matrice antisymétrique des majeurs (BTC → ETH…) et
//    flux L2 → prix (levyBookFlows) publiés dans la section « levy ».
// Sortie : cross_venue_signals.json (top 5 des inefficiences, lead-lag, tous les marchés lus).
import { leadLagScore, leadLagMatrix } from "../math/path_signature.mjs";
import { microPrice } from "../math/microstructure.mjs";
import { quoteState, signalPoints } from "./quotes.mjs";
import { nyToUtc, isBusinessDay } from "../bitemporal.mjs";

const H = 3600e3, YEAR = 365.25 * 24 * H;
export const LEVY_CFG = Object.freeze({ pmHours: 48, window: 4, minPoints: 16, lead: 0.15, confirm: 0.5, contradict: 0.6,
  assets: ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "NVDA", "SOXL", "BRENTOIL"], assetBars: 168, assetWindow: 4, bookWindow: 4, bookMinPoints: 12 });
export const CV_CFG = Object.freeze({ minBars: 48, volBars: 336, sigmaFloor: 0.1, pmNoise: 0.02, driftCap: 0.5, minDp: 0.05, minZ: 1.5, top: 5,
  leadMove: 0.06, hlShockSd: 2.5, pmStill: 0.02, band: [0.15, 0.85], maxStaleH: 3, minDays: 0.5 });
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

/* ---------------- loi normale ---------------- */
// erf : Abramowitz & Stegun 7.1.26 (erreur < 1,5e-7)
export function erf(x) {
  const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
export const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));

/* ---------------- parseur de questions ---------------- */
// actif → clé de série des ligues (league_market.json) et symbole Hyperliquid
export const ASSET_ALIASES = Object.freeze([
  [/\b(bitcoin|btc)\b/i, "BTC"], [/\b(ethereum|eth|ether)\b/i, "ETH"], [/\b(solana|sol)\b/i, "SOL"], [/\b(xrp|ripple)\b/i, "XRP"],
  [/\b(dogecoin|doge)\b/i, "DOGE"], [/\b(hyperliquid|hype)\b/i, "HYPE"], [/\b(bnb|binance coin)\b/i, "BNB"], [/\b(cardano|ada)\b/i, "ADA"],
  [/\b(chainlink|link)\b/i, "LINK"], [/\b(sui)\b/i, "SUI"], [/\b(zcash|zec)\b/i, "ZEC"], [/\b(nvidia|nvda)\b/i, "NVDA"],
  [/\b(brent)\b/i, "BRENTOIL"],
]);
// actions par capitalisation : nombre d'actions (approximation publique, à revoir si la société rachète ou émet)
export const SHARES_OUT = Object.freeze({ NVDA: 24.3e9 });
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const num = (s, unit) => { const x = Number(String(s).replace(/,/g, "")); const m = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, b: 1e9, B: 1e9, t: 1e12, T: 1e12 }[unit] ?? 1; return Number.isFinite(x) ? x * m : null; };

// Année absente du titre : la plus proche de maintenant. Un contrat terminé reste donc dans le passé (et n'est plus évalué) au
// lieu d'être reporté d'un an ; dans le doute, on écarte un contrat plutôt que d'inventer une échéance lointaine.
const nearestYear = (at, now) => { const y = new Date(now).getUTCFullYear(); return [y - 1, y, y + 1].map(at).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]; };
// Dernière séance de la semaine à New York : vendredi, ou la veille s'il est férié en bourse. La liste fédérale compte en plus
// le jour des anciens combattants (novembre) et le 31 décembre, où la bourse ouvre ; le Vendredi saint n'est pas couvert.
const lastSession = (fri) => { const d = new Date(fri), open = isBusinessDay(fri) || d.getUTCMonth() === 10 || (d.getUTCMonth() === 11 && d.getUTCDate() === 31); return open ? fri : fri - 24 * H; };
// échéance lue dans la question quand le marché n'en donne pas : « by December 31, 2026 », « on December 2 », « in November »,
// « November 30-December 6 », « end of 2026 » (fin de journée, 23:59 UTC)
export function dateFromTitle(q, now = Date.now()) {
  const s = String(q).toLowerCase();
  // « week of November 9 » : lundi de départ. Action : clôture de la dernière séance à New York ; autre actif : dimanche.
  const wk = s.match(new RegExp(`week of (${MONTHS.join("|")})\\s+(\\d{1,2})(?:,?\\s*(20\\d{2}))?`));
  if (wk) {
    const m = MONTHS.indexOf(wk[1]), stock = /\b(nvidia|nvda)\b/.test(s);
    const at = (y) => (stock ? nyToUtc(lastSession(Date.UTC(y, m, +wk[2] + 4)), 16, 0) : Date.UTC(y, m, +wk[2] + 6, 23, 59));
    return wk[3] ? at(+wk[3]) : nearestYear(at, now);
  }
  const eoy = s.match(/end of (\d{4})/); if (eoy) return Date.UTC(+eoy[1], 11, 31, 23, 59);
  const all = [...s.matchAll(new RegExp(`(${MONTHS.join("|")})\\s+(\\d{1,2})(?!\\d)(?:\\s*[-–—]\\s*(\\d{1,2})(?!\\d))?(?:,?\\s*(20\\d{2}))?`, "g"))];   // « December 21-27 » : dernier jour
  const last = all.at(-1);
  if (last) { const at = (y) => Date.UTC(y, MONTHS.indexOf(last[1]), +(last[3] ?? last[2]), 23, 59); return last[4] ? at(+last[4]) : nearestYear(at, now); }
  const inMonth = s.match(new RegExp(`in (${MONTHS.join("|")})(?:\\s+(\\d{4}))?`));
  if (inMonth) { const at = (y) => Date.UTC(y, MONTHS.indexOf(inMonth[1]) + 1, 0, 23, 59); return inMonth[2] ? at(+inMonth[2]) : nearestYear(at, now); }
  return null;
}

// montants qui ne sont pas des cours : résultats et prévisions d'une société
const FUNDAMENTAL = /\b(revenues?|guide|guidance|earnings|eps|net income|profit|margin|capex|sales|dividend)\b/i;
// → { asset, kind: touch_up | touch_down | above | below, K (prix par unité), raw, unit: price | mcap } ou null
export function parseThreshold(question) {
  const q = String(question || "");
  const asset = ASSET_ALIASES.find(([re]) => re.test(q))?.[1];
  if (!asset) return null;
  if (FUNDAMENTAL.test(q)) return null;   // chiffre d'affaires, bénéfice… : le montant n'est pas un cours
  const money = /\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*([kKmMbBtT])?\b/;
  const m = q.match(money);
  if (!m) return null;
  let K = num(m[1], m[2]);
  if (!(K > 0)) return null;
  const mcap = /market\s*cap/i.test(q);
  if (mcap) { if (!SHARES_OUT[asset]) return null; K = K / SHARES_OUT[asset]; }
  let kind = null;
  if (/\bhit\s*\(low\)/i.test(q)) kind = "touch_down";   // « hit (LOW) $88 » : plus bas de la période
  else if (/\b(dip|drop|fall|crash|sink)s?\s+(to|below|under)\b/i.test(q)) kind = "touch_down";
  else if (/\b(reach|hit|touch|rise to|climb to|surpass|exceed)(es)?\b/i.test(q) && !/all.?time high/i.test(q)) kind = "touch_up";
  else if (/\b(above|over|higher than|greater than|at least)\b/i.test(q)) kind = "above";
  else if (/\b(below|under|less than|lower than)\b/i.test(q)) kind = "below";
  if (!kind) return null;
  if (/\bbetween\b/i.test(q)) return null;   // fourchettes : non gérées (deux seuils)
  return { asset, kind, K, raw: m[0].trim(), unit: mcap ? "mcap" : "price" };
}

/* ---------------- probabilité neutre au risque côté Hyperliquid ---------------- */
// S : prix, K : seuil, T : années, sigma : vol annualisée, mu : dérive annualisée
export function probHL({ kind, S, K, T, sigma, mu = 0 }) {
  if (!(S > 0 && K > 0 && sigma > 0)) return null;
  if (!(T > 0)) return kind === "above" ? +(S > K) : kind === "below" ? +(S < K) : kind === "touch_up" ? +(S >= K) : +(S <= K);
  const nu = mu - sigma * sigma / 2, sT = sigma * Math.sqrt(T);
  if (kind === "above") return Phi((Math.log(S / K) + nu * T) / sT);
  if (kind === "below") return 1 - Phi((Math.log(S / K) + nu * T) / sT);
  // barrière : premier passage du brownien ln(S_t/S₀) à dérive ν
  const up = kind === "touch_up";
  if (up ? S >= K : S <= K) return 1;
  const b = Math.abs(Math.log(K / S)), v = up ? nu : -nu;
  const p = Phi((-b + v * T) / sT) + Math.exp(Math.min(50, (2 * v * b) / (sigma * sigma))) * Phi((-b - v * T) / sT);
  return Math.min(1, Math.max(0, p));
}

// Volatilité réalisée annualisée, multi-échelle. Sur nos séries, la vol horaire dépasse nettement la vol quotidienne
// (BTC : 61 % contre 48 % au 02/12/2026) : le retour à la moyenne intrajournalier gonfle l'estimateur horaire, alors que
// les contrats Polymarket courent sur des jours ou des semaines. σ² = moyenne de σ²(4 h) et σ²(24 h) ; l'écart entre
// estimateurs (1 h, 4 h, 24 h) est gardé comme risque de modèle (spread) et entre dans l'incertitude du Z-score.
function volAt(s, step, from, to) {
  const r = [];
  for (let i = to; i - step >= from; i -= step) { const j = i - step, dt = (s.t[i] - s.t[j]) / H; if (s.c[i] > 0 && s.c[j] > 0 && dt > step * 0.7 && dt < step * 1.5) r.push(Math.log(s.c[i] / s.c[j]) / Math.sqrt(dt)); }
  if (r.length < 6) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return { sigma: Math.sqrt((r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * 24 * 365.25), n: r.length };
}
export function realizedVol(s, { bars = CV_CFG.volBars, upto = null } = {}) {
  if (!s?.c?.length) return null;
  const end = upto ?? s.c.length - 1, start = Math.max(0, end - Math.max(bars, 24 * 14));
  const v1 = volAt(s, 1, start, end), v4 = volAt(s, 4, start, end), v24 = volAt(s, 24, start, end);
  const use = [v4, v24].filter(Boolean);
  if (!v1 || v1.n < 24 || !use.length) return v1 && v1.n >= 24 ? { sigma: v1.sigma, n: v1.n, h1: v1.sigma, spread: 0 } : null;
  const sigma = Math.sqrt(use.reduce((a, v) => a + v.sigma ** 2, 0) / use.length);
  const all = [v1, v4, v24].filter(Boolean).map((v) => v.sigma);
  return { sigma, n: Math.min(...use.map((v) => v.n)), h1: v1.sigma, h4: v4?.sigma ?? null, h24: v24?.sigma ?? null, spread: Math.max(...all) - Math.min(...all) };
}
// indice du dernier point ≤ t
const idxAt = (s, t) => { let i = s.t.length - 1; while (i > 0 && s.t[i] > t) i--; return s.t[i] <= t ? i : -1; };
// cote Polymarket au temps t (dernier point ≤ t, au plus 3 h d'écart)
const pmAt = (pts, t) => { let best = null; for (const [x, p] of pts || []) if (x <= t && t - x <= 3 * H) best = p; return best; };
const median = (a) => { const b = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

// la cote du Oui monte quand le prix monte (seuil haut) ou baisse (seuil bas)
const yesIsBullish = (kind) => kind === "touch_up" || kind === "above";

/* ---------------- aire de Lévy : qui mène qui ---------------- */
// Cote Polymarket (orientée haussière) contre log-prix du perp, grille horaire des pmHours dernières heures.
// → { score, leader: "PM" | "HL" | null, n } ou null (moins de minPoints incréments communs)
export function levyPmHl(pts, s, { bullish = true, now = Date.now(), cfg = LEVY_CFG } = {}) {
  if (!pts?.length || !s?.c?.length) return null;
  const dPm = [], dHl = [];
  let prev = null;
  for (let t = now - cfg.pmHours * H; t <= now; t += H) {
    const p = pmAt(pts, t), i = idxAt(s, t);
    const cur = p != null && i >= 0 && s.c[i] > 0 && t - s.t[i] <= 2 * H ? { p, x: Math.log(s.c[i]) } : null;
    if (cur && prev) { dPm.push((bullish ? 1 : -1) * (cur.p - prev.p)); dHl.push(cur.x - prev.x); }
    prev = cur;
  }
  if (dPm.length < cfg.minPoints) return null;
  const r = leadLagScore(dPm, dHl, { window: cfg.window });
  if (r.score == null) return null;
  return { score: r4(r.score), leader: r.score >= cfg.lead ? "PM" : r.score <= -cfg.lead ? "HL" : null, n: dPm.length };
}

// Matrice antisymétrique des rendements horaires des majeurs (assetBars dernières barres communes, horodatage commun).
export function levyAssetMatrix(series = {}, { cfg = LEVY_CFG } = {}) {
  const keys = cfg.assets.filter((k) => series[k]?.c?.length > cfg.assetWindow * 4);
  if (keys.length < 2) return null;
  const common = keys.map((k) => new Set(series[k].t)).reduce((a, b) => new Set([...a].filter((t) => b.has(t))));
  const ts = [...common].sort((a, b) => a - b).slice(-(cfg.assetBars + 1));
  if (ts.length < cfg.assetWindow * 4) return null;
  const incr = {};
  for (const k of keys) {
    const s = series[k], at = new Map(s.t.map((t, i) => [t, s.c[i]]));
    incr[k] = ts.slice(1).map((t, j) => { const a = at.get(ts[j]), b = at.get(t); return a > 0 && b > 0 ? Math.log(b / a) : 0; });
  }
  const L = leadLagMatrix(incr, { window: cfg.assetWindow });
  return { bars: ts.length - 1, keys: L.keys, matrix: L.matrix.map((row) => row.map(r4)), leadership: Object.fromEntries(Object.entries(L.leadership).map(([k, v]) => [k, r4(v)])),
    pairs: L.pairs.slice(0, 12).map((p) => ({ ...p, score: r4(p.score) })) };
}

// Flux du carnet L2 (ecology_state.json : [t, oi, bids, asks, funding] par heure) contre rendement du perp.
// keyOf : symbole Hyperliquid → clé de série (xyz:NVDA → NVDA). → { coin: { score, leader: "L2" | "PRIX" | null, n } }
export function levyBookFlows(ecology, series = {}, { keyOf = (c) => c, cfg = LEVY_CFG } = {}) {
  const out = {};
  for (const [coin, pts] of Object.entries(ecology?.coins || {})) {
    const s = series[keyOf(coin)];
    if (!s?.c?.length) continue;
    const imb = [], ret = [];
    let prev = null;
    for (const p of pts) {
      if (!(p[2] > 0 && p[3] > 0)) { prev = null; continue; }
      const i = idxAt(s, p[0]);
      if (i < 0 || p[0] - s.t[i] > 2 * H || !(s.c[i] > 0)) { prev = null; continue; }
      const cur = { imb: (p[2] - p[3]) / (p[2] + p[3]), x: Math.log(s.c[i]) };
      if (prev) { imb.push(cur.imb); ret.push(cur.x - prev.x); }
      prev = cur;
    }
    if (imb.length < cfg.bookMinPoints) continue;
    const r = leadLagScore(imb, ret, { window: cfg.bookWindow });
    if (r.score == null) continue;
    out[coin] = { score: r4(r.score), leader: r.score >= cfg.lead ? "L2" : r.score <= -cfg.lead ? "PRIX" : null, n: imb.length };
  }
  return out;
}

/* ---------------- microstructure L2 publiée (onglet Labo : depth map et micro-prix) ---------------- */
// Inspiré de la depth map de londonstrategicedge/lse-terminal (docs/LSE_TERMINAL_NOTES.md) : sans historique prix × niveau
// (un relevé L2 par heure), la carte est temps × actif. depth : profondeur notionnelle des 10 premiers niveaux de chaque côté
// (ecology_state.json), sur une grille horaire de `hours` heures ; heure sans relevé → null (dessinée grise, jamais vide).
// books : micro-prix multi-niveaux de l'instant (microPrice, 5 niveaux) pour chaque carnet chargé ce cycle.
export function microPanel(ecology, books = {}, { now = Date.now(), hours = 72, keyOf = (c) => c } = {}) {
  const h0 = Math.floor(now / H) - hours + 1, t = Array.from({ length: hours }, (_, k) => (h0 + k) * H);
  const coins = Object.keys(ecology?.coins || {}), bid = [], ask = [];
  for (const c of coins) {
    const b = new Array(hours).fill(null), a = new Array(hours).fill(null);
    for (const p of ecology.coins[c] || []) { const k = Math.floor(p[0] / H) - h0; if (k >= 0 && k < hours) { b[k] = p[2] > 0 ? Math.round(p[2]) : null; a[k] = p[3] > 0 ? Math.round(p[3]) : null; } }
    bid.push(b); ask.push(a);
  }
  const mp = {};
  for (const [c, bk] of Object.entries(books || {})) { const m = microPrice(bk, { levels: 5 }); if (m) mp[keyOf(c)] = { gapBps: m.gapBps, spreadBps: m.spreadBps, l1: m.l1, imbW: m.imbW, slopeAsym: m.slopeAsym, mps: m.mps, levels: m.levels }; }
  return { at: new Date(now).toISOString(), depth: { coins: coins.map(keyOf), t, bid, ask }, books: mp };
}

/* ---------------- analyse d'un marché ---------------- */
// mk : { cid, q, end, yes: { price, token, pts }, no: { price, token } } ; series : league_market.json ; markets : marchés HL du cycle
export function analyzeMarket(mk, series = {}, { markets = {}, now = Date.now(), cfg = CV_CFG } = {}) {
  const th = parseThreshold(mk.q);
  if (!th) return null;
  const s = series[th.asset];
  const endT = Date.parse(mk.end) || dateFromTitle(mk.q, now);
  if (!s?.c?.length || s.c.length < cfg.minBars || !Number.isFinite(endT)) return { cid: mk.cid, q: mk.q, asset: th.asset, kind: th.kind, skip: !s?.c?.length ? "série Hyperliquid absente" : !Number.isFinite(endT) ? "échéance inconnue" : "historique Hyperliquid trop court" };
  const T = (endT - now) / YEAR;
  if (T * 365.25 < cfg.minDays) return { cid: mk.cid, q: mk.q, asset: th.asset, kind: th.kind, skip: "échéance trop proche" };
  const coin = th.asset === "NVDA" ? "xyz:NVDA" : th.asset === "BRENTOIL" ? "xyz:BRENTOIL" : th.asset;
  const S = markets[coin]?.mark ?? s.c.at(-1), fundH = markets[coin]?.funding ?? s.funding?.at(-1) ?? 0;
  const vol = realizedVol(s, { bars: cfg.volBars });
  if (!vol) return { cid: mk.cid, q: mk.q, asset: th.asset, kind: th.kind, skip: "volatilité non estimable" };
  const sigma = Math.max(cfg.sigmaFloor, vol.sigma), mu = Math.max(-cfg.driftCap, Math.min(cfg.driftCap, -fundH * 24 * 365.25));
  const P = (sg, SS = S, TT = T) => probHL({ kind: th.kind, S: SS, K: th.K, T: TT, sigma: sg, mu });
  const pHL = P(sigma);
  // cote Polymarket : médiane du prix courant et des points de moins de 3 h
  const pts = (mk.yes.pts || []).filter(([t]) => now - t <= cfg.maxStaleH * H).map(([, p]) => p);
  const pPM = median([mk.yes.price, ...pts.slice(-3)]);
  if (pHL == null || pPM == null) return { cid: mk.cid, q: mk.q, asset: th.asset, kind: th.kind, skip: "cote ou probabilité manquante" };
  // incertitude de σ : erreur type de l'estimateur et moitié de l'écart entre échelles (risque de modèle)
  const se = Math.sqrt((sigma / Math.sqrt(2 * vol.n)) ** 2 + (vol.spread / 2) ** 2), sP = Math.sqrt(((P(sigma + se) - P(Math.max(1e-3, sigma - se))) / 2) ** 2 + cfg.pmNoise ** 2);
  const dP = pPM - pHL, z = dP / sP;
  const quality = th.unit === "mcap" ? 0.6 : th.kind.startsWith("touch") ? 0.8 : 0.9;
  const buyYes = dP < 0, cost = buyYes ? pPM : 1 - pPM;
  const conf = (2 * Phi(Math.abs(z)) - 1) * quality;
  // mouvements sur 2 h : cote Polymarket et P_HL recalculé au prix d'il y a 2 h (même σ, échéance + 2 h)
  const i2 = idxAt(s, now - 2 * H), S2 = i2 >= 0 ? s.c[i2] : null;
  const pm2 = pmAt(mk.yes.pts, now - 2 * H), dPM2 = pm2 == null ? null : pPM - pm2;
  const pHL2 = S2 ? P(sigma, S2, T + 2 * H / YEAR) : null, dHL2 = pHL2 == null ? null : pHL - pHL2;
  const ret2 = S2 ? Math.log(S / S2) : null, sd2 = sigma * Math.sqrt(2 / (24 * 365.25));
  const levy = levyPmHl(mk.yes.pts, s, { bullish: yesIsBullish(th.kind), now });
  return { cid: mk.cid, q: mk.q, asset: th.asset, coin, kind: th.kind, unit: th.unit, K: r4(th.K), levy, S: r4(S), T_days: r4(T * 365.25), sigma: r4(sigma), mu: r4(mu), nRets: vol.n,
    sigmaScales: { h1: r4(vol.h1), h4: r4(vol.h4), h24: r4(vol.h24) }, pPM: r4(pPM), pHL: r4(pHL), dP: r4(dP), z: r4(z), sP: r4(sP),
    side: Math.abs(dP) >= cfg.minDp && Math.abs(z) >= cfg.minZ ? (buyYes ? "LONG Yes" : "LONG No") : null,
    price: r4(cost), ev: r4(Math.abs(dP) / Math.max(cost, 0.01)), confidence: r4(conf), quality,
    yesToken: mk.yes.token ?? null, noToken: mk.no?.token ?? null, end: new Date(endT).toISOString(),
    move2h: { pm: r4(dPM2), hl: r4(dHL2), ret: r4(ret2), retSd: ret2 == null ? null : r4(ret2 / sd2) } };
}


// confirmation par l'aire de Lévy : sign = +1 si le signal suppose que la cote mène, −1 si le perp mène
export function levyMult(levy, sign, cfg = LEVY_CFG) {
  const sc = levy?.score;
  if (sc == null || !Number.isFinite(sc)) return 1;
  const v = sc * sign;
  return v >= cfg.lead ? 1 + cfg.confirm * v : v <= -cfg.lead ? cfg.contradict : 1;
}

export function leadLag(a, cfg = CV_CFG) {
  if (!a || a.skip || !a.move2h) return null;
  const { pm, hl, retSd } = a.move2h;
  if (pm != null && hl != null && Math.abs(pm) > cfg.leadMove && Math.abs(pm - hl) > cfg.leadMove) {
    const bull = Math.sign(pm) === (yesIsBullish(a.kind) ? 1 : -1);
    return { type: "pm_leads", cid: a.cid, q: a.q, asset: a.asset, coin: a.coin, venue: "hl", side: bull ? "LONG" : "SHORT", pmMove2h: pm, hlImplied2h: hl,
      gap: r4(pm - hl), levy: a.levy ?? null, confidence: r4(Math.min(0.9, Math.min(0.9, (Math.abs(pm - hl) / cfg.leadMove) * 0.35) * a.quality * levyMult(a.levy, 1))) };
  }
  if (retSd != null && Math.abs(retSd) > cfg.hlShockSd && pm != null && Math.abs(pm) < cfg.pmStill && hl != null && Math.abs(hl) >= cfg.leadMove
    && a.pPM >= cfg.band[0] && a.pPM <= cfg.band[1]) {
    const yesUp = hl > 0;
    return { type: "hl_leads", cid: a.cid, q: a.q, asset: a.asset, venue: "pm", side: yesUp ? "LONG Yes" : "LONG No", pmMove2h: pm, hlImplied2h: hl, retSd,
      gap: r4(hl - pm), levy: a.levy ?? null, confidence: r4(Math.min(0.9, Math.min(0.9, (Math.abs(hl) / cfg.leadMove) * 0.35) * a.quality * levyMult(a.levy, -1))) };
  }
  return null;
}

/* ---------------- univers des marchés à seuil ---------------- */
// Marchés du catalogue public + issues de pm_history.json (cote de moins de 3 h). pmMarkets : pm_markets.json (échéances).
export function thresholdMarkets({ pmCatalog = null, pmHistory = null, pmMarkets = null, now = Date.now(), cfg = CV_CFG } = {}) {
  const by = new Map();
  for (const m of pmCatalog?.markets || []) {
    const yes = m.outcomes?.find((o) => /^yes$/i.test(o.name)), no = m.outcomes?.find((o) => /^no$/i.test(o.name));
    if (!yes || !parseThreshold(m.q)) continue;
    const hp = signalPoints(pmHistory?.pm?.[`${m.cid}|${yes.name}`]?.pts ?? m.hist?.[yes.name], now);
    by.set(m.cid.toLowerCase(), { cid: m.cid, q: m.q, end: m.end, liq: m.liq ?? null, vol24: m.vol24 ?? null, yes: { price: yes.price, token: yes.token, pts: hp }, no: no ? { price: no.price, token: no.token } : null });
  }
  for (const e of Object.values(pmHistory?.pm || {})) {
    const cid = String(e.cid).toLowerCase();
    if (by.has(cid) || !parseThreshold(e.title)) continue;
    const yesE = /^yes$/i.test(e.outcome) ? e : pmHistory.pm[`${e.cid}|Yes`], noE = /^no$/i.test(e.outcome) ? e : pmHistory.pm[`${e.cid}|No`];
    const q = quoteState(pmHistory, `PM:${e.cid}|Yes`, now, { maxAge: cfg.maxStaleH * H });
    if (!q || q.halted) continue;   // cote trop ancienne, à la frontière ou ambiguë
    const yp = signalPoints(yesE?.pts, now), np = signalPoints(noE?.pts, now), yesPts = yp.at(-1)?.[1] === q.p ? yp : np.map(([t, p]) => [t, 1 - p]);
    if (!yesPts.length) continue;
    const meta = pmMarkets?.[cid] ?? pmMarkets?.[e.cid];
    // jetons manquants dans l'historique (issue Non jamais suivie) : ceux résolus dans pm_markets.json (pminfo.resolvePmTokens)
    const tok = (o) => Object.entries(meta?.tokens || {}).find(([k]) => k.toLowerCase() === o)?.[1] ?? null;
    const noTok = noE?.token ?? tok("no");
    by.set(cid, { cid: e.cid, q: e.title, end: meta?.endDate ?? meta?.end ?? null, yes: { price: yesPts.at(-1)[1], token: yesE?.token ?? tok("yes"), pts: yesPts },
      no: noE || noTok ? { price: np.at(-1)?.[1] ?? 1 - yesPts.at(-1)[1], token: noTok } : null });
  }
  return [...by.values()];
}

// Cycle complet → contenu de cross_venue_signals.json (sans les sections spectral / bayes, ajoutées par paper.mjs)
export function crossVenueScan({ pmCatalog = null, pmHistory = null, pmMarkets = null, series = {}, markets = {}, now = Date.now(), cfg = CV_CFG } = {}) {
  const mks = thresholdMarkets({ pmCatalog, pmHistory, pmMarkets, now, cfg });
  const all = mks.map((m) => analyzeMarket(m, series, { markets, now, cfg })).filter(Boolean);
  const ok = all.filter((a) => !a.skip);
  const top = ok.filter((a) => a.side).sort((x, y) => y.ev * y.confidence - x.ev * x.confidence).slice(0, cfg.top);
  const leads = ok.map((a) => leadLag(a, cfg)).filter(Boolean).sort((x, y) => y.confidence - x.confidence).slice(0, cfg.top);
  return { at: new Date(now).toISOString(), version: 1, model: "GBM · barrière / terminal · σ réalisée · dérive −funding",
    top, leadLag: leads, markets: ok.sort((x, y) => Math.abs(y.z) - Math.abs(x.z)), skipped: all.filter((a) => a.skip).map(({ cid, q, asset, skip }) => ({ cid, q, asset, skip })),
    levy: { pmHl: ok.filter((a) => a.levy).map((a) => ({ cid: a.cid, q: a.q, asset: a.asset, ...a.levy })).sort((x, y) => Math.abs(y.score) - Math.abs(x.score)).slice(0, 12),
      assets: levyAssetMatrix(series) },
    stats: { parsed: all.length, priced: ok.length, signals: top.length, leadLag: leads.length, levyPmHl: ok.filter((a) => a.levy).length } };
}

// Candidats Polymarket du livre Paper issus des inefficiences (LONG Oui / Non uniquement, une par marché, cote de l'issue
// achetée dans [0,12 ; 0,88], confiance ≥ 0,6). taken : candidats déjà au dossier ; portfolio : positions ouvertes.
export function crossVenueCandidates(scan, { portfolio = null, taken = [], max = 2, minConf = 0.6, band = [0.12, 0.88] } = {}) {
  const busy = new Set([...(portfolio?.positions || []).filter((q) => q.venue === "pm"), ...taken.filter((c) => c.venue === "pm")].map((x) => String(x.cid || "").toLowerCase()));
  const out = [];
  for (const a of scan?.top || []) {
    if (out.length >= max || busy.has(String(a.cid).toLowerCase()) || !(a.confidence >= minConf)) continue;
    const yes = a.side === "LONG Yes", token = yes ? a.yesToken : a.noToken;
    if (!token || !(a.price >= band[0] && a.price <= band[1])) continue;
    // underlying / kind : sous-jacent Hyperliquid et sens du Oui, lus par les verrous directionnels (direction.mjs)
    out.push({ id: `xvenue|${a.cid}|${yes ? "Yes" : "No"}`, type: "xvenue", venue: "pm", pocket: "core", cid: a.cid, token, outcome: yes ? "Yes" : "No", title: a.q, category: "crypto",
      underlying: a.coin ?? a.asset ?? null, kind: a.kind ?? null,
      score: r4(a.ev * a.confidence * 10), metrics: { price: a.price, implied_prob: a.price, p_pm: a.pPM, p_hl: a.pHL, delta_p: a.dP, z_score: a.z, sigma: a.sigma, days_to_end: a.T_days, end: a.end, confidence: a.confidence } });
  }
  return out;
}
