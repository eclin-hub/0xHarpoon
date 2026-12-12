// Barrier Edge · noyau pur d'audit des carnets prédictifs à barrières (Polymarket et assimilés).
// Aucune dépendance (ni UI, ni réseau, ni clé) : utilisable tel quel comme bibliothèque ou derrière une API.
//
//   parseContract(title, endDate)    titre → { asset, kind, level, end }   (« dip to $X », « reach $X », « hit (HIGH) $X »,
//                                     « above $X on … ») ; kind ∈ touch_up | touch_down | touch | above | below
//   oneTouch({ S, B, sigma, T, mu })  probabilité fermée de premier passage d'un GBM (Reiner-Rubinstein / Shreve 7.2)
//   terminal({ S, K, sigma, T, mu })  probabilité numérique européenne P(S_T > K)
//   quote(mid, spr)                   cote exécutable : achat au mid + spr/2, vente au mid − spr/2
//   auditFamily(rows)                 monotonie d'une famille (même actif, même échéance, seuils ordonnés), brute et nette
//                                     de spread : une violation nette est un arbitrage statique (Yes bas + No haut < 1)
//   modelGap(row, p)                  écart entre la cote exécutable et la probabilité du modèle, dans chaque sens
//   auditBook(contracts, market)      audit complet d'un ensemble de contrats à un instant donné
//
// Conventions : prix en probabilité [0, 1] du côté « Yes » ; spr = écart acheteur-vendeur en points de probabilité ;
// sigma annualisée, T en années, mu = dérive annualisée du sous-jacent (0 par défaut, hypothèse neutre).
// tail ≥ 1 : facteur de queue épaisse appliqué à la volatilité (sigma × tail), pour tester la sensibilité aux sauts.

const YEAR_MS = 365 * 86400e3;

// Φ (Abramowitz et Stegun 7.1.26, erreur < 1,5e-7)
export function normCdf(z) {
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}
const clamp01 = (p) => Math.min(1, Math.max(0, p));

/* ---------- lecture des contrats ---------- */

const ASSETS = [
  [/^(bitcoin|btc)\b/i, "BTC"], [/^(ethereum|ether|eth)\b/i, "ETH"], [/^(solana|sol)\b/i, "SOL"], [/^xrp\b/i, "XRP"],
  [/^(dogecoin|doge)\b/i, "DOGE"], [/^gold\b/i, "GOLD"], [/^silver\b/i, "SILVER"], [/^(wti|crude oil)\b/i, "CL"],
  [/^(s&p 500|spx|s&p)\b/i, "SP500"], [/^(nvidia|nvda)\b/i, "NVDA"],
];
export const assetOf = (name) => (ASSETS.find(([rx]) => rx.test(String(name).trim())) || [])[1] ?? null;
// « $150k », « $1,500 », « $67,500.5 » → nombre
export function parseLevel(s) {
  const m = String(s).match(/\$\s*([\d][\d,]*(?:\.\d+)?)\s*(k|m)?\b/i);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, "")) * (m[2] ? (m[2].toLowerCase() === "k" ? 1e3 : 1e6) : 1);
  return Number.isFinite(v) && v > 0 ? v : null;
}
// Heure de New York → UTC (heure d'été US : du 2e dimanche de mars au 1er dimanche de novembre, à 2 h locales)
const nthSunday = (y, m, n) => { const d = new Date(Date.UTC(y, m, 1)); return Date.UTC(y, m, 1 + ((7 - d.getUTCDay()) % 7) + 7 * (n - 1)); };
export function nyTime(dayUtcMidnight, hh, mm = 0) {
  const y = new Date(dayUtcMidnight).getUTCFullYear(), dst = dayUtcMidnight >= nthSunday(y, 2, 2) && dayUtcMidnight < nthSunday(y, 10, 1);
  return dayUtcMidnight + ((hh + (dst ? 4 : 5)) * 60 + mm) * 60e3;
}
// Échéance effective d'après la date publiée par Polymarket (endDate) :
//   · horodatage complet → tel quel ;
//   · date seule, contrat « above / less than $X on <jour> » → règlement à midi, heure de New York, ce jour-là ;
//   · date seule, contrat à barrière (semaine, mois, « by ») → minuit ET au début de ce jour (fin de la veille à New York) :
//     « November 30-December 6 » est publié avec endDate 2026-12-07, « in November » avec 2026-12-01.
export function resolveEnd(endDate, kind) {
  if (endDate == null) return null;
  if (typeof endDate === "number") return endDate;
  if (/T/.test(endDate)) return Date.parse(endDate);
  const d = Date.parse(endDate + "T00:00:00Z");
  if (!Number.isFinite(d)) return null;
  return kind === "above" || kind === "below" ? nyTime(d, 12) : nyTime(d, 0);
}
// titre (et date de fin) → description du contrat ; null si ce n'est pas un contrat à seuil unique
export function parseContract(title, endDate = null) {
  const t = String(title || "").trim();
  if (/\bbetween\b|up or down/i.test(t)) return null;              // fourchettes et paris directionnels : hors périmètre
  let m = t.match(/^will (?:the price of )?(.+?) (dip to|reach|hit|fall to|drop to|be above|be below|be less than|be greater than|close above|close below) (.+?)(?: (?:by|in|on|before|during) .*)?\??$/i);
  if (!m) return null;
  let [, who, verb, rest] = m;
  who = who.replace(/\s*\([A-Z]{1,5}\)\s*$/, "");                                 // « Gold (GC) » : le ticker est ignoré
  let kind = null;
  const hilo = rest.match(/^\((high|low)\)\s*(.*)$/i);
  if (hilo) { kind = hilo[1].toLowerCase() === "high" ? "touch_up" : "touch_down"; rest = hilo[2]; }
  const v = verb.toLowerCase();
  if (!kind) kind = /dip|fall|drop/.test(v) ? "touch_down" : v === "reach" ? "touch_up" : v === "hit" ? "touch"
    : /above|greater/.test(v) ? "above" : /below|less/.test(v) ? "below" : null;
  const asset = assetOf(who), level = parseLevel(rest);
  if (!asset || !level || !kind) return null;
  const end = resolveEnd(endDate, kind);
  return { asset, kind, level, end: Number.isFinite(end) ? end : null };
}
// « hit $X » sans HAUT/BAS : le sens se lit par rapport au cours
export const touchSide = (kind, level, S) => (kind === "touch" ? (level >= S ? "touch_up" : "touch_down") : kind);
export const familyKey = (c) => `${c.asset}|${c.kind === "touch" ? "touch" : c.kind}|${c.end ?? "?"}`;

/* ---------- probabilités fermées ---------- */

// Premier passage d'un mouvement brownien géométrique dS/S = mu dt + sigma dW avant T (barrière continue).
// ν = mu − σ²/2, b = ln(B/S). Barrière haute (b > 0) : P = Φ((−b + νT)/σ√T) + e^{2νb/σ²} Φ((−b − νT)/σ√T).
// Barrière basse (b < 0) : symétrique. Déjà franchie (ou T ≤ 0 au-delà) : 1 ; T ≤ 0 en deçà : 0.
export function oneTouch({ S, B, sigma, T, mu = 0, tail = 1 }) {
  if (!(S > 0) || !(B > 0)) return null;
  const up = B >= S, b = Math.log(B / S);
  if (up ? S >= B : S <= B) return 1;
  if (!(T > 0)) return 0;
  const s = sigma * tail;
  if (!(s > 0)) return 0;
  const nu = mu - (s * s) / 2, sq = s * Math.sqrt(T), k = Math.exp((2 * nu * b) / (s * s));
  const p = up ? normCdf((-b + nu * T) / sq) + k * normCdf((-b - nu * T) / sq)
    : normCdf((b - nu * T) / sq) + k * normCdf((b + nu * T) / sq);
  return clamp01(p);
}
// Probabilité européenne P(S_T > K) sous GBM (d₂ de Black-Scholes)
export function terminal({ S, K, sigma, T, mu = 0, tail = 1, above = true }) {
  if (!(S > 0) || !(K > 0)) return null;
  if (!(T > 0) || !(sigma * tail > 0)) return above ? (S > K ? 1 : 0) : (S < K ? 1 : 0);
  const s = sigma * tail, d2 = (Math.log(S / K) + (mu - (s * s) / 2) * T) / (s * Math.sqrt(T));
  return above ? normCdf(d2) : 1 - normCdf(d2);
}
// probabilité du modèle pour un contrat lu par parseContract, au cours S, à l'instant now (ms)
export function modelProb(c, { S, sigma, now, mu = 0, tail = 1 }) {
  if (!c || !(c.end > now)) return null;
  const T = (c.end - now) / YEAR_MS, kind = touchSide(c.kind, c.level, S);
  if (kind === "touch_up") return c.level <= S ? 1 : oneTouch({ S, B: c.level, sigma, T, mu, tail });
  if (kind === "touch_down") return c.level >= S ? 1 : oneTouch({ S, B: c.level, sigma, T, mu, tail });
  if (kind === "above" || kind === "below") return terminal({ S, K: c.level, sigma, T, mu, tail, above: kind === "above" });
  return null;
}
// volatilité réalisée annualisée de clôtures régulières (périodes par an : 8 760 pour des bougies horaires)
export function realizedVol(closes, periodsPerYear = 8760) {
  const r = [];
  for (let i = 1; i < closes.length; i++) if (closes[i] > 0 && closes[i - 1] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  if (r.length < 2) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt((r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * periodsPerYear);
}

/* ---------- cotes exécutables et audit ---------- */

// côté Yes : à partir du prix et du spread d'une issue (Yes ou No)
export function yesSide(price, outcome = "Yes") { return /^(no|down)$/i.test(outcome) ? 1 - price : price; }
export function quote(mid, spr = 0, { floor = 0.001, cap = 0.999 } = {}) {
  const h = Math.max(0, spr || 0) / 2;
  return { mid, bid: Math.max(floor, mid - h), ask: Math.min(cap, mid + h), spr: Math.max(0, spr || 0) };
}
// sens de monotonie : probabilité décroissante avec le seuil (barrière haute, au-dessus) ou croissante (barrière basse, en dessous)
const decreasing = (kind) => kind === "touch_up" || kind === "above";
// rows : [{ id, kind, level, mid, spr }] d'une même famille (actif, sens, échéance).
// Paire (a, b) avec P(a) ≥ P(b) imposé par la logique (a plus facile à atteindre que b) :
//   violation brute : mid_b > mid_a ; violation nette : bid_b > ask_a → acheter Yes(a) et No(b) coûte ask_a + 1 − bid_b < 1,
//   paiement ≥ 1 dans tous les états (si b est atteint, a l'est aussi) : gain verrouillé ≥ bid_b − ask_a.
export function auditFamily(rows, { maxSpread = Infinity } = {}) {
  const ok = rows.filter((r) => Number.isFinite(r.mid) && Number.isFinite(r.level));
  const pairs = [], gross = [], net = [];
  for (const a of ok) for (const b of ok) {
    if (a === b || a.kind !== b.kind) continue;
    const easier = decreasing(a.kind) ? a.level < b.level : a.level > b.level;   // a plus probable que b
    if (!easier) continue;
    pairs.push([a.id, b.id]);
    if (b.mid > a.mid + 1e-9) gross.push({ easy: a.id, hard: b.id, gap: b.mid - a.mid });
    const qa = quote(a.mid, a.spr), qb = quote(b.mid, b.spr);
    const tradable = (a.spr ?? 0) <= maxSpread && (b.spr ?? 0) <= maxSpread && Number.isFinite(a.spr) && Number.isFinite(b.spr);
    if (tradable && qb.bid > qa.ask + 1e-9) net.push({ easy: a.id, hard: b.id, edge: qb.bid - qa.ask, cost: qa.ask + 1 - qb.bid });
  }
  return { n: ok.length, pairs: pairs.length, gross, net };
}
// écart au modèle : acheter Yes si p − ask > 0, acheter No (vendre Yes) si bid − p > 0 ; valeurs en points de probabilité
export function modelGap(row, p) {
  if (!Number.isFinite(p) || !Number.isFinite(row.mid)) return null;
  const q = quote(row.mid, row.spr);
  return { p, mid: row.mid, bid: q.bid, ask: q.ask, buyYes: p - q.ask, buyNo: q.bid - p, best: Math.max(p - q.ask, q.bid - p), side: p - q.ask >= q.bid - p ? "yes" : "no" };
}
// Audit d'un carnet : contracts = [{ id, title, end?, outcome?, price, spr }] ; market = { [asset]: { S, sigma } } ; now (ms).
// Regroupe par famille, contrôle la monotonie et mesure l'écart à la probabilité fermée (dérive mu, queue tail).
export function auditBook(contracts, market, { now = Date.now(), mu = 0, tail = 1, maxSpread = 0.04 } = {}) {
  const fam = new Map();
  for (const x of contracts) {
    const c = parseContract(x.title, x.end ?? null);
    if (!c || !(c.end > now)) continue;
    const mk = market[c.asset], S = mk?.S, kind = S ? touchSide(c.kind, c.level, S) : c.kind;
    const row = { id: x.id, title: x.title, asset: c.asset, kind, level: c.level, end: c.end, mid: yesSide(x.price, x.outcome), spr: x.spr ?? null };
    row.model = mk ? modelProb({ ...c, kind }, { S, sigma: mk.sigma, now, mu, tail }) : null;
    row.gap = row.model == null ? null : modelGap(row, row.model);
    const k = `${c.asset}|${kind}|${c.end}`;
    if (!fam.has(k)) fam.set(k, []);
    fam.get(k).push(row);
  }
  const families = [...fam.entries()].map(([key, rows]) => ({ key, rows: rows.sort((a, b) => a.level - b.level), audit: auditFamily(rows, { maxSpread }) }));
  return { now, families, contracts: families.reduce((a, f) => a + f.rows.length, 0),
    netViolations: families.reduce((a, f) => a + f.audit.net.length, 0), grossViolations: families.reduce((a, f) => a + f.audit.gross.length, 0) };
}
// barrière atteinte sur un chemin de plus hauts / plus bas : [{ t, h, l }] entre t0 (inclus) et t1 (exclu)
export function touched(path, kind, level, t0 = -Infinity, t1 = Infinity) {
  for (const b of path) if (b.t >= t0 && b.t < t1 && (kind === "touch_up" ? b.h >= level : b.l <= level)) return b.t;
  return null;
}

/* ---------- statistiques de résultats ---------- */

export function profitFactor(pnl) {
  const w = pnl.filter((x) => x > 0).reduce((a, b) => a + b, 0), l = -pnl.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  return l > 0 ? w / l : w > 0 ? Infinity : null;
}
// Probabilistic Sharpe Ratio (Bailey et López de Prado 2012) : P(SR > srStar) compte tenu de l'asymétrie et de l'aplatissement
export function psr(r, srStar = 0) {
  const n = r.length;
  if (n < 3) return null;
  const m = r.reduce((a, b) => a + b, 0) / n, s = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
  if (!(s > 0)) return null;
  const sr = m / s, g3 = r.reduce((a, x) => a + ((x - m) / s) ** 3, 0) / n, g4 = r.reduce((a, x) => a + ((x - m) / s) ** 4, 0) / n;
  const d = 1 - g3 * sr + ((g4 - 1) / 4) * sr * sr;
  return d > 0 ? normCdf(((sr - srStar) * Math.sqrt(n - 1)) / Math.sqrt(d)) : null;
}
// drawdown maximal d'une suite de gains (en unités de gain), depuis le plus haut cumulé
export function maxDrawdown(pnl) {
  let c = 0, pk = 0, dd = 0;
  for (const x of pnl) { c += x; pk = Math.max(pk, c); dd = Math.max(dd, pk - c); }
  return dd;
}
