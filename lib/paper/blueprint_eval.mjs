// Évaluation d'un Blueprint (blueprint.mjs) sur des séries de prix, synthétiques (Division 1) ou réelles (Divisions 2 et 3).
// Un seul moteur pour les deux : une stratégie est jugée de la même façon au labo et en live.
//   series d'un ticker : { t[], c[], h[], l[], funding[], xVel[], xBias[], pm[] } — une barre par heure.
//   Score à la barre i : moyenne pondérée des signaux des blocs (−1 à +1) ; volatility_regime est un filtre (0 ou 1).
//   Séries Polymarket (s.kind === "pm", cote d'une issue entre 0 et 1) : indicateurs en points de probabilité — rendements
//   = écarts de cote (pas de log), écart-type et ATR planchers (une cote immobile n'annule plus le signal ni la taille),
//   volatility_regime sur l'ATR absolu, polymarket_edge et pm_move sur le mouvement de la cote elle-même (2 barres).
//   Carnet : une position au plus par ticker, risque fixe par trade au stop (stop_atr × ATR), objectif take_profit_atr × ATR,
//   durée maximale, sortie sur signal contraire ; frais taker et glissement à l'entrée comme à la sortie.
//   Coût Polymarket (06/12/2026) : pas de glissement relatif ni de frais Hyperliquid ; un demi-spread en points de
//   probabilité à l'entrée comme à la sortie. Spread = L2 observé (s.spread[i], carnet CLOB / Gamma en live, générateur
//   isolé en D1), sinon estimateur de Roll sur 48 variations horaires, au moins un tick (microstructure.pmSpread).
//   Ouverture refusée au-delà de pmMaxSpread (comptée dans book.thin) ; une sortie n'est jamais bloquée par le spread.
import { psr as psrOf } from "./metrics.mjs";
import { assetClass } from "./universe.mjs";
import { createHash } from "node:crypto";
import { normalizeResolution } from "../pm.mjs";
import { explicitPayout, cidOfKey } from "./quotes.mjs";
import { PM_PROFILE, isPolymarket, pmStopTp, pmComplement, themeOf, THEME_CAP } from "./risk.mjs";
import { hurstRS } from "./thermodynamics.mjs";
import { leadLagScore } from "../math/path_signature.mjs";
import { kalmanCV } from "../math/kalman.mjs";
import { rollSpreadSeries, pmSpread, pmExecPx, ROLL } from "../math/microstructure.mjs";

export const SIM = Object.freeze({
  fee: 0.00035,          // frais taker Hyperliquid, par côté
  slippage: 0.0003,      // glissement moyen par côté (3 points de base)
  riskPerTrade: 0.01,    // 1 % de l'équité risqué au stop (stop_atr × ATR), comme le livre principal
  // plafonds (sur le capital virtuel de départ, 10 000 $ en D2/D3) : par position 15 % (1 500 $), exposition brute 60 %
  // (6 000 $), 4 positions à la fois, 3 positions du même sens par classe d'actifs (crypto, tradfi, pm) ; famille
  // stat_arb_leadlag : pas de 3e jambe dans un sens sans au moins une jambe en sens inverse dans la même classe.
  maxNotional: 0.15, pmMaxNotional: PM_PROFILE.maxNotional, maxTheme: THEME_CAP, maxGross: 0.6, maxPositions: 4, maxSameDirPerClass: 3, statArbUnhedged: 2,
  atrPeriod: 14,
  // planchers des séries Polymarket (points de probabilité) : ATR 0,5 pt, écart-type des écarts et des bandes 0,2 pt
  pmAtrFloor: 0.005, pmSdFloor: 0.002, pmMoveBars: 2,
  // coût Polymarket : frais taker (0 sur la plupart des marchés), fenêtre et minimum de l'estimateur de Roll, plafond du
  // spread retenu, spread au-delà duquel une ouverture est refusée (contrat trop mince). 4 points (06/12/2026, replay de
  // pm_history réel) : coupe les entrées les plus chères d'alphapolybot sans toucher aux marchés liquides (1 tick environ)
  pmFee: 0, pmRollWindow: ROLL.window, pmRollMinObs: ROLL.minObs, pmSpreadCap: 0.1, pmMaxSpread: 0.04,
  barsPerYear: 8760,     // barres horaires
  curveMax: 720,         // points de courbe gardés en live (30 jours)
});

const clip = (x, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
// marché Polymarket d'une clé « PM:<conditionId>|<issue> » : les issues d'un même marché sont un seul pari (LONG « Yes » et
// SHORT « No » = deux fois OUI) → une position au plus par marché et par carnet
export const pmMarketOf = (k) => (/^PMPROXY/.test(String(k)) ? "pmproxy" : String(k).match(/^PM:([^|]+)\|/i)?.[1]?.toLowerCase() ?? null);
// série de l'issue complémentaire : cote 1 − p (h et l inversés), mouvement de cote opposé
export function mirrorSeries(s, of = null) {
  const inv = (a) => (a || []).map((x) => (x == null ? x : Math.round((1 - x) * 1e6) / 1e6));
  return { t: [...(s.t || [])], c: inv(s.c), h: inv(s.l ?? s.c), l: inv(s.h ?? s.c), funding: (s.funding || []).map(() => 0), xVel: [...(s.xVel || s.c.map(() => 1))], xBias: (s.xBias || s.c.map(() => 0)).map((x) => -x),
    pm: (s.pm || s.c.map(() => 0)).map((x) => -x), kind: "pm", mirrorOf: of, ...(s.title ? { title: s.title } : {}), ...(Array.isArray(s.spread) ? { spread: [...s.spread] } : {}) };
}
const memo = new WeakMap();
const cached = (s, key, fn) => { let m = memo.get(s); if (!m) memo.set(s, (m = new Map())); if (!m.has(key)) m.set(key, fn()); return m.get(key); };

/* ---------------- indicateurs (tableaux complets, calculés une fois par série) ---------------- */

function rolling(values, n) {   // moyenne et écart-type glissants
  const mean = new Array(values.length).fill(null), sd = new Array(values.length).fill(null);
  let s = 0, s2 = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0; s += v; s2 += v * v;
    if (i >= n) { const o = values[i - n] ?? 0; s -= o; s2 -= o * o; }
    if (i >= n - 1) { const m = s / n; mean[i] = m; sd[i] = Math.sqrt(Math.max(0, s2 / n - m * m)); }
  }
  return { mean, sd };
}
export const isPmSeries = (s) => s?.kind === "pm";
// Spread effectif d'une série Polymarket à la barre i (L2 observé, sinon Roll, au moins un tick) → { spread, source }
export function pmSpreadAt(s, i, cfg = SIM) {
  const w = cfg.pmRollWindow ?? ROLL.window, m = cfg.pmRollMinObs ?? ROLL.minObs;
  const roll = cached(s, `roll${w}|${m}`, () => rollSpreadSeries(s.c, { window: w, minObs: m }))[i] ?? null;
  return pmSpread({ l2: s.spread?.[i] ?? null, roll, p: s.c[i], cap: cfg.pmSpreadCap ?? 0.1 });
}
const logRet = (s) => cached(s, "ret", () => s.c.map((c, i) => (i ? (isPmSeries(s) ? c - s.c[i - 1] : Math.log(c / s.c[i - 1])) : 0)));
const retSd = (s) => cached(s, "retSd", () => { const sd = rolling(logRet(s), 50).sd; return isPmSeries(s) ? sd.map((x) => (x == null ? null : Math.max(x, SIM.pmSdFloor))) : sd; });
const atrArr = (s, n = SIM.atrPeriod) => cached(s, `atr${n}`, () => {
  const out = new Array(s.c.length).fill(null); let a = null, sum = 0;
  for (let i = 1; i < s.c.length; i++) {
    const h = s.h?.[i] ?? s.c[i], l = s.l?.[i] ?? s.c[i], pc = s.c[i - 1];
    const tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    if (i <= n) { sum += tr; if (i === n) a = sum / n; } else a = (a * (n - 1) + tr) / n;
    out[i] = a == null ? null : isPmSeries(s) ? Math.max(a, SIM.pmAtrFloor) : a;
  }
  return out;
});
const rsiArr = (s, n) => cached(s, `rsi${n}`, () => {
  const out = new Array(s.c.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < s.c.length; i++) {
    const d = s.c[i] - s.c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; } } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
    if (i >= n) out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
});
const bandArr = (s, n) => cached(s, `bb${n}`, () => { const b = rolling(s.c, n); if (isPmSeries(s)) b.sd = b.sd.map((x) => (x == null ? null : Math.max(x, SIM.pmSdFloor))); return b; });
// mouvement de cote : série Polymarket → écart de sa propre cote sur pmMoveBars barres ; perp → s.pm (cote liée, 2 h)
const pmMoveAt = (s, i) => (isPmSeries(s) ? (i >= SIM.pmMoveBars ? s.c[i] - s.c[i - SIM.pmMoveBars] : null) : s.pm?.[i] ?? 0);

// Dionysos : Hurst glissant (R/S corrigé, thermodynamics.hurstRS) et température d'information (bits des 6 dernières
// barres / bits des 168 précédentes, au moins 48), calculés une fois par série
const hurstArr = (s, win = 128) => cached(s, `hurst${win}`, () => { const r = logRet(s), out = new Array(s.c.length).fill(null);
  for (let i = win; i < s.c.length; i++) out[i] = hurstRS(r.slice(i - win + 1, i + 1)); return out; });
const tempArr = (s) => cached(s, "temp", () => {
  const r = logRet(s), sdv = retSd(s), bitsAt = r.map((x, i) => (sdv[i] ? Math.log(1 + (x / sdv[i]) ** 2) / Math.LN2 : null)), out = new Array(s.c.length).fill(null);
  for (let i = 54; i < s.c.length; i++) {
    const rec = bitsAt.slice(i - 5, i + 1).filter((x) => x != null), base = bitsAt.slice(Math.max(0, i - 168), i + 1).filter((x) => x != null);
    if (rec.length >= 6 && base.length >= 48) { const b = base.reduce((a, x) => a + x, 0) / base.length; out[i] = b > 0 ? rec.reduce((a, x) => a + x, 0) / rec.length / b : null; }
  }
  return out; });

// Gène LevyPathLeadLag : flux meneur = déséquilibre L2 (s.imb) quand la série en porte assez (≥ 60 % des L dernières
// barres renseignées), sinon mouvement de la cote Polymarket liée (s.pm) ; série Polymarket : pas de meneur (null).
// Barres sans relevé : incrément 0 (flux neutre), pour garder l'alignement temporel. Score de Lévy fenêtré flux → prix
// calculé une fois par série et par réglage.
const okNum = (x) => x != null && Number.isFinite(x);
const leaderOf = (s, L) => {
  if (Array.isArray(s.imb) && s.imb.slice(-L).filter(okNum).length >= 0.6 * L) return s.imb;
  return !isPmSeries(s) && Array.isArray(s.pm) ? s.pm : null;
};
const levyArr = (s, L, m) => cached(s, `levy${L}|${m}`, () => {
  const u = leaderOf(s, L), r = logRet(s), out = new Array(s.c.length).fill(null);
  if (!u) return out;
  for (let i = L; i < s.c.length; i++) {
    const uu = [], rr = [];
    let ok = 0;
    for (let k = i - L + 1; k <= i; k++) { const v = okNum(u[k]) ? u[k] : 0; if (okNum(u[k])) ok++; uu.push(v); rr.push(r[k]); }
    if (ok < Math.max(2 * m, L * 0.6)) continue;
    out[i] = leadLagScore(uu, rr, { window: m }).score;
  }
  return out;
});
function levySignal(p, s, i) {
  const L = Math.round(p.lookback ?? 72), m = Math.round(p.window ?? 6), h = Math.round(p.horizon ?? 3), minS = p.min_score ?? 0.1;
  const u = leaderOf(s, L);
  if (!u || i < L) return null;
  const sc = levyArr(s, L, m)[i];
  if (sc == null) return null;
  if (sc < minS || sc <= 0) return 0;
  // flux cumulé récent, réduit par l'écart-type du flux sur la fenêtre de lookback
  const win = u.slice(i - L + 1, i + 1).filter(okNum), mu = win.reduce((a, b) => a + b, 0) / win.length;
  const sd = Math.sqrt(win.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, win.length - 1));
  if (!(sd > 0)) return 0;
  let flow = 0, n = 0;
  for (let k = Math.max(0, i - h + 1); k <= i; k++) if (okNum(u[k])) { flow += u[k] - mu; n++; }
  if (!n) return 0;
  return clip(Math.tanh(flow / (sd * Math.sqrt(n))) * Math.min(1, sc / Math.max(0.05, minS + 0.2)));
}

// Gène MicroPriceSlope : score MPS du carnet (s.mps, labo ou setLiveImbalance en D2). Il faut ≥ 60 % des lookback dernières
// barres renseignées ; aucune doublure (contrairement à levy_leadlag) : sans carnet, pas de signal.
const emaArr = (s, n) => cached(s, `mpsEma${n}`, () => { const a = 2 / (n + 1), out = new Array(s.c.length).fill(null); let e = null;
  for (let i = 0; i < s.c.length; i++) { const v = s.mps?.[i]; if (okNum(v)) e = e == null ? v : e + a * (v - e); out[i] = e; } return out; });
function microSignal(p, s, i) {
  const L = Math.round(p.lookback ?? 72), n = Math.round(p.smooth ?? 3), w = p.slope_weight ?? 0.3, minZ = p.min_z ?? 0.5;
  if (!Array.isArray(s.mps) || i < L) return null;
  const win = s.mps.slice(i - L + 1, i + 1).filter(okNum);
  if (win.length < 0.6 * L || !okNum(s.mps[i])) return null;
  const mu = win.reduce((a, b) => a + b, 0) / win.length, sd = Math.sqrt(win.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, win.length - 1));
  if (!(sd > 0)) return 0;
  const a = 2 / (n + 1), e = emaArr(s, n), sdE = sd * Math.sqrt(a / (2 - a));   // écart-type stationnaire d'une EMA de bruit blanc
  const z = (e[i] - mu) / sdE, dz = e[i - n] == null ? 0 : (e[i] - e[i - n]) / (sdE * Math.SQRT2);
  const raw = (1 - w) * z + w * dz;
  return Math.abs(raw) < minZ ? 0 : clip(Math.tanh(raw / 2));
}

// Gène KalmanRegimeFilter : Kalman vitesse constante sur le log-prix (cote brute pour Polymarket), R = variance glissante des
// rendements (50 barres), q = 10^ratio_log10 · R. vz = vitesse / écart-type glissant de la vitesse ; dz = (prix − niveau) /
// écart-type glissant de cet écart. |vz| ≥ trend_z → tendance (signe de la vitesse) ; sinon retour à la moyenne (−dz).
const kalmanArr = (s, rl, nl) => cached(s, `kal${rl}|${nl}`, () => {
  const z = s.c.map((c) => (isPmSeries(s) ? c : Math.log(c))), sd = retSd(s), first = sd.find((x) => x > 0) ?? null;
  const r = sd.map((x) => (x > 0 ? x * x : first ? first * first : null));
  const k = kalmanCV(z, { ratio: 10 ** rl, r }), dev = z.map((x, i) => (k.level[i] == null ? null : x - k.level[i]));
  const vs = rolling(k.velocity.map((v) => v ?? 0), nl).sd, ds = rolling(dev.map((v) => v ?? 0), nl).sd;
  return { vz: k.velocity.map((v, i) => (i >= nl && vs[i] > 0 && v != null ? v / vs[i] : null)), dz: dev.map((d, i) => (i >= nl && ds[i] > 0 && d != null ? d / ds[i] : null)) };
});
function kalmanSignal(p, s, i) {
  const rl = p.ratio_log10 ?? -3, nl = Math.round(p.noise_lookback ?? 168), tz = p.trend_z ?? 1.5, mw = p.mr_weight ?? 0.5;
  const { vz, dz } = kalmanArr(s, rl, nl);
  if (vz[i] == null || dz[i] == null) return null;
  if (Math.abs(vz[i]) >= tz) return clip(Math.sign(vz[i]) * Math.tanh(Math.abs(vz[i]) / tz));
  return clip(-mw * Math.tanh(dz[i] / 2));
}

/* ---------------- signaux des blocs ---------------- */

const momentumAt = (s, i, L) => { if (i < L || !retSd(s)[i]) return null; const r = isPmSeries(s) ? s.c[i] - s.c[i - L] : Math.log(s.c[i] / s.c[i - L]); return Math.tanh(r / (retSd(s)[i] * Math.sqrt(L))); };
const zAt = (s, i, n) => { const b = bandArr(s, n); return b.sd[i] ? (s.c[i] - b.mean[i]) / b.sd[i] : null; };

// → nombre (−1 à 1), null (historique insuffisant) ; volatility_regime → { gate: 0 | 1 }
export function blockSignal(b, s, i) {
  const p = b.params || {};
  switch (b.type) {
    case "momentum": return momentumAt(s, i, Math.round(p.lookback ?? 20));
    case "rsi": {
      const r = rsiArr(s, Math.round(p.period ?? 14))[i], lo = p.low ?? 30, hi = p.high ?? 70;
      if (r == null) return null;
      return r < lo ? clip(2 * (lo - r) / lo) : r > hi ? clip(-2 * (r - hi) / (100 - hi)) : 0;   // retour à la moyenne
    }
    case "bollinger_zscore": { const z = zAt(s, i, Math.round(p.period ?? 20)); return z == null ? null : clip(-z / (p.z ?? 2)); }
    case "atr_breakout": {
      const n = Math.round(p.period ?? 14), a = atrArr(s, n)[i];
      if (i < n || !a) return null;
      return clip((s.c[i] - s.c[i - n]) / ((p.mult ?? 1.5) * a * Math.sqrt(n)));
    }
    case "volatility_regime": {
      const a = atrArr(s)[i];
      // cote Polymarket : ATR en points de probabilité (une cote à 0,05 n'est pas « 10 fois plus volatile » qu'à 0,5)
      return a == null ? null : { gate: (isPmSeries(s) ? a : a / s.c[i]) <= (p.max_atr_pct ?? 0.05) ? 1 : 0 };
    }
    case "hurst_gate": {   // Hurst glissant (128 rendements) dans [min, max] ; historique insuffisant : fermée
      const Hh = hurstArr(s)[i];
      return Hh == null ? { gate: 0 } : { gate: Hh >= (p.min ?? 0) && Hh <= (p.max ?? 1) ? 1 : 0 };
    }
    case "entropy_gate": {   // température d'information dans [min_temp, max_temp] ; inconnue : fermée
      const T = tempArr(s)[i];
      return T == null ? { gate: 0 } : { gate: T >= (p.min_temp ?? 0) && T <= (p.max_temp ?? 10) ? 1 : 0 };
    }
    case "trap_veto": {   // piège Lotka-Volterra armé (s.trap, posé en D2) : pas d'entrée ; inconnu : ouverte
      const tr = s.trap?.[i];
      return { gate: tr != null && Number.isFinite(tr) && Math.abs(tr) >= (p.threshold ?? 0.6) ? 0 : 1 };
    }
    case "spectral_gate": {   // absorption systémique à la barre i (s.absorption, posée par le labo ou par la D2) ; inconnue : ouverte
      const a = s.absorption?.[i];
      return { gate: a == null || !Number.isFinite(a) || a <= (p.max_absorption ?? 0.72) ? 1 : 0 };
    }
    case "odds_band": {   // porte : cote Polymarket dans [min, max] ; perp : toujours ouverte
      if (!isPmSeries(s)) return { gate: 1 };
      const px = s.c[i];
      return px == null ? null : { gate: px >= (p.min ?? 0.15) && px <= (p.max ?? 0.85) ? 1 : 0 };
    }
    case "levy_leadlag": return levySignal(p, s, i);
    case "micro_price": return microSignal(p, s, i);
    case "kalman_regime": return kalmanSignal(p, s, i);
    case "x_velocity_bias": {
      const v = s.xVel?.[i] ?? 1, bias = s.xBias?.[i] ?? 0, mv = p.min_velocity ?? 2, mb = Math.abs(p.min_bias ?? 0.2);
      return v >= mv && Math.abs(bias) >= mb ? Math.sign(bias) * Math.min(1, v / (2 * mv)) : 0;
    }
    case "polymarket_edge": {
      const m = pmMoveAt(s, i) ?? 0, mm = p.min_move ?? 0.1;
      return Math.abs(m) >= mm ? Math.sign(m) * Math.min(1, Math.abs(m) / (2 * mm)) : 0;
    }
    case "linear_ml_score": {
      const f = { momentum: momentumAt(s, i, 20), rsi: rsiArr(s, 14)[i] == null ? null : (rsiArr(s, 14)[i] - 50) / 50, zscore: zAt(s, i, 20) == null ? null : clip(zAt(s, i, 20) / 3),
        atr_pct: atrArr(s)[i] == null ? null : clip((isPmSeries(s) ? atrArr(s)[i] : atrArr(s)[i] / s.c[i]) / 0.05, 0, 1), funding: clip((s.funding?.[i] ?? 0) / 0.0005), x_bias: s.xBias?.[i] ?? 0,
        x_velocity: clip(((s.xVel?.[i] ?? 1) - 1) / 3), pm_move: clip((pmMoveAt(s, i) ?? 0) / 0.2) };
      let z = p.intercept ?? 0;
      for (let k = 0; k < (p.features || []).length; k++) { const v = f[p.features[k]]; if (v == null) return null; z += (p.coefs[k] ?? 0) * v; }
      return Math.tanh(z);
    }
    default: return null;
  }
}

// Score combiné (−1 à 1) d'un Blueprint sur un ticker à la barre i ; null si aucun bloc n'a assez d'historique.
export function scoreAt(bp, s, i) {
  let num = 0, den = 0, any = false, gate = 1;
  for (const b of bp.blocks) {
    const v = blockSignal(b, s, i);
    if (v && typeof v === "object") { gate *= v.gate; continue; }
    den += Math.abs(b.weight);
    if (v == null) continue;
    any = true; num += b.weight * v;
  }
  return any && den > 0 ? clip(num / den) * gate : null;
}

/* ---------------- carnet de trading ---------------- */

export const newBook = (capital = 10_000) => ({ capital, cash: capital, equity: capital, peak: capital, maxDD: 0, positions: {}, trades: [], curve: [], returns: [], lastT: null });

const allows = (side, dir) => side === "both" || (side === "long" ? dir > 0 : dir < 0);

// prix de sortie : Polymarket → demi-spread (dernier spread connu de la position) ; perp → glissement relatif
const exitPx = (pos, px, cfg) => (pos.pm ? pmExecPx(px, -pos.dir, pos.spr ?? 0) : px * (1 - pos.dir * cfg.slippage));
const feeRate = (pos, cfg) => (pos.pm ? cfg.pmFee ?? 0 : cfg.fee);

// Coûts journalisés sur chaque trade : fees (frais d'entrée + de sortie) et exec (demi-spread Polymarket ou glissement perp,
// à l'entrée + à la sortie, mesuré contre le prix médian). exec absent pour une position ouverte avant ce journal (exec0 inconnu).
const costs = (pos, q, px, exit, fee, feeShare) => ({ fees: fee + feeShare, ...(Number.isFinite(pos.exec0) ? { exec: pos.exec0 * (q / pos.qty) + q * Math.abs(px - exit) } : {}) });

// Règles d'exécution de la cohorte séparée (d2_challengers.mjs) ; les ligues officielles et le labo gardent SIM :
//   - stop franchi entre deux relevés : exécuté au prix observé, jamais au niveau du stop (pas mieux que le marché) ;
//   - valorisation d'une série suspendue au plus prudent (valuePx).
const stopRef = (pos, m, cfg) => (!cfg.causal ? pos.stop : pos.dir > 0 ? Math.min(pos.stop, m) : Math.max(pos.stop, m));

// Règlement d'un marché Polymarket, sur résolution explicite du CLOB seulement (quotes.explicitPayout) : 1 $ ou 0 $ par part,
// sans demi-spread ni frais de sortie. Une seule fois : la position disparaît et le marché reste noté dans book.settled.
// resolutions : { conditionId → pm.fetchResolutionProof }. Sans corps brut dont l'empreinte se vérifie et qui dit lui-même la même
// chose, pas de règlement. Le règlement prend l'heure de lecture effective, jamais une heure antérieure. → nombre de positions réglées.
function revalue(book, pxOf) {
  let eq = book.cash;
  for (const [T, pos] of Object.entries(book.positions)) eq += pos.dir * pos.qty * (pxOf(T, pos) - pos.entry);
  book.equity = eq; book.peak = Math.max(book.peak, eq); book.maxDD = Math.max(book.maxDD, 1 - eq / book.peak);
}
const provenBy = (ev, T, pay) => {
  if (!Number.isFinite(ev?.readAt) || typeof ev.body !== "string" || createHash("sha256").update(ev.body).digest("hex") !== ev.sha256) return false;
  try { return explicitPayout(normalizeResolution(JSON.parse(ev.body)), T) === pay; } catch { return false; }
};
// Résolution d'un marché prouvée par elle-même, qu'une issue soit tenue ou non → gagnant annoncé, ou null.
export function provenWinner(res, cid) {
  const T = `PM:${cid}|${res?.winner?.outcome}`;
  return cidOfKey(T) && explicitPayout(res, T) === 1 && provenBy(res.evidence, T, 1) ? String(res.winner.outcome).toLowerCase() : null;
}
export function settleBook(book, resolutions, t, values = null) {
  let n = 0;
  for (const [T, pos] of Object.entries(book.positions)) {
    const cid = cidOfKey(T), res = resolutions?.[cid], pay = cid ? explicitPayout(res, T) : null, ev = res?.evidence;
    if (pay == null || !provenBy(ev, T, pay)) continue;
    const at = Math.max(t, ev.readAt);
    const gain = pos.dir * pos.qty * (pay - pos.entry), pnl = gain - pos.fee;
    book.cash += gain;
    book.trades.push({ T, side: pos.dir > 0 ? "long" : "short", entry: pos.entry, exit: pay, pnl, ret: pnl / pos.equity0, bars: pos.bars, reason: "résolution", tOpen: pos.t0, tClose: at, fees: pos.fee,
      ...(Number.isFinite(pos.exec0) ? { exec: pos.exec0 } : {}), proof: { source: ev.url, cid, closed: true, winner: res.winner.outcome, token: res.winner.token ?? null, readAt: ev.readAt, sha256: ev.sha256 } });
    (book.settled ??= {})[cid.toLowerCase()] = { t: at, pay };
    delete book.positions[T]; n++;
  }
  if (n) revalue(book, (T, pos) => values?.[T] ?? pos.entry);
  return n;
}
// Prix de valorisation. Cohorte séparée : série suspendue (halt : dernier relevé à 0, à 1 ou ambigu) au plus prudent des deux ;
// sans barre pour ce pas, dernier prix de la série, pas le prix d'entrée.
function valuePx(s, i, pos, cfg) {
  if (!cfg.causal) return s?.c[i] ?? pos.entry;
  const c = s?.c?.[i ?? s.c.length - 1] ?? pos.entry, h = s?.halt?.p;
  return Number.isFinite(h) ? (pos.dir > 0 ? Math.min(c, h) : Math.max(c, h)) : c;
}

function closePos(book, T, pos, px, reason, t, cfg) {
  const exit = exitPx(pos, px, cfg), fee = Math.abs(pos.qty * exit) * feeRate(pos, cfg);
  const pnl = pos.dir * pos.qty * (exit - pos.entry) - fee - pos.fee;
  book.cash += pos.dir * pos.qty * (exit - pos.entry) - fee;
  book.trades.push({ T, side: pos.dir > 0 ? "long" : "short", entry: pos.entry, exit, pnl, ret: pnl / pos.equity0, bars: pos.bars, reason, tOpen: pos.t0, tClose: t, ...costs(pos, pos.qty, px, exit, fee, pos.fee) });
  delete book.positions[T];
}

// Réduction partielle d'une position au prix px (frais et glissement sur la part vendue) ; trade « reduce » journalisé
function reducePos(book, T, pos, newQty, px, reason, t, cfg) {
  const q = pos.qty - newQty;
  if (!(q > 0)) return;
  const exit = exitPx(pos, px, cfg), fee = Math.abs(q * exit) * feeRate(pos, cfg), feeShare = pos.fee * (q / pos.qty);
  const pnl = pos.dir * q * (exit - pos.entry) - fee - feeShare;
  book.cash += pos.dir * q * (exit - pos.entry) - fee;
  book.trades.push({ T, side: pos.dir > 0 ? "long" : "short", entry: pos.entry, exit, pnl, ret: pnl / pos.equity0, bars: pos.bars, reason, tOpen: pos.t0, tClose: t, partial: true, qty: q, ...costs(pos, q, px, exit, fee, feeShare) });
  if (Number.isFinite(pos.exec0)) pos.exec0 *= newQty / pos.qty;
  pos.fee -= feeShare; pos.qty = newQty;
}

// Mise aux plafonds d'un carnet déjà ouvert (positions prises sous d'anciennes règles), au dernier prix :
//   1. chaque position ramenée à maxNotional × capital (réduction partielle) ;
//   2. positions en excès fermées, les plus récentes d'abord : plus de maxPositions, plus de maxSameDirPerClass dans un
//      sens et une classe, ou (stat_arb_leadlag) plus de statArbUnhedged jambes dans un sens sans jambe inverse ;
//   3. exposition brute encore au-dessus de maxGross × capital : toutes les positions réduites au prorata.
// → nombre d'actions effectuées (0 si le carnet respecte déjà les plafonds).
export function enforceCaps(book, bp, market, iOf, t, cfg = SIM) {
  const pxOf = (T, pos) => { const s = market[T], i = typeof iOf === "function" ? iOf(T) : iOf; return s?.c?.[i] ?? pos.entry; };
  const cap = Math.min(book.capital ?? book.equity, book.equity);
  let n = 0;
  for (const [T, pos] of Object.entries(book.positions)) {
    const px = pxOf(T, pos), max = ((isPolymarket(T) ? cfg.pmMaxNotional ?? cfg.maxNotional : cfg.maxNotional) * cap) / px;
    if (pos.qty > max * 1.01) {   // tolérance de 1 % : pas de micro-réductions à chaque variation de l'équité
      reducePos(book, T, pos, max, px, "plafond de taille", t, cfg); n++; }
  }
  // 0. deux issues d'un même marché Polymarket : la plus ancienne est gardée, les autres fermées au dernier prix
  const byMkt = {};
  for (const [K, q] of Object.entries(book.positions)) { const m = pmMarketOf(K); if (m) (byMkt[m] ??= []).push([K, q]); }
  for (const list of Object.values(byMkt)) if (list.length > 1)
    for (const [K, q] of list.sort((a, b) => (a[1].t0 ?? 0) - (b[1].t0 ?? 0)).slice(1)) { closePos(book, K, q, pxOf(K, q), "même marché", t, cfg); n++; }
  const tooMany = () => {
    const open = Object.entries(book.positions);
    if (open.length > (cfg.maxPositions ?? Infinity)) return true;
    for (const [K, q] of open) {
      const cls = assetClass(K), same = open.filter(([X, p]) => p.dir === q.dir && assetClass(X) === cls).length, opp = open.filter(([X, p]) => p.dir === -q.dir && assetClass(X) === cls).length;
      if (same > (cfg.maxSameDirPerClass ?? Infinity) || (bp?.family === "stat_arb_leadlag" && same > (cfg.statArbUnhedged ?? Infinity) && opp === 0)) return [K, q.dir, cls];
    }
    return false;
  };
  for (let guard = 0, v = tooMany(); v && guard < 50; guard++, v = tooMany()) {
    // la plus récente parmi les positions en cause (tout le carnet si c'est le nombre total qui dépasse)
    const cands = Object.entries(book.positions).filter(([K, q]) => v === true || (q.dir === v[1] && assetClass(K) === v[2]));
    const [T, pos] = cands.sort((a, b) => (b[1].t0 ?? 0) - (a[1].t0 ?? 0))[0];
    closePos(book, T, pos, pxOf(T, pos), "plafond de concentration", t, cfg); n++;
  }
  const gross = Object.entries(book.positions).reduce((a, [T, q]) => a + q.qty * pxOf(T, q), 0), maxG = (cfg.maxGross ?? Infinity) * cap;
  if (gross > maxG * 1.01) for (const [T, pos] of Object.entries(book.positions)) { reducePos(book, T, pos, pos.qty * (maxG / gross), pxOf(T, pos), "plafond d'exposition", t, cfg); n++; }
  // valorisation après mise aux plafonds
  let eq = book.cash;
  for (const [T, pos] of Object.entries(book.positions)) eq += pos.dir * pos.qty * (pxOf(T, pos) - pos.entry);
  book.equity = eq; book.peak = Math.max(book.peak, eq); book.maxDD = Math.max(book.maxDD, 1 - eq / book.peak);
  return n;
}

// Avance d'une barre. market : { TICKER: series } ; iOf(T) : indice de la barre courante de ce ticker ; t : horodatage.
// gate(T, dir, s, i) → 0 interdit une nouvelle ouverture (régime macro, regime_agent.mjs) ; les sorties ne sont jamais bloquées.
export function stepBook(book, bp, market, iOf, t, cfg = SIM, gate = null) {
  const ex = bp.exit, en = bp.entry.score_above, start = book.equity, idx = (K) => (typeof iOf === "function" ? iOf(K) : iOf);
  // positions tenues hors de l'univers (issue complémentaire d'un marché Polymarket) : sorties gérées, pas d'ouverture
  const held = Object.keys(book.positions).filter((K) => !bp.universe.includes(K));
  for (const T0 of [...bp.universe, ...held]) {
    let T = T0, s = market[T], i = idx(T);
    if (!s || i == null || i < 1 || !(s.c[i] > 0)) continue;
    const px = s.c[i], hi = s.h?.[i] ?? px, lo = s.l?.[i] ?? px, pos = book.positions[T];
    const score = scoreAt(bp, s, i);
    if (pos) {
      pos.bars++;
      if (pos.pm && (isPmSeries(s) || isPolymarket(T))) pos.spr = pmSpreadAt(s, i, cfg).spread;   // coût de sortie au spread du moment
      const hitStop = pos.dir > 0 ? lo <= pos.stop : hi >= pos.stop, hitTp = pos.tp != null && (pos.dir > 0 ? hi >= pos.tp : lo <= pos.tp);
      // barre réduite à un seul prix observé (live) : aucun prix intermédiaire au stop
      if (hitStop) closePos(book, T, pos, hi === lo ? stopRef(pos, px, cfg) : pos.stop, "stop", t, cfg);
      else if (hitTp) closePos(book, T, pos, pos.tp, "objectif", t, cfg);
      else if (pos.bars >= ex.max_hold_hours) closePos(book, T, pos, px, "durée", t, cfg);
      else if (score != null && score * pos.dir < -en) closePos(book, T, pos, px, "signal contraire", t, cfg);
      continue;   // pas de réouverture sur la barre de sortie
    }
    if (held.includes(T0) || score == null || Math.abs(score) <= en) continue;
    let dir = Math.sign(score);
    if (!allows(bp.side, dir)) continue;
    // Polymarket : jamais de SHORT sur une issue bornée [0, 1] → signal baissier sur « No » = LONG « Yes » (et inversement)
    if (dir < 0 && (isPmSeries(s) || isPolymarket(T))) {
      const C = pmComplement(T);
      if (!C) continue;
      if (!market[C]?.c?.length) market[C] = mirrorSeries(s, T);   // issue complémentaire absente : 1 − p
      T = C; s = market[C]; i = idx(C) ?? i; dir = 1;
      if (book.positions[T]) { book.sameMarket = (book.sameMarket || 0) + 1; continue; }   // déjà tenu : même pari
      if (!(s?.c?.[i] > 0)) continue;
    }
    const px2 = s.c[i], a = atrArr(s, cfg.atrPeriod)[i];
    if (!(a > 0)) continue;
    if (gate && !(gate(T, dir, s, i) > 0)) { book.gated = (book.gated || 0) + 1; continue; }   // famille coupée par le régime
    // plafonds de nombre et de direction (concentration) : refus comptés dans book.capped
    const open = Object.entries(book.positions), cls = assetClass(T), mkt = pmMarketOf(T);
    if (mkt && open.some(([K]) => pmMarketOf(K) === mkt)) { book.sameMarket = (book.sameMarket || 0) + 1; continue; }   // même marché Polymarket déjà tenu
    const same = open.filter(([K, q]) => q.dir === dir && assetClass(K) === cls).length, opp = open.filter(([K, q]) => q.dir === -dir && assetClass(K) === cls).length;
    if (open.length >= (cfg.maxPositions ?? Infinity) || same >= (cfg.maxSameDirPerClass ?? Infinity)
      || (bp.family === "stat_arb_leadlag" && same >= (cfg.statArbUnhedged ?? Infinity) && opp === 0)) { book.capped = (book.capped || 0) + 1; continue; }
    // Polymarket : demi-spread en points de probabilité ; contrat trop mince (spread > pmMaxSpread) → pas d'ouverture
    const pmA = isPmSeries(s) || isPolymarket(T), spr = pmA ? pmSpreadAt(s, i, cfg).spread : null;
    if (pmA && spr > (cfg.pmMaxSpread ?? Infinity)) { book.thin = (book.thin || 0) + 1; continue; }
    const entry = pmA ? pmExecPx(px2, dir, spr) : px2 * (1 + dir * cfg.slippage), cap = Math.min(book.capital ?? book.equity, book.equity);
    // Polymarket : stop en points de probabilité (16 points par défaut), objectif jusqu'aux bornes, pari plafonné à 10 %
    const lv = pmA ? pmStopTp(entry, dir, { atrStop: ex.stop_atr * a, rr: ex.take_profit_atr ? ex.take_profit_atr / ex.stop_atr : null })
      : { stop: entry - dir * ex.stop_atr * a, tp: ex.take_profit_atr ? entry + dir * ex.take_profit_atr * a : null, stopDist: ex.stop_atr * a };
    const stopDist = lv.stopDist;
    if (!(stopDist > 0)) continue;
    const valueOf = ([K, q]) => q.qty * (market[K]?.c?.[idx(K)] ?? q.entry);
    const gross = open.reduce((acc, x) => acc + valueOf(x), 0);
    const room = (cfg.maxGross ?? Infinity) * cap - gross;
    // plafond par thème / sous-jacent (BTC, ETH, Fed…) : paris corrélés et perps du même sous-jacent cumulés
    const theme = themeOf(T, s.title), themeRoom = (cfg.maxTheme ?? Infinity) * cap - open.filter(([K]) => themeOf(K, market[K]?.title) === theme).reduce((acc, x) => acc + valueOf(x), 0);
    if (themeRoom < 0.01 * cap) { book.themeCapped = (book.themeCapped || 0) + 1; continue; }
    // spectral_gate : taille ∝ (1 − absorption), normalisée à 1 pour une absorption de 0,5 (bornée entre 0,3 et 1)
    const spec = bp.blocks.some((b) => b.type === "spectral_gate") ? s.absorption?.[i] : null;
    const sizeMult = spec != null && Number.isFinite(spec) ? Math.min(1, Math.max(0.3, (1 - spec) / 0.5)) : 1;
    const qty = sizeMult * Math.min((cfg.riskPerTrade * book.equity) / stopDist, ((pmA ? cfg.pmMaxNotional ?? cfg.maxNotional : cfg.maxNotional) * cap) / entry, Math.max(0, room) / entry, themeRoom / entry);
    if (!(qty > 0)) continue;
    const fee = qty * entry * (pmA ? cfg.pmFee ?? 0 : cfg.fee);
    book.cash -= fee;
    book.positions[T] = { dir, qty, entry, fee, exec0: qty * Math.abs(entry - px2), stop: lv.stop, tp: lv.tp, bars: 0, t0: t, equity0: book.equity, ...(pmA ? { pm: true, theme, spr } : { theme }), ...(T !== T0 ? { from: T0 } : {}) };
  }
  // valorisation
  let eq = book.cash;
  for (const [T, pos] of Object.entries(book.positions)) { const s = market[T], i = typeof iOf === "function" ? iOf(T) : iOf; eq += pos.dir * pos.qty * (valuePx(s, i, pos, cfg) - pos.entry); }
  book.equity = eq; book.peak = Math.max(book.peak, eq); book.maxDD = Math.max(book.maxDD, 1 - eq / book.peak);
  book.curve.push([t, Math.round(eq * 100) / 100]); book.returns.push([t, start > 0 ? eq / start - 1 : 0]); book.lastT = t;
  if (book.curve.length > cfg.curveMax) { book.curve.splice(0, book.curve.length - cfg.curveMax); book.returns.splice(0, book.returns.length - cfg.curveMax); }
  return book;
}

// Contrôle intrabarre (tick rapide, toutes les 5 à 10 min) : stops et objectifs des positions ouvertes au prix courant,
// sans nouvelle barre ni nouvelle ouverture. marks : { clé → prix } qui déclenchent ; values : derniers prix connus, même
// anciens, pour la seule valorisation des positions restantes. → trades clos.
export function checkStops(book, marks, t, cfg = SIM, values = marks) {
  const out = [];
  for (const [T, pos] of Object.entries(book.positions)) {
    const m = marks?.[T];
    if (!(m > 0)) continue;
    const hitStop = pos.dir > 0 ? m <= pos.stop : m >= pos.stop, hitTp = pos.tp != null && (pos.dir > 0 ? m >= pos.tp : m <= pos.tp);
    if (!hitStop && !hitTp) continue;
    closePos(book, T, pos, hitStop ? stopRef(pos, m, cfg) : pos.tp, hitStop ? "stop" : "objectif", t, cfg);
    out.push(book.trades.at(-1));
  }
  if (out.length) revalue(book, (T, pos) => marks?.[T] ?? values?.[T] ?? pos.entry);
  return out;
}

// Diagnostic d'une stratégie muette : |score| observé sur les dernières barres de chaque actif de son univers.
// → { assets, bars (médiane), scored, maxAbs, p90, nullShare }
export function scoreProfile(bp, market, keys, lastBars = 24) {
  const vals = [], bars = [];
  let nulls = 0, n = 0;
  for (const T of keys) {
    const s = market[T];
    if (!s?.c?.length) continue;
    bars.push(s.c.length);
    for (let i = Math.max(1, s.c.length - lastBars); i < s.c.length; i++) { n++; const v = scoreAt(bp, s, i); if (v == null) nulls++; else vals.push(Math.abs(v)); }
  }
  vals.sort((a, b) => a - b);
  const q = (p) => (vals.length ? vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] : null);
  bars.sort((a, b) => a - b);
  return { assets: bars.length, bars: bars.length ? bars[Math.floor(bars.length / 2)] : 0, scored: vals.length, maxAbs: vals.at(-1) ?? null, p90: q(0.9), nullShare: n ? nulls / n : 1 };
}

export function closeAll(book, market, iOf, t, cfg = SIM) {
  for (const [T, pos] of Object.entries(book.positions)) { const s = market[T], i = typeof iOf === "function" ? iOf(T) : iOf; closePos(book, T, pos, s.c[i], "fin du test", t, cfg); }
  book.equity = book.cash; return book;
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sdOf = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };

// Métriques d'un ensemble de trades (et d'une suite de rendements par barre pour le Sharpe).
export function tradeMetrics(trades, barReturns = [], cfg = SIM) {
  const pnl = trades.map((x) => x.pnl), wins = pnl.filter((x) => x > 0), losses = pnl.filter((x) => x < 0);
  const gl = -losses.reduce((a, b) => a + b, 0), gw = wins.reduce((a, b) => a + b, 0);
  const r = barReturns.filter(Number.isFinite), sd = r.length > 2 ? sdOf(r) : 0;
  return { trades: trades.length, winRate: trades.length ? wins.length / trades.length : null,
    profitFactor: gl > 0 ? gw / gl : gw > 0 ? 99 : null, psr: trades.length >= 3 ? psrOf(trades.map((x) => x.ret)) : null,
    sharpe: sd > 0 ? (mean(r) / sd) * Math.sqrt(cfg.barsPerYear) : null };
}

export function bookMetrics(book, cfg = SIM) {
  return { ...tradeMetrics(book.trades, book.returns.map(([, r]) => r), cfg), maxDrawdown: book.maxDD, equity: book.equity, totalReturn: book.equity / book.capital - 1 };
}

// Métriques institutionnelles façon QuantStats d'un carnet (barres horaires) :
//   sortino  : rendement moyen / écart-type des seuls rendements négatifs (semi-écart, cible 0), annualisé ;
//   calmar   : rendement annualisé / drawdown maximal, seulement à partir de 30 jours de barres (annualiser quelques jours
//              donne des valeurs absurdes) ; avant : recovery = rendement total / drawdown maximal (facteur de récupération) ;
//   expectancy : PnL moyen par trade ($) et en % de l'équité d'entrée ; avgWin / avgLoss / payoff (gain moyen / perte moyenne).
// null quand l'historique ne suffit pas (moins de 3 trades ou de 24 barres).
export function quantStats(book, cfg = SIM) {
  const r = (book?.returns || []).map(([, x]) => x).filter(Number.isFinite), tr = book?.trades || [];
  const down = r.filter((x) => x < 0), dd = Math.sqrt(down.reduce((a, x) => a + x * x, 0) / Math.max(1, r.length));
  const mu = r.length ? r.reduce((a, x) => a + x, 0) / r.length : null;
  const sortino = r.length >= 24 && dd > 0 ? (mu / dd) * Math.sqrt(cfg.barsPerYear) : null;
  const total = book?.capital > 0 ? book.equity / book.capital - 1 : null, years = r.length / cfg.barsPerYear;
  const annual = total != null && years > 0 && total > -1 ? (1 + total) ** (1 / Math.max(years, 1 / 365)) - 1 : null;
  const calmar = r.length >= 720 && annual != null && book.maxDD > 0 ? annual / book.maxDD : null;
  const recovery = total != null && book.maxDD > 0 && tr.length >= 3 ? total / book.maxDD : null;
  const wins = tr.filter((t) => t.pnl > 0), losses = tr.filter((t) => t.pnl < 0);
  const avgWin = wins.length ? wins.reduce((a, t) => a + t.pnl, 0) / wins.length : null, avgLoss = losses.length ? -losses.reduce((a, t) => a + t.pnl, 0) / losses.length : null;
  return { sortino, calmar, recovery, annualReturn: r.length >= 720 ? annual : null,
    expectancy: tr.length >= 3 ? tr.reduce((a, t) => a + t.pnl, 0) / tr.length : null, expectancyPct: tr.length >= 3 ? tr.reduce((a, t) => a + (t.ret ?? 0), 0) / tr.length : null,
    avgWin, avgLoss, payoff: avgWin != null && avgLoss > 0 ? avgWin / avgLoss : null };
}

// Corrélation de deux suites de rendements horodatés [[t, r]…] sur leurs dates communes (null si moins de 10 points).
export function returnCorrelation(a, b) {
  const mb = new Map(b.map(([t, r]) => [t, r])), xs = [], ys = [];
  for (const [t, r] of a) if (mb.has(t)) { xs.push(r); ys.push(mb.get(t)); }
  if (xs.length < 10) return null;
  const mx = mean(xs), my = mean(ys);
  let c = 0, vx = 0, vy = 0;
  for (let k = 0; k < xs.length; k++) { c += (xs[k] - mx) * (ys[k] - my); vx += (xs[k] - mx) ** 2; vy += (ys[k] - my) ** 2; }
  return vx > 0 && vy > 0 ? c / Math.sqrt(vx * vy) : null;
}
