// Microstructure du carnet L2 (pur, sans réseau) — gène MicroPriceSlope (04/12/2026).
//
// Micro-prix de Stoikov au premier niveau : P_micro = (P_bid·Q_ask + P_ask·Q_bid) / (Q_bid + Q_ask)
//                                                   = mid + demi-écart · (2·I − 1),  I = Q_bid / (Q_bid + Q_ask).
// Version multi-niveaux : I pondéré par 1/k sur les k premiers niveaux (le niveau 1 compte le plus, la profondeur lointaine
// confirme). Pente de liquidité : densité de profondeur de chaque côté = taille cumulée (en unités de l'actif) des N niveaux / distance (en bps)
// entre le mid et le N-ième prix ; asymétrie (D_bid − D_ask)/(D_bid + D_ask) > 0 ⇔ vide de liquidité côté vendeur (le prix
// a moins de résistance vers le haut). Score MPS = ½·(2·I_w − 1) + ½·asymétrie, borné dans [−1, 1].
// Inspiration : depth map et échelle L2 de londonstrategicedge/lse-terminal (MIT), docs/LSE_TERMINAL_NOTES.md.

const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : null; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const side = (lv, n) => (Array.isArray(lv) ? lv : []).slice(0, n).map((l) => (Array.isArray(l) ? [num(l[0]), num(l[1])] : [num(l?.px), num(l?.sz)]))
  .filter(([p, q]) => p > 0 && q > 0);

// book : { bids: [[px, sz], …] (prix décroissants), asks: [[px, sz], …] (prix croissants) } — format Hyperliquid l2Book normalisé
export function microPrice(book, { levels = 5 } = {}) {
  const B = side(book?.bids, levels), A = side(book?.asks, levels);
  if (!B.length || !A.length || !(A[0][0] > B[0][0])) return null;
  const mid = (B[0][0] + A[0][0]) / 2, half = (A[0][0] - B[0][0]) / 2;
  const n = Math.min(B.length, A.length);
  let wb = 0, wa = 0;
  for (let k = 0; k < n; k++) { wb += B[k][1] / (k + 1); wa += A[k][1] / (k + 1); }
  const imbW = (wb - wa) / (wb + wa);                       // 2·I_w − 1 ∈ [−1, 1]
  const l1 = (B[0][1] - A[0][1]) / (B[0][1] + A[0][1]);     // 2·I − 1 au premier niveau (Stoikov)
  const micro = mid + half * imbW;
  const dens = (S) => { const size = S.slice(0, n).reduce((a, [, q]) => a + q, 0), dist = Math.abs(S[n - 1][0] - mid) / mid * 1e4;
    return size / Math.max(dist, 0.5); };                // plancher 0,5 bp : un seul niveau collé au mid ne fait pas une pente infinie
  const db = dens(B), da = dens(A), slopeAsym = (db - da) / (db + da);
  const mps = Math.max(-1, Math.min(1, 0.5 * imbW + 0.5 * slopeAsym));
  return { mid, micro, half, spreadBps: r4((2 * half) / mid * 1e4), gapBps: r4((micro - mid) / mid * 1e4), l1: r4(l1), imbW: r4(imbW),
    slopeAsym: r4(slopeAsym), mps: r4(mps), levels: n };
}

// Échelle racine carrée de la depth map de lse-terminal : référence = 99,5ᵉ centile des valeurs positives (une valeur
// extrême ne doit pas écraser toute l'image), teinte = √(min(1, v / ref)) ; null (inconnu) reste null, jamais 0.
export function depthReference(values, q = 0.995) {
  const v = values.filter((x) => x != null && x > 0).sort((a, b) => a - b);
  return v.length ? Math.max(1e-12, v[Math.min(v.length - 1, Math.floor(v.length * q))]) : 1;
}
export const depthShade = (v, ref) => (v == null ? null : v > 0 ? Math.sqrt(Math.min(1, v / ref)) : 0);

// Estimateur de spread de Roll (1984), cotes Polymarket bornées dans [0, 1] (06/12/2026).
//   ŝ = 2·√max(0, −cov(Δpₜ, Δpₜ₋₁)), Δp en points de probabilité (pas de log : même convention que les séries PM de
//   blueprint_eval), covariance empirique (n − 1) des window dernières variations. Le rebond bid-ask rend la covariance
//   d'autocorrélation négative ; une tendance la rend positive → 0 (d'où le plancher d'un tick dans pmSpread).
// Sur des cotes horaires (mid ou dernier prix), le rebond est dilué : Roll SOUS-estime le spread ; le spread L2 observé,
// quand il existe, prime toujours. → { spread, cov, n } (n = nombre de paires) ou null si moins de minObs paires.
export const ROLL = Object.freeze({ window: 48, minObs: 24 });
const okP = (p) => Number.isFinite(p) && p > 0 && p < 1;
function rollOf(px, minObs) {
  const d = [];
  for (let k = 1; k < px.length; k++) d.push(okP(px[k]) && okP(px[k - 1]) ? px[k] - px[k - 1] : null);
  const xs = [], ys = [];
  for (let k = 1; k < d.length; k++) if (d[k] != null && d[k - 1] != null) { xs.push(d[k]); ys.push(d[k - 1]); }
  const n = xs.length;
  if (n < Math.max(2, minObs)) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let c = 0;
  for (let k = 0; k < n; k++) c += (xs[k] - mx) * (ys[k] - my);
  const cov = c / (n - 1);
  return { spread: 2 * Math.sqrt(Math.max(0, -cov)), cov, n };
}
// prices : cotes dans l'ordre du temps ; seules les window + 1 dernières servent (window variations, window − 1 paires)
export function rollSpread(prices, { window = ROLL.window, minObs = ROLL.minObs } = {}) {
  return rollOf((Array.isArray(prices) ? prices : []).slice(-(window + 1)).map(Number), minObs);
}
// Tableau aligné sur c : out[i] = rollSpread(c[0..i]).spread, ou null
export function rollSpreadSeries(c, opt = {}) {
  const w = opt.window ?? ROLL.window, m = opt.minObs ?? ROLL.minObs, px = (c || []).map(Number);
  return px.map((_, i) => rollOf(px.slice(Math.max(0, i - w), i + 1), m)?.spread ?? null);
}

// Pas de cotation Polymarket : 1 point entre 4 % et 96 %, 0,1 point aux extrêmes.
export const pmTick = (p) => (p < 0.04 || p > 0.96 ? 0.001 : 0.01);
// Spread effectif d'une issue : L2 observé (> 0) sinon Roll, au moins un tick, au plus cap et au plus 2·min(p, 1 − p) :
// sur une cote bornée dans [0, 1], le bid ne descend pas sous 0 ni l'ask au-dessus de 1 (Roll, qui capte aussi les sauts
// de cote, donnait 9 points sur une issue à 0,05 % dans pm_history du 04/12/2026). → { spread, source }
export function pmSpread({ l2 = null, roll = null, p = 0.5, cap = 0.1 } = {}) {
  const tick = pmTick(p), L = Number(l2), R = Number(roll), bound = Math.max(tick, 2 * Math.min(p, 1 - p));
  const [raw, source] = l2 != null && L > 0 ? [L, "l2"] : roll != null && R > tick ? [R, "roll"] : [tick, "floor"];
  return { spread: Math.min(cap, bound, Math.max(tick, raw)), source };
}
// Prix d'exécution sur une cote : achat (dir > 0) au mid + s/2, vente au mid − s/2, sans sortir de [0,01 ; 0,99]
// (ni rendre le prix meilleur que le mid quand la cote est déjà au-delà des bornes).
export function pmExecPx(p, dir, spread, { floor = 0.01, cap = 0.99 } = {}) {
  const h = Math.max(0, spread || 0) / 2;
  return dir > 0 ? Math.min(p + h, Math.max(p, cap)) : Math.max(p - h, Math.min(p, floor));
}
