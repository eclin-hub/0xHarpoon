// Project Dionysos · Horloge thermodynamique et détecteur de transition de phase (JS pur, sans dépendance).
//
// 1. Production d'information (bits par barre horaire), par actif :
//      I_t = log₂(1 + z_r²) + ½·log₂(1 + z_oi²) + ½·log₂(1 + z_pm²)
//    z_r : rendement horaire normalisé par l'écart-type glissant de 168 h ; z_oi : variation d'open interest normalisée
//    (ecology_state.json, quand l'historique existe) ; z_pm : saut horaire des cotes Polymarket liées à l'actif (moyenne
//    des |Δp| des marchés à seuil, cross_venue.mjs), normalisé. log₂(1 + z²) est une surprise robuste aux queues épaisses :
//    ≈ 0,5 bit pour une barre ordinaire, 3 à 5 bits pour un choc de 3 à 5 σ.
//    Température = information moyenne des 6 dernières heures / information moyenne des 168 dernières heures :
//      < 0,6 FROZEN · < 0,85 COLD · ≤ 1,3 WARM · ≤ 1,8 HOT · > 1,8 CRITICAL_SURGE.
//    Temps intrinsèque τ₂₄ = information des 24 dernières heures / information moyenne par heure : le nombre d'« heures
//    d'information » réellement écoulées pendant les 24 heures d'horloge (un dimanche plat : 8 à 12 ; un krach CPI : 60+).
//    Échelle de lookback recommandée = clamp(1 / température, 0,35, 1) en CRITICAL_SURGE (fenêtres contractées).
//    Entropie de Shannon des signes et amplitudes (8 classes de z) sur 24 h, normalisée : 1 = imprévisible.
// 2. Exposant de Hurst glissant, analyse R/S corrigée d'Anis-Lloyd-Peters :
//      H = 0,5 + pente de (log(R/S)_n − log E[R/S]_n) contre log n, n ∈ {8, 16, 32, 64} sur 256 rendements.
//    E[R/S]_n (Anis-Lloyd, correction de Peters) retire le biais des petits échantillons : une marche aléatoire donne
//    H ≈ 0,5 au lieu de ≈ 0,55 à 0,6 avec le R/S brut.
//      H < 0,42 CRISTALLIN (anti-persistant) · 0,42 – 0,58 BRUIT (marche aléatoire) · 0,58 – 0,62 TRANSITION ·
//      > 0,62 BALISTIQUE (persistant).
const H_MS = 3600e3, LN2 = Math.LN2;
export const THERMO_CFG = Object.freeze({ base: 168, recent: 6, tau: 24, hurstN: 256, hurstScales: [8, 16, 32, 64],
  temp: { frozen: 0.6, cold: 0.85, hot: 1.3, critical: 1.8 }, hurst: { crystal: 0.42, noise: 0.58, ballistic: 0.62 } });
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : null; };
const bits = (z) => Math.log(1 + z * z) / LN2;

/* ---------------- exposant de Hurst (R/S corrigé) ---------------- */
// espérance de R/S pour un bruit blanc de taille n (Anis-Lloyd 1976, correction de Peters 1994)
export function expectedRS(n) {
  let s = 0;
  for (let i = 1; i < n; i++) s += Math.sqrt((n - i) / i);
  const g = n <= 340 ? (gammaRatio(n)) : 1 / Math.sqrt(n * Math.PI / 2);
  return ((n - 0.5) / n) * g * s;
}
// Γ((n−1)/2) / (√π · Γ(n/2)) par log-gamma (Lanczos)
function lgamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp); let ser = 1.000000000190015;
  for (const k of c) ser += k / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
const gammaRatio = (n) => Math.exp(lgamma((n - 1) / 2) - lgamma(n / 2)) / Math.sqrt(Math.PI);
function rsOf(x) {
  const m = mean(x); let cum = 0, mx = -Infinity, mn = Infinity;
  for (const v of x) { cum += v - m; if (cum > mx) mx = cum; if (cum < mn) mn = cum; }
  const s = Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / x.length);
  return s > 0 ? (mx - mn) / s : null;
}
// rets : rendements (incréments) ; → H ou null (moins de 2 × la plus grande échelle)
export function hurstRS(rets, scales = THERMO_CFG.hurstScales) {
  const xs = [], ys = [];
  for (const n of scales) {
    const k = Math.floor(rets.length / n);
    if (k < 2) continue;
    const vals = [];
    for (let j = 0; j < k; j++) { const v = rsOf(rets.slice(j * n, (j + 1) * n)); if (v) vals.push(v); }
    if (!vals.length) continue;
    xs.push(Math.log(n)); ys.push(Math.log(mean(vals)) - Math.log(expectedRS(n)));
  }
  if (xs.length < 3) return null;
  const mx = mean(xs), my = mean(ys);
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return Math.max(0, Math.min(1, 0.5 + slope));
}
export function hurstPhase(H, cfg = THERMO_CFG) {
  if (H == null) return null;
  return H < cfg.hurst.crystal ? "CRYSTALLINE" : H <= cfg.hurst.noise ? "NOISE" : H <= cfg.hurst.ballistic ? "TRANSITION" : "BALLISTIC";
}
export function temperatureClass(T, cfg = THERMO_CFG) {
  if (T == null) return null;
  return T < cfg.temp.frozen ? "FROZEN" : T < cfg.temp.cold ? "COLD" : T <= cfg.temp.hot ? "WARM" : T <= cfg.temp.critical ? "HOT" : "CRITICAL_SURGE";
}

/* ---------------- production d'information ---------------- */
const logRets = (c) => c.map((x, i) => (i && c[i - 1] > 0 && x > 0 ? Math.log(x / c[i - 1]) : 0)).slice(1);
// normalisation glissante : z_t = x_t / écart-type des `win` valeurs précédentes (≥ 24)
function rollingZ(xs, win) {
  const out = [];
  for (let i = 0; i < xs.length; i++) { const w = xs.slice(Math.max(0, i - win), i); const s = w.length >= 24 ? sd(w) : null; out.push(s ? xs[i] / s : null); }
  return out;
}
function shannonNorm(zs) {
  const edges = [-2, -1, -0.5, 0, 0.5, 1, 2], cnt = Array(8).fill(0);
  for (const z of zs) cnt[edges.findIndex((e) => z < e) === -1 ? 7 : edges.findIndex((e) => z < e)]++;
  const n = zs.length; if (!n) return null;
  return -cnt.reduce((a, c) => a + (c ? (c / n) * Math.log(c / n) : 0), 0) / Math.log(8);
}

// s : série horaire { t, c } ; extra : { oi: [[t, oi]], pm: [[t, |Δp| moyen]] } facultatifs → état thermodynamique
export function thermoState(s, { oi = null, pm = null, cfg = THERMO_CFG } = {}) {
  if (!s?.c?.length || s.c.length < cfg.base / 2) return null;
  const c = s.c.slice(-(cfg.base * 2 + 1)), t = s.t.slice(-(cfg.base * 2 + 1)), r = logRets(c), tr = t.slice(1);
  const zr = rollingZ(r, cfg.base);
  // séries annexes alignées à l'heure (absentes : contribution nulle)
  const at = (pts) => { if (!pts?.length) return null; const m = new Map(pts.map(([x, v]) => [Math.floor(x / H_MS), v])); return tr.map((x) => m.get(Math.floor(x / H_MS)) ?? null); };
  const oiA = at(oi), pmA = at(pm);
  const dOi = oiA ? oiA.map((v, i) => (i && v > 0 && oiA[i - 1] > 0 ? Math.log(v / oiA[i - 1]) : null)) : null;
  const zOi = dOi ? rollingZ(dOi.map((x) => x ?? 0), cfg.base).map((z, i) => (dOi[i] == null ? null : z)) : null;
  const zPm = pmA ? rollingZ(pmA.map((x) => x ?? 0), cfg.base).map((z, i) => (pmA[i] == null ? null : z)) : null;
  const info = zr.map((z, i) => (z == null ? null : bits(z) + (zOi?.[i] != null ? 0.5 * bits(zOi[i]) : 0) + (zPm?.[i] != null ? 0.5 * bits(zPm[i]) : 0)));
  const valid = info.filter((x) => x != null);
  if (valid.length < cfg.recent + 24) return null;
  const base = mean(valid.slice(-cfg.base)), recent = mean(valid.slice(-cfg.recent)), last24 = valid.slice(-cfg.tau);
  const T = base > 0 ? recent / base : null;
  const H = hurstRS(r.slice(-cfg.hurstN));
  const temperature = temperatureClass(T, cfg);
  return { temperature, T: r4(T), bitsPerHour: r4(recent), baseline: r4(base), tau24: r4(base > 0 ? last24.reduce((a, b) => a + b, 0) / base : null),
    lookbackScale: temperature === "CRITICAL_SURGE" ? r4(Math.min(1, Math.max(0.35, 1 / T))) : 1,
    shannon24: r4(shannonNorm(zr.slice(-cfg.tau).filter((z) => z != null))), hurst: r4(H), phase: hurstPhase(H, cfg),
    inputs: { oi: !!zOi, pm: !!zPm }, frozenMomentum: temperature === "FROZEN" || temperature === "COLD" };
}

// Tous les actifs suivis : series (league_market.json) ; oiHist : { coin → [[t, oi]] } ; pmJumps : { asset → [[t, |Δp|]] }
export function thermoMap(series, { keys = null, oiHist = {}, pmJumps = {}, cfg = THERMO_CFG } = {}) {
  const out = {};
  for (const k of keys ?? Object.keys(series).filter((x) => !/^PM:/.test(x))) {
    const st = thermoState(series[k], { oi: oiHist[k] ?? null, pm: pmJumps[k] ?? null, cfg });
    if (st) out[k] = st;
  }
  return out;
}

// sauts horaires des cotes Polymarket liées à chaque actif (marchés à seuil lus par cross_venue) : moyenne des |Δp|
export function pmJumpSeries(scan, pmHistory) {
  const by = {};
  for (const a of scan?.markets || []) {
    const e = pmHistory?.pm?.[`${a.cid}|Yes`] ?? pmHistory?.pm?.[`${a.cid}|No`];
    const pts = (e?.pts || []).filter(([, p]) => p > 0 && p < 1);   // une frontière (0, 1) ou un relevé ambigu (null) n'est pas un saut
    for (let i = 1; i < pts.length; i++) { const h = Math.floor(pts[i][0] / H_MS); ((by[a.asset] ??= new Map()).get(h) ?? (by[a.asset].set(h, []), by[a.asset].get(h))).push(Math.abs(pts[i][1] - pts[i - 1][1])); }
  }
  return Object.fromEntries(Object.entries(by).map(([k, m]) => [k, [...m.entries()].sort((a, b) => a[0] - b[0]).map(([h, v]) => [h * H_MS, mean(v)])]));
}

/* ---------------- règles de décision du livre Paper ---------------- */
// NOISE (marche aléatoire) : conviction minimale + 8 ; BALLISTIC : pas d'ouverture contre la tendance 7 jours.
export const PHASE_RULES = Object.freeze({ noiseConvictionBump: 8 });
export function thermoVeto(decisions, dossier, thermo, { minConviction = 60, rules = PHASE_RULES, keyOf = (c) => c } = {}) {
  const out = [], vetoed = [];
  for (const d of decisions) {
    const c = d.action === "OPEN" ? dossier.candidates.find((x) => x.id === d.id) : null;
    const st = c && c.venue === "hl" && c.type !== "pair" && c.coin ? thermo?.[keyOf(c.coin)] : null;
    if (!st) { out.push(d); continue; }
    const need = minConviction + rules.noiseConvictionBump;
    if (st.phase === "NOISE" && (d.conviction ?? 0) < need) { vetoed.push({ id: d.id, reason: `Dionysos : marche aléatoire (H = ${st.hurst}), conviction ${d.conviction} < ${need}` }); continue; }
    const trend = c.metrics?.trend_7d;
    if (st.phase === "BALLISTIC" && trend != null && Math.abs(trend) >= 0.01 && Math.sign(trend) !== (c.side === "long" ? 1 : -1)) {
      vetoed.push({ id: d.id, reason: `Dionysos : régime balistique (H = ${st.hurst}), pas de pari contre la tendance 7 j (${(trend * 100).toFixed(1)} %)` }); continue;
    }
    out.push(d);
  }
  return { decisions: out, vetoed };
}
