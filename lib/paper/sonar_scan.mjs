// SONAR v2 appliqué aux carnets Polymarket suivis (pm_history.json) : échelles de barrières à un instant donné, audit
// (niveau 1 : paires dominées ; niveau 2 : enveloppe de Kou-Wang), et trajectoire de la pente β̂ des barrières basses par
// filtre OU-Kalman irrégulier. Utilisé à l'identique par le banc hors échantillon (scripts/research_sonar.mjs, instants
// passés) et par le cycle horaire (scripts/paper.mjs → paper/sonar.json, publié). Aucune entrée/sortie ici.
//
// Bitemporalité : à l'instant T, seuls comptent les relevés de cote [t, p] avec t ≤ T (vieux de 2 h au plus), le spread
// spr observé au plus tard à T (2 h au plus ; sans spread, pas de barreau), le cours de la dernière bougie horaire close
// (t + 1 h ≤ T) et la volatilité réalisée sur les 168 bougies closes précédentes.
import { normalizeBarrierLadder, findDominatedBarrierPairs, auditOuterRung, calibrateKou, kouEnvelope, extractHazardProfile, ladderSlope, dimensionlessSlope, updateIrregularOUKalman, YEAR_MS } from "../sonar.mjs";
import { touchSide } from "../barrier_edge.mjs";
import { contractsFromHistory, barsFromSeries, marketTools, lastAt, sprAt } from "../research_data.mjs";

const H = 3600e3;
export const SONAR_CFG = Object.freeze({
  maxSpread: 0.04, quoteMaxAge: 2 * H, sprMaxAge: 2 * H, minHorizon: 6 * H, maxMid: 0.97, minMid: 0.002, feePerLeg: 0,
  // pente β̂ (sans dimension, β·σ·√T) : famille basse la plus proche avec au moins 2 barreaux et 24 h d'échéance restante
  // imputeSpr : spread prêté à un barreau dont aucun spread n'a été relevé (pm_history ne garde spr que depuis le 05/12/2026) ;
  // null = barreau écarté (audit de trading) ; la pente β̂ ne trade pas : spread manquant = 0,01 (75e centile observé)
  imputeSpr: null,
  // synchronisme : une échelle ne garde que les barreaux cotés à moins de syncWindow de son relevé le plus récent (les relevés
  // asynchrones d'une heure de krach fabriquent de fausses paires dominées : 03/12/2026, 09:45 contre 10:10)
  syncWindow: 15 * 60e3,
  beta: { assets: ["BTC", "ETH"], imputeSpr: 0.01, minHorizon: 24 * H, anchorWindow: 72 * H, meanRevPerHour: 0.02, diffVarPerHour: 0.01, gateNIS: 9, zWindow: 72 * H, zMin: 24, zSignal: -1.5, dedupe: 10 * 60e3 },
});

// contexte réutilisable : contrats à barrière (touch_*), bougies, outils de marché
export function sonarContext({ pmHistory, pmMarkets, series, contracts = null, bars = null, tools = null }) {
  const B = bars ?? barsFromSeries(series || {}), T = tools ?? marketTools(B);
  const all = contracts ?? contractsFromHistory(pmHistory, pmMarkets || {});
  return { bars: B, tools: T, contracts: all.filter((c) => c.bar?.kind?.startsWith("touch") && c.end && B[c.bar.asset]) };
}

/** Échelles actives à l'instant T : familles (actif, côté, échéance) d'au moins minRungs barreaux cotés avec un spread. */
export function laddersAt(ctx, T, { cfg = SONAR_CFG, minRungs = 2, maxSpread = cfg.maxSpread, imputeSpr = cfg.imputeSpr } = {}) {
  const fam = new Map();
  for (const c of ctx.contracts) {
    if (!(c.end - T >= cfg.minHorizon)) continue;
    const q = lastAt(c.pts, T); if (!q || T - q[0] > cfg.quoteMaxAge || c.ambiguous?.some((t) => t <= T && t > q[0])) continue;   // deux prix au dernier instant : pas de repli
    if (!(q[1] >= cfg.minMid && q[1] <= cfg.maxMid)) continue;                    // ≥ 0,97 : barrière sans doute déjà touchée
    const seen = sprAt(c, T, cfg.sprMaxAge), spr = seen ?? imputeSpr; if (spr == null || spr > maxSpread) continue;
    const S = ctx.tools.spotAt(c.bar.asset, T); if (!S) continue;
    const side = touchSide(c.bar.kind, c.bar.level, S) === "touch_down" ? "lower" : "upper";
    const key = `${c.bar.asset}|${side}|${c.end}`;
    if (!fam.has(key)) fam.set(key, { key, asset: c.bar.asset, side, end: c.end, spot: S, raw: [] });
    fam.get(key).raw.push({ id: c.cid, barrier: c.bar.level, mid: q[1], spr, imputed: seen == null, title: c.title, qt: q[0] });
  }
  const out = [];
  for (const f of fam.values()) {
    const latest = Math.max(...f.raw.map((r) => r.qt));
    const rungs = normalizeBarrierLadder(f.spot, f.raw.filter((r) => latest - r.qt <= cfg.syncWindow), f.side);
    // un seul barreau par seuil (deux marchés au même seuil : le plus serré)
    const uniq = []; for (const r of rungs) { const k = uniq.findIndex((u) => u.barrier === r.barrier); if (k < 0) uniq.push(r); else if (r.spr < uniq[k].spr) uniq[k] = r; }
    if (uniq.length < minRungs) continue;
    const sigma = ctx.tools.sigmaAt(f.asset, T);
    out.push({ key: f.key, asset: f.asset, side: f.side, end: f.end, T: (f.end - T) / YEAR_MS, spot: f.spot, sigma, rungs: uniq.map((r) => { const x = f.raw.find((y) => y.id === r.id); return { ...r, title: x?.title, imputed: !!x?.imputed }; }) });
  }
  return out.sort((a, b) => a.asset.localeCompare(b.asset) || a.side.localeCompare(b.side) || a.end - b.end);
}

/**
 * Trajectoire β̂ d'un actif : à chaque relevé de cote (temps irréguliers), pente sans dimension de la famille basse la plus
 * proche, filtrée (OU-Kalman, rejet NIS à double confirmation). Changement de famille (roll) : filtre réinitialisé.
 * z : écart de β̂ à sa moyenne glissante (zWindow) en écarts-types, dès zMin points.
 */
export function betaTrack(ctx, asset, { from = -Infinity, to = Infinity, cfg = SONAR_CFG } = {}) {
  const B = cfg.beta;
  const times = [...new Set(ctx.contracts.filter((c) => c.bar.asset === asset).flatMap((c) => c.pts.map((p) => p[0])).filter((t) => t >= from && t <= to))].sort((a, b) => a - b);
  const pts = []; let st = null, fam = null, lastT = -Infinity;
  for (const t of times) {
    if (t - lastT < B.dedupe) continue;
    const ladders = laddersAt(ctx, t, { cfg, imputeSpr: B.imputeSpr }).filter((l) => l.asset === asset && l.side === "lower" && l.end - t >= B.minHorizon && l.sigma > 0);
    const L = ladders.sort((a, b) => a.end - b.end)[0]; if (!L) continue;
    const s = ladderSlope(extractHazardProfile(L.rungs)); if (!s) continue;
    lastT = t;
    const k = dimensionlessSlope(1, L.sigma, L.T), obs = s.slope * k, obsVar = s.obsVar * k * k;
    const roll = fam !== null && fam !== L.key; if (roll) st = null; fam = L.key;
    const anchorPts = pts.filter((p) => p.fam === L.key && t - p.t <= B.anchorWindow).map((p) => p.obs);
    const anchorBeta = anchorPts.length >= 6 ? median(anchorPts) : obs;
    st = updateIrregularOUKalman(st, { ts: t, obsSlope: obs, obsVar, anchorBeta, meanRevPerHour: B.meanRevPerHour, diffVarPerHour: B.diffVarPerHour, gateNIS: B.gateNIS, floor: 0.01 });
    const win = pts.filter((p) => p.fam === L.key && t - p.t <= B.zWindow).map((p) => p.beta);
    const z = win.length >= B.zMin ? (st.beta - mean(win)) / (sd(win) || Infinity) : null;
    pts.push({ t, fam: L.key, end: L.end, rungs: L.rungs.length, obs, obsVar, beta: st.beta, P: st.P, nis: st.nis, gated: st.outlierGated, shift: st.confirmedShift ? st.shiftDir : 0, roll, z });
  }
  return pts;
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

/** Publication horaire (paper/sonar.json) : échelles actives, paires dominées, enveloppe de Kou-Wang, trajectoires β̂. */
export function sonarScan({ pmHistory, pmMarkets, series, now = Date.now(), cfg = SONAR_CFG, trackDays = 14 }) {
  const ctx = sonarContext({ pmHistory, pmMarkets, series });
  const ladders = laddersAt(ctx, now, { cfg }).map((L) => {
    const pairs = findDominatedBarrierPairs(L.rungs, { maxSpread: cfg.maxSpread, feePerLeg: cfg.feePerLeg, minFloorProfit: 0 });
    let envelope = null, kou = null, audit = null;
    if (L.sigma > 0) {
      const cal = calibrateKou(L.rungs, { T: L.T, sigma: L.sigma, side: L.side });
      const xMax = 1.15 * L.rungs.at(-1).x, xs = Array.from({ length: 16 }, (_, i) => (xMax * (i + 1)) / 16);
      envelope = kouEnvelope(cal, xs, L.T, L.side).map((e) => ({ x: r4(e.x), lo: r4(e.lo), mid: r4(e.mid), hi: r4(e.hi) }));
      kou = { lambda: r4(cal.best.params.lambda), eta: r4(cal.best.params.eta), sigma: r4(cal.best.params.sigma), exactFit: cal.exactFit, admissible: cal.admissible.length };
      const a = L.rungs.length >= 3 ? auditOuterRung(L.rungs, { T: L.T, sigma: L.sigma, side: L.side, feePerLeg: cfg.feePerLeg, maxSpread: cfg.maxSpread }) : null;
      if (a) audit = { barrier: a.outer.barrier, bid: r4(a.outer.bid), qKou: r4(a.qKou), qKouHi: r4(a.qKouHi), qGbm: r4(a.qGbm), edge: r4(a.edge), threshold: r4(a.threshold), signal: a.signal, reason: a.reason };
    }
    return { asset: L.asset, side: L.side, end: new Date(L.end).toISOString(), days: r4(L.T * 365), spot: L.spot, sigma: r4(L.sigma),
      rungs: L.rungs.map((r) => ({ barrier: r.barrier, x: r4(r.x), mid: r4(r.mid), bid: r4(r.bid), ask: r4(r.ask), spr: r4(r.spr), H: r4(r.H), title: r.title, cid: r.id })),
      pairs, kou, envelope, audit };
  });
  const beta = {};
  for (const a of cfg.beta.assets) {
    const track = betaTrack(ctx, a, { from: now - trackDays * 86400e3, to: now, cfg });
    beta[a] = { points: track.map((p) => [p.t, r4(p.beta), r4(p.z), p.gated ? 1 : 0, p.shift, p.roll ? 1 : 0]),
      shifts: track.filter((p) => p.shift).map((p) => ({ t: new Date(p.t).toISOString(), dir: p.shift, beta: r4(p.beta), z: r4(p.z), nis: r4(p.nis), rungs: p.rungs })) };
  }
  return { at: new Date(now).toISOString(), version: 1,
    model: "SONAR v2 · inclusion d'événements · Kou-Wang à échéance fixe (Gaver-Stehfest), σ réalisée 168 h, dérive martingale · β̂ = pente de −ln q × σ√T, OU-Kalman irrégulier, NIS 9 à double confirmation",
    columns: { points: ["t", "beta", "z", "gated", "shift", "roll"] }, cfg: { maxSpread: cfg.maxSpread, gateNIS: cfg.beta.gateNIS },
    ladders, beta, stats: { ladders: ladders.length, rungs: ladders.reduce((a, l) => a + l.rungs.length, 0), pairs: ladders.reduce((a, l) => a + l.pairs.length, 0), outerSignals: ladders.filter((l) => l.audit?.signal).length } };
}
