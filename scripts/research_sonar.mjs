// Banc SONAR v2 · trois mesures hors échantillon sur les données réelles de la branche state (lecture seule).
//   node scripts/research_sonar.mjs                 lit origin/state (git show)
//   node scripts/research_sonar.mjs --data=<dir>    lit un dossier ayant la structure de state (paper/…)
//   … --out=<fichier.json>                          rapport complet ; sinon tableau seul sur la sortie standard
//
//   1. paires dominées (niveau 1, findDominatedBarrierPairs) : fréquence, plancher, capacité, nettes de spr et de frais ;
//   2. Kou-Wang contre le barreau externe : erreur de prix hors calibration, et vente du barreau externe (achat du Non)
//      quand bid_ext − q_Kou,haut > 2·(spr/2 + frais), comparée à la même vente sans filtre ;
//   3. pouvoir prédictif de β̂ (OU-Kalman) : z de β̂ qui passe sous −1,5 sur les barrières basses BTC / ETH alors que le
//      funding perp est neutre, puis rendements et volatilité réalisée Hyperliquid à 4 h, 24 h et 48 h.
// Règles : celles de research_alpha_scan.mjs (lib/research_data.mjs) — instants horaires, relevés connus à leur horodatage,
// bougies à leur clôture, résolutions à l'échéance ; découpage chronologique 60 / 40 ; aucun paramètre ajusté sur la période
// hors échantillon (seuils fixés à l'avance : θ = −1,5, porte NIS 9, seuil 2·(spr/2 + frais)) ; 35 graines = 35 bootstraps
// par blocs journaliers des trades hors échantillon.
import { writeFileSync } from "node:fs";
import { findDominatedBarrierPairs, pairPayoff, auditOuterRung } from "../lib/sonar.mjs";
import { profitFactor, psr, maxDrawdown } from "../lib/barrier_edge.mjs";
import { loadStateFiles, prepareResearchData, lastAt, sprAt, lastSpr } from "../lib/research_data.mjs";
import { sonarContext, laddersAt, betaTrack, SONAR_CFG } from "../lib/paper/sonar_scan.mjs";
import { SIM } from "../lib/paper/blueprint_eval.mjs";

const H = 3600e3, DAY = 86400e3;
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DATA = arg("data"), OUT = arg("out"), REF = arg("ref") || "origin/state";
const SPLIT = 0.6, STAKE = 100, PM_FEE = SIM.pmFee ?? 0, PM_MAX = SIM.pmMaxSpread, PERP_RT = 2 * (SIM.fee + SIM.slippage), HORIZON = 24 * H;
const FEE_STRESS = 0.002;   // frais par jambe de la version de travail (sensibilité ; SIM.pmFee = 0)
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : null; };
const r4 = (x) => (x == null || !Number.isFinite(x) ? x ?? null : Math.round(x * 1e4) / 1e4);
const iso = (t) => new Date(t).toISOString().slice(0, 16);
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const t0Run = Date.now();

/* ---------- données ---------- */
const RAW = loadStateFiles({ data: DATA, ref: REF });
const DS = prepareResearchData(RAW);
const ctx = sonarContext({ contracts: DS.contracts, bars: DS.bars, tools: DS });
const byCid = new Map(DS.contracts.map((c) => [c.cid, c]));
const start = Math.ceil(DS.pmStart / H) * H + 30 * 60e3, end = DS.pmEnd;
const hours = []; for (let T = start; T <= end; T += H) hours.push(T);
const CUT = DS.pmStart + SPLIT * (DS.pmEnd - DS.pmStart);
const days = (end - start) / DAY, daysOos = (end - CUT) / DAY;

/* ---------- outils ---------- */
function summarize(trades, d = null) {
  const r = trades.map((t) => t.ret), pnl = r.map((x) => x * STAKE), pf = profitFactor(pnl);
  return { n: trades.length, meanRet: r4(mean(r)), netUsd: r4(pnl.reduce((a, b) => a + b, 0)), pf: pf === Infinity ? "∞" : r4(pf), psr: r4(psr(r)), maxDDUsd: r4(maxDrawdown(pnl)),
    winRate: r4(trades.length ? trades.filter((t) => t.ret > 0).length / trades.length : null), perDay: d ? r4(trades.length / d) : null };
}
function seeds35(trades) {
  if (trades.length < 5) return { seeds: 35, pfAbove1: null, medianPF: null, note: "moins de 5 trades : bootstrap non significatif" };
  const byDay = new Map(); for (const t of trades) { const d = Math.floor(t.t / DAY); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t); }
  const dd = [...byDay.values()], pfs = [];
  for (let s = 1; s <= 35; s++) { const u = rng(s), pick = []; for (let k = 0; k < dd.length; k++) pick.push(...dd[Math.floor(u() * dd.length)]); pfs.push(profitFactor(pick.map((t) => t.ret)) ?? 0); }
  const sorted = pfs.map((x) => (Number.isFinite(x) ? x : 99)).sort((a, b) => a - b);
  return { seeds: 35, pfAbove1: r4(pfs.filter((x) => x > 1).length / 35), medianPF: r4(sorted[17]) };
}
// PROMOUVOIR EN D1 : n ≥ 30, PF ≥ 1,15, PSR ≥ 0,9, PF > 1 sur ≥ 80 % des 35 graines ; THERMOMÈTRE UNIQUEMENT : mesure fiable
// mais pas de trade rentable (n ≥ 30 et PF ≤ 1, ou opportunités trop rares pour une capacité) ; sinon EN OBSERVATION
function verdict(s, b, { minN = 30, rare = false } = {}) {
  const pf = s.pf === "∞" ? Infinity : s.pf ?? 0;
  if (s.n >= minN && pf >= 1.15 && (s.psr ?? 0) >= 0.9 && (b?.pfAbove1 ?? 0) >= 0.8) return "PROMOUVOIR EN D1";
  if (rare || (s.n >= minN && pf <= 1)) return "THERMOMÈTRE UNIQUEMENT";
  return "EN OBSERVATION";
}
// moyenne et IC 95 % par bootstrap en grappes (une grappe = une famille : le même chemin du sous-jacent)
function clusterCI(trades, key = (t) => t.family, B = 2000) {
  if (trades.length < 3) return null;
  const g = new Map(); for (const t of trades) { const k = key(t); if (!g.has(k)) g.set(k, []); g.get(k).push(t.ret); }
  const groups = [...g.values()], u = rng(99), ms = [];
  for (let b = 0; b < B; b++) { const pick = []; for (let k = 0; k < groups.length; k++) pick.push(...groups[Math.floor(u() * groups.length)]); ms.push(mean(pick)); }
  ms.sort((a, b) => a - b);
  return { clusters: groups.length, mean: r4(mean(trades.map((t) => t.ret))), lo: r4(ms[Math.floor(0.025 * B)]), hi: r4(ms[Math.floor(0.975 * B)]) };
}
// taille d'échantillon pour exclure 0 à 95 % (unilatéral) si le rendement moyen vrai valait la moyenne observée
const nNeeded = (r) => { const m = mean(r), s = sd(r); return m > 0 && s > 0 ? Math.ceil((1.645 * s / m) ** 2) : null; };
// cote exécutable d'un contrat à T (Oui) : bid / ask à partir du dernier relevé et du dernier spread connus
function execAt(c, T) {
  const q = lastAt(c.pts, T); if (!q || T - q[0] > 3 * H) return null;
  const spr = lastSpr(c, T) ?? PM_MAX;
  return { bid: Math.max(0.001, q[1] - spr / 2), ask: Math.min(0.999, q[1] + spr / 2) };
}
// valeur de sortie du Non : résolution si l'échéance tombe dans l'horizon et qu'elle est connue, sinon bid du Non à T + 24 h
function exitNo(c, T) {
  const tEnd = Math.min(c.end, T + HORIZON);
  if (c.end <= T + HORIZON) return c.res?.y != null ? { v: 1 - c.res.y, at: c.end, how: "résolution" } : null;
  const e = execAt(c, tEnd); return e ? { v: 1 - e.ask, at: tEnd, how: "cote 24 h" } : null;
}

/* =====================================================================================================================
   1 · paires dominées (inclusion d'événements)
   ===================================================================================================================== */
function runPairs({ imputeSpr = null } = {}) {
  const famHours = new Map(), hits = { fee0: [], feeStress: [] };
  for (const T of hours) for (const L of laddersAt(ctx, T, { minRungs: 2, imputeSpr })) {
    famHours.set(L.key + "|" + T, L);
    for (const [k, fee] of [["fee0", PM_FEE], ["feeStress", FEE_STRESS]]) for (const p of findDominatedBarrierPairs(L.rungs, { maxSpread: PM_MAX, feePerLeg: fee, minFloorProfit: 0 })) hits[k].push({ ...p, T, family: L.key });
  }
  const distinct = (list) => { const m = new Map(); for (const p of list) { const k = p.innerId + "|" + p.outerId; if (!m.has(k) || p.guaranteedFloorProfit > m.get(k).guaranteedFloorProfit) m.set(k, p); } return [...m.values()]; };
  const realize = (p) => { const a = byCid.get(p.innerId), b = byCid.get(p.outerId); if (a?.res?.y == null || b?.res?.y == null) return null;
    return pairPayoff({ innerHit: a.res.y === 1, outerHit: b.res.y === 1 }) - p.entryCost; };
  const block = (list) => { const d = distinct(list), real = d.map(realize).filter((x) => x != null);
    return { familyHoursWithPair: new Set(list.map((p) => p.family + "|" + p.T)).size, distinctPairs: d.length, distinctPairsOos: d.filter((p) => p.T >= CUT).length,
      meanFloor: r4(mean(d.map((p) => p.guaranteedFloorProfit))), maxFloor: r4(Math.max(0, ...d.map((p) => p.guaranteedFloorProfit))),
      resolvedPairs: real.length, realizedPnlPerShare: r4(mean(real)), opportunitiesPerDay: r4(d.length / days),
      examples: d.slice(0, 5).map((p) => ({ t: iso(p.T), family: p.family, inner: p.innerBarrier, outer: p.outerBarrier, entryCost: p.entryCost, floor: p.guaranteedFloorProfit })) }; };
  const fh = famHours.size, fee0 = block(hits.fee0), stress = block(hits.feeStress);
  const trades = distinct(hits.fee0).map((p) => ({ t: p.T, ret: p.guaranteedFloorProfit / p.entryCost, family: p.family }));
  const S = summarize(trades.filter((t) => t.t >= CUT), daysOos);
  return { measure: "1 · paires dominées (niveau 1, sans modèle)", spread: imputeSpr == null ? "observé seulement" : `observé, sinon ${imputeSpr} (plafond)`, familyHours: fh, families: new Set([...famHours.values()].map((l) => l.key)).size,
    rate: r4(fee0.familyHoursWithPair / Math.max(1, fh)), feePerLeg: { [PM_FEE]: fee0, [FEE_STRESS]: stress },
    oos: S, capacity: { usdPerDay: r4(fee0.opportunitiesPerDay * STAKE), note: "pm_history n'a pas de profondeur L2 : borne indicative = paires distinctes par jour × ticket de 100 $ ; le plancher est garanti, la taille ne l'est pas" },
    verdict: verdict(S, null, { rare: fee0.opportunitiesPerDay < 1 }) };
}

/* =====================================================================================================================
   2 · Kou-Wang contre le barreau externe
   ===================================================================================================================== */
function runKou({ imputeSpr = null } = {}) {
  const obs = [], first = new Map(), sig = new Map(), sigGbm = new Map(), sigStress = new Map(), warm = new Map();
  for (const T of hours) for (const L of laddersAt(ctx, T, { minRungs: 3, imputeSpr })) {
    if (!(L.sigma > 0)) continue;
    const a = auditOuterRung(L.rungs, { T: L.T, sigma: L.sigma, side: L.side, feePerLeg: PM_FEE, maxSpread: PM_MAX, warm: warm.get(L.key) });
    if (!a) continue;
    warm.set(L.key, a.params);
    const o = { T, family: L.key, cid: a.outer.id, side: L.side, mid: a.outer.mid, bid: a.outer.bid, spr: a.outer.spr, qKou: a.qKou, qHi: a.qKouHi, qGbm: a.qGbm, qGbmCal: a.qGbmCal, exact: a.exactFit, signal: a.signal, edge: a.edge, threshold: a.threshold };
    obs.push(o);
    if (!first.has(o.cid)) first.set(o.cid, o);
    if (o.signal && !sig.has(o.cid)) sig.set(o.cid, o);
    if (o.bid - o.qGbm > o.threshold && !sigGbm.has(o.cid)) sigGbm.set(o.cid, o);
    if (o.exact && o.edge > 2 * (o.spr / 2 + FEE_STRESS) && !sigStress.has(o.cid)) sigStress.set(o.cid, o);
  }
  // erreurs de prix hors calibration (le barreau externe n'entre pas dans l'ajustement)
  const err = (list) => ({ n: list.length, families: new Set(list.map((o) => o.family)).size, outerContracts: new Set(list.map((o) => o.cid)).size, maeKou: r4(mean(list.map((o) => Math.abs(o.mid - o.qKou)))), maeGbmCalibrated: r4(mean(list.map((o) => Math.abs(o.mid - o.qGbmCal)))), maeGbmRealizedVol: r4(mean(list.map((o) => Math.abs(o.mid - o.qGbm)))),
    biasKou: r4(mean(list.map((o) => o.mid - o.qKou))), biasGbmCalibrated: r4(mean(list.map((o) => o.mid - o.qGbmCal))), biasGbmRealizedVol: r4(mean(list.map((o) => o.mid - o.qGbm))),
    kouBeatsGbmCalibrated: r4(list.filter((o) => Math.abs(o.mid - o.qKou) < Math.abs(o.mid - o.qGbmCal)).length / Math.max(1, list.length)), exactFitRate: r4(list.filter((o) => o.exact).length / Math.max(1, list.length)) });
  const toTrade = (o) => { const c = byCid.get(o.cid), x = exitNo(c, o.T); if (!x) return null;
    const entry = 1 - o.bid; return { t: o.T, ret: (x.v - entry - 2 * PM_FEE) / entry, family: o.family, cid: o.cid, how: x.how, entry, exit: x.v }; };
  const book = (m) => { const all = [...m.values()].map(toTrade).filter(Boolean), oos = all.filter((t) => t.t >= CUT), is = all.filter((t) => t.t < CUT);
    const S = summarize(oos, daysOos), b = seeds35(oos);
    return { signals: m.size, traded: all.length, inSample: summarize(is), oos: S, bootstrap35: b, ci: clusterCI(oos), resolvedShare: r4(oos.filter((t) => t.how === "résolution").length / Math.max(1, oos.length)),
      nNeededOos: nNeeded(oos.map((t) => t.ret)), trades: oos.slice(0, 40).map((t) => ({ t: iso(t.t), family: t.family, entry: r4(t.entry), exit: r4(t.exit), ret: r4(t.ret), how: t.how })) }; };
  const filtered = book(sig), baseline = book(first);
  const resolvedOuter = [...first.values()].filter((o) => byCid.get(o.cid)?.res?.y != null).length;
  return { measure: "2 · Kou-Wang contre le barreau externe", spread: imputeSpr == null ? "observé seulement" : `observé, sinon ${imputeSpr} (plafond)`, ladderHours: obs.length, outerContracts: first.size, resolvedOuterContracts: resolvedOuter,
    pricingError: { inSample: err(obs.filter((o) => o.T < CUT)), oos: err(obs.filter((o) => o.T >= CUT)) },
    rule: "achat du Non externe à 1 − bid si bid − q_Kou,haut > 2·(spr/2 + frais) et ajustement exact des barreaux internes ; sortie à la résolution ou au bid du Non à 24 h",
    filtered, baselineNoFilter: baseline, gbmFilterInfo: book(sigGbm), feeStress: book(sigStress),
    missing: filtered.oos.n < 30 ? { tradesOos: filtered.oos.n, missingForN30: 30 - filtered.oos.n, nNeededAtObservedMean: filtered.nNeededOos } : null,
    verdict: filtered.oos.n >= 30 ? verdict(filtered.oos, filtered.bootstrap35) : "EN OBSERVATION" };
}

/* =====================================================================================================================
   3 · pouvoir prédictif de β̂
   ===================================================================================================================== */
function runBeta() {
  const out = {}, events = [], shifts = [];
  const fwd = (a, T, h) => { const i = DS.lastBarIdx(a, T), B = DS.bars[a]; if (i < 0) return null; const j = DS.lastBarIdx(a, T + h); if (j <= i || B[j].t + H < T + h - H) return null; return Math.log(B[j].c / B[i].c); };
  const rv = (a, T0, T1) => { const B = DS.bars[a], i = DS.lastBarIdx(a, T0), j = DS.lastBarIdx(a, T1); if (i < 1 || j <= i + 2) return null;
    const r = []; for (let k = i + 1; k <= j; k++) r.push(Math.log(B[k].c / B[k - 1].c)); return sd(r) * Math.sqrt(8760); };
  const fundingAt = (a, T) => { const i = DS.lastBarIdx(a, T); return i >= 0 ? DS.bars[a][i].f : null; };
  const neutral = (f) => f != null && f >= 0 && f <= 2.5e-5;   // funding horaire entre 0 et 2× le taux de base Hyperliquid (1,25·10⁻⁵ /h)
  const feat = (a, T) => ({ r4h: fwd(a, T, 4 * H), r24h: fwd(a, T, 24 * H), r48h: fwd(a, T, 48 * H), volRatio24h: (() => { const f = rv(a, T, T + 24 * H), b = rv(a, T - 24 * H, T); return f && b ? f / b : null; })() });
  for (const a of SONAR_CFG.beta.assets) {
    const tr = betaTrack(ctx, a, { from: DS.pmStart, to: DS.pmEnd });
    let last = -Infinity, prevZ = null;
    for (const p of tr) {
      const fresh = p.z != null && p.z <= SONAR_CFG.beta.zSignal && (prevZ == null || prevZ > SONAR_CFG.beta.zSignal);
      if (fresh && !p.gated && !p.roll && p.t - last >= DAY && neutral(fundingAt(a, p.t))) { events.push({ asset: a, t: p.t, z: p.z, beta: p.beta, ...feat(a, p.t) }); last = p.t; }
      if (p.shift) shifts.push({ asset: a, t: p.t, dir: p.shift, ...feat(a, p.t) });
      prevZ = p.z;
    }
    out[a] = { points: tr.length, gated: tr.filter((p) => p.gated).length, confirmedShifts: tr.filter((p) => p.shift).length, rolls: tr.filter((p) => p.roll).length,
      withZ: tr.filter((p) => p.z != null).length, from: tr.length ? iso(tr[0].t) : null, to: tr.length ? iso(tr.at(-1).t) : null };
  }
  // référence : toutes les heures de la même période pour les mêmes actifs
  const base = []; for (const a of SONAR_CFG.beta.assets) for (const T of hours) if (out[a].points) base.push({ asset: a, t: T, ...feat(a, T) });
  const cmp = (list) => {
    const res = {};
    for (const k of ["r4h", "r24h", "r48h", "volRatio24h"]) {
      const x = list.map((e) => e[k]).filter(Number.isFinite), y = base.map((e) => e[k]).filter(Number.isFinite);
      let p = null;
      if (x.length >= 3 && y.length > x.length) { const u = rng(7), m0 = mean(x); let below = 0; const B = 2000;
        for (let b = 0; b < B; b++) { let s = 0; for (let i = 0; i < x.length; i++) s += y[Math.floor(u() * y.length)]; if (s / x.length <= m0) below++; } p = below / B; }
      res[k] = { n: x.length, mean: r4(mean(x)), baseline: r4(mean(y)), pLowerThanBaseline: r4(p) };
    }
    return res;
  };
  const shortTrades = events.filter((e) => e.r24h != null).map((e) => ({ t: e.t, ret: -e.r24h - PERP_RT, family: e.asset }));
  const oos = shortTrades.filter((t) => t.t >= CUT), S = summarize(oos, daysOos);
  return { measure: "3 · β̂ (OU-Kalman) et rendements Hyperliquid", assets: out, rule: `z de β̂ ≤ ${SONAR_CFG.beta.zSignal} (nouveau franchissement, relevé accepté, hors roll), funding horaire ∈ [0 ; 2,5·10⁻⁵], un signal par actif et par 24 h`,
    signals: events.length, signalsOos: events.filter((e) => e.t >= CUT).length, forward: cmp(events), forwardConfirmedShifts: { down: cmp(shifts.filter((s) => s.dir < 0)), up: cmp(shifts.filter((s) => s.dir > 0)) },
    shortPerp24h: { all: summarize(shortTrades), oos: S, bootstrap35: seeds35(oos) },
    events: events.map((e) => ({ asset: e.asset, t: iso(e.t), z: r4(e.z), r4h: r4(e.r4h), r24h: r4(e.r24h), r48h: r4(e.r48h), volRatio24h: r4(e.volRatio24h) })),
    verdict: verdict(S, seeds35(oos)),
    note: "48 h de rendement futur sur 14 jours de cotes : au plus 7 fenêtres indépendantes par actif ; aucune conclusion de prévision possible à cette taille" };
}

/* ---------- rapport ---------- */
const P = runPairs(), K = runKou(), Bt = runBeta();
// sensibilité : spread manquant (avant le 05/12/2026) remplacé par le plafond pmMaxSpread — 14 jours au coût le plus pessimiste
const Pc = runPairs({ imputeSpr: PM_MAX }), Kc = runKou({ imputeSpr: PM_MAX });
const sprCoverage = (() => { const c = ctx.contracts.filter((x) => x.spr.length), t = c.flatMap((x) => x.spr.map((p) => p[0])); return { contractsWithSpr: c.length, contracts: ctx.contracts.length, sprSince: t.length ? iso(Math.min(...t)) : null }; })();
const report = { generatedAt: new Date().toISOString(), source: DATA ? DATA : `${REF} (git show)`, ms: Date.now() - t0Run,
  data: { pmFrom: iso(DS.pmStart), pmTo: iso(DS.pmEnd), cut: iso(CUT), hours: hours.length, barrierContracts: ctx.contracts.length, pmHistoryAt: RAW.pmh.updatedAt },
  costs: { pmMaxSpread: PM_MAX, pmFeePerLeg: PM_FEE, feeStress: FEE_STRESS, perpRoundTrip: PERP_RT, stakeUsd: STAKE },
  protocol: "instants horaires, relevés connus à leur horodatage (≤ 2 h), spread observé ≤ 2 h, bougies à leur clôture, résolution à l'échéance ; 60 % / 40 % chronologique ; seuils fixés à l'avance ; 35 graines = bootstrap par jour des trades hors échantillon",
  sprCoverage, pairs: P, kou: K, beta: Bt, sensitivityCapSpread: { pairs: Pc, kou: Kc } };
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
const line = (k, s, v) => `${k.padEnd(28)} n=${String(s?.n ?? 0).padStart(4)}  net=${String(s?.netUsd ?? 0).padStart(9)} $  PF=${String(s?.pf ?? "—").padStart(6)}  DD=${String(s?.maxDDUsd ?? 0).padStart(8)} $  → ${v}`;
console.log(`Banc SONAR · ${report.source} · pm ${report.data.pmFrom} → ${report.data.pmTo} · ${report.ms} ms`);
console.log(line("1 paires dominées", P.oos, P.verdict) + `  (${P.feePerLeg[PM_FEE].distinctPairs} paires distinctes sur ${P.familyHours} heures-familles)`);
console.log(line("2 Kou-Wang barreau externe", K.filtered.oos, K.verdict) + `  (sans filtre : n=${K.baselineNoFilter.oos.n} PF=${K.baselineNoFilter.oos.pf})`);
console.log(line("1' paires · spr plafond", Pc.oos, Pc.verdict) + `  (${Pc.feePerLeg[PM_FEE].distinctPairs} paires distinctes sur ${Pc.familyHours} heures-familles)`);
console.log(line("2' Kou · spr plafond", Kc.filtered.oos, Kc.verdict) + `  (sans filtre : n=${Kc.baselineNoFilter.oos.n} PF=${Kc.baselineNoFilter.oos.pf})`);
console.log(line("3 β̂ → short 24 h", Bt.shortPerp24h.oos, Bt.verdict) + `  (${Bt.signals} signaux, ${Bt.assets.BTC?.confirmedShifts ?? 0}+${Bt.assets.ETH?.confirmedShifts ?? 0} bascules confirmées)`);
