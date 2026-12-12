// Banc de recherche reproductible · trois hypothèses testées hors échantillon sur les données réelles de la branche state.
//   node scripts/research_alpha_scan.mjs                 lit origin/state (git show, lecture seule)
//   node scripts/research_alpha_scan.mjs --data=<dir>    lit un dossier ayant la structure de state (paper/…)
//   … --out=<fichier.json>                               écrit le rapport complet ; sinon tableau seul sur la sortie standard
//
// Règles communes (zéro look-ahead) :
//   · bougie horaire Hyperliquid utilisable à sa clôture (t + 1 h) seulement ; volatilité réalisée sur les 168 bougies closes ;
//   · spread Polymarket = dernier spr observé au plus tard à l'instant de décision et vieux de 2 h au plus (sinon pas de trade) ;
//     plafond SIM.pmMaxSpread (0,04) ; frais SIM.pmFee ; perps : SIM.fee + SIM.slippage par côté ;
//   · étiquette d'un contrat (résolution) connue à son échéance seulement : available_ts = end ; entraînement sur end ≤ t ;
//   · découpage chronologique strict : paramètres choisis sur les 60 % les plus anciens de la période, figés ensuite, évalués
//     sur les 40 % restants ; « 35 graines » = 35 rééchantillonnages par blocs journaliers des trades hors échantillon
//     (le protocole synthétique du dépôt, runProtocol35, ne couvre ni les barrières Polymarket ni les séances cash).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseContract, resolveEnd, touchSide, modelProb, realizedVol, yesSide, quote, auditFamily, touched, profitFactor, psr, maxDrawdown } from "../lib/barrier_edge.mjs";
import { SIM } from "../lib/paper/blueprint_eval.mjs";
import { usHolidays, nyToUtc } from "../lib/bitemporal.mjs";

const H = 3600e3, DAY = 86400e3, YEAR = 365 * DAY;
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DATA = arg("data"), OUT = arg("out"), REF = arg("ref") || "origin/state";
function load(f) {
  if (DATA) return JSON.parse(readFileSync(path.join(DATA, f), "utf8"));
  return JSON.parse(execFileSync("git", ["show", `${REF}:${f}`], { maxBuffer: 1 << 28, encoding: "utf8" }));
}
const SPLIT = 0.6, STAKE = 100, PM_FEE = SIM.pmFee ?? 0, PM_MAX = SIM.pmMaxSpread, PERP_RT = 2 * (SIM.fee + SIM.slippage);
const SPR_MAX_AGE = 2 * H, VOL_BARS = 168, HORIZON = 24 * H;
const arr = (o) => (Array.isArray(o) ? o : Object.values(o || {}));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : null; };
const r4 = (x) => (x == null || !Number.isFinite(x) ? x : Math.round(x * 1e4) / 1e4);
const iso = (t) => new Date(t).toISOString().slice(0, 16);
// mulberry32 : graines reproductibles
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/* ---------- chargement ---------- */
const pmh = load("paper/pm_history.json"), mkts = load("paper/pm_markets.json"), lm = load("paper/league_market.json");
const SER = lm.series || {};
const KEY = { BTC: "BTC", ETH: "ETH", SOL: "SOL", XRP: "XRP", DOGE: "DOGE", GOLD: "xyz:GOLD", SILVER: "xyz:SILVER", CL: "xyz:CL", SP500: "xyz:SP500", NVDA: "NVDA" };
// bougies : t = ouverture, disponibles à t + 1 h
const bars = {};
for (const [a, k] of Object.entries(KEY)) { const s = SER[k]; if (!s?.t?.length) continue;
  bars[a] = s.t.map((t, i) => ({ t, h: s.h[i], l: s.l[i], c: s.c[i], f: s.funding?.[i] ?? null })).filter((b) => b.c > 0).sort((x, y) => x.t - y.t); }
const lastBarIdx = (a, T) => { const B = bars[a]; if (!B) return -1; let lo = 0, hi = B.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m].t + H <= T) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
const spotAt = (a, T) => { const i = lastBarIdx(a, T); return i >= 0 && T - (bars[a][i].t + H) <= 2 * H ? bars[a][i].c : null; };
const volCache = new Map();
const sigmaAt = (a, T) => { const i = lastBarIdx(a, T); if (i < VOL_BARS) return null; const k = a + i; if (!volCache.has(k)) volCache.set(k, realizedVol(bars[a].slice(i - VOL_BARS, i + 1).map((b) => b.c))); return volCache.get(k); };
const marketEnd = Math.max(...Object.values(bars).map((B) => B.at(-1).t + H));
const marketStart = Math.min(...Object.values(bars).map((B) => B[0].t));

/* ---------- contrats Polymarket : un côté par marché, ramené au Yes ---------- */
const byCid = new Map();
for (const e of Object.values(pmh.pm || {})) {
  const pts = arr(e.pts).filter((p) => Array.isArray(p) && Number.isFinite(p[1])), cur = byCid.get(e.cid);
  if (!pts.length || (cur && cur.pts.length >= pts.length)) continue;
  byCid.set(e.cid, { cid: e.cid, title: e.title, outcome: e.outcome, coin: e.coin, pts: pts.map(([t, p]) => [t, yesSide(p, e.outcome)]).sort((a, b) => a[0] - b[0]),
    spr: arr(e.spr).filter((p) => Array.isArray(p) && Number.isFinite(p[1])).sort((a, b) => a[0] - b[0]) });
}
const contracts = [...byCid.values()].map((c) => {
  const endStr = mkts[c.cid]?.endDate ?? null, bar = parseContract(c.title, endStr), end = resolveEnd(endStr, bar?.kind ?? null);
  return { ...c, end: Number.isFinite(end) ? end : null, bar };
});
const sprAt = (c, T) => { let r = null; for (const [t, s] of c.spr) { if (t <= T) r = [t, s]; else break; } return r && T - r[0] <= SPR_MAX_AGE ? r[1] : null; };
const lastSpr = (c, T) => { let r = null; for (const [t, s] of c.spr) { if (t <= T) r = s; else break; } return r; };
const quoteAfter = (c, T) => c.pts.find((p) => p[0] >= T) ?? null;
const pmTimes = contracts.flatMap((c) => c.pts.map((p) => p[0]));
const pmStart = Math.min(...pmTimes), pmEnd = Math.max(...pmTimes);

// Résolution (côté Yes), connue à l'échéance : prix réglé par Polymarket s'il existe (sa source de référence est Binance, pas
// Hyperliquid), sinon chemin du sous-jacent Hyperliquid (barrière franchie dans la fenêtre, ou cours à l'échéance)
function outcomeOf(c) {
  const r = pathOutcome(c);
  if (r?.settled != null) return { y: r.settled, src: "prix réglé", path: r.y ?? null };
  return r?.y != null ? { y: r.y, src: "chemin", path: r.y } : null;
}
function pathOutcome(c) {
  if (!(c.end <= pmEnd)) return null;
  const last = [...c.pts].reverse().find((p) => p[0] <= c.end + 6 * H) ?? c.pts.at(-1), settled = last[0] >= c.end - 2 * H && (last[1] >= 0.97 || last[1] <= 0.03) ? (last[1] >= 0.97 ? 1 : 0) : null;
  const b = c.bar, B = b && bars[b.asset];
  if (B && (b.kind.startsWith("touch") || b.kind === "touch")) {
    const t0 = c.pts[0][0], S0 = spotAt(b.asset, t0), kind = S0 ? touchSide(b.kind, b.level, S0) : null;
    if (kind && c.pts[0][1] < 0.97 && t0 >= marketStart && c.end <= marketEnd) {
      const hit = touched(B.map((x) => ({ t: x.t, h: x.h, l: x.l })), kind, b.level, t0 - H, c.end);
      return { y: hit != null ? 1 : 0, settled };
    }
  }
  if (b && (b.kind === "above" || b.kind === "below") && B && c.end <= marketEnd) {
    const i = lastBarIdx(b.asset, c.end); const S = i >= 0 ? B[i].c : null;
    if (S) return { y: (b.kind === "above" ? S > b.level : S < b.level) ? 1 : 0, settled };
  }
  return { y: null, settled };
}
for (const c of contracts) c.res = outcomeOf(c);

/* ---------- outils communs ---------- */
function summarize(trades, { days = null } = {}) {
  const r = trades.map((t) => t.ret), pnl = trades.map((t) => t.ret * STAKE);
  const pf = profitFactor(pnl);
  return { n: trades.length, meanRet: r4(mean(r)), netUsd: r4(pnl.reduce((a, b) => a + b, 0)), pf: pf === Infinity ? "∞" : r4(pf), psr: r4(psr(r)),
    maxDDUsd: r4(maxDrawdown(pnl)), winRate: r4(trades.length ? trades.filter((t) => t.ret > 0).length / trades.length : null),
    perDay: days ? r4(trades.length / days) : null };
}
// 35 graines : bootstrap par blocs journaliers des trades hors échantillon
function seeds35(trades) {
  if (trades.length < 5) return { seeds: 35, pfAbove1: null, medianPF: null };
  const byDay = new Map(); for (const t of trades) { const d = Math.floor(t.t / DAY); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t); }
  const days = [...byDay.values()], pfs = [];
  for (let s = 1; s <= 35; s++) { const u = rng(s), pick = []; for (let k = 0; k < days.length; k++) pick.push(...days[Math.floor(u() * days.length)]);
    pfs.push(profitFactor(pick.map((t) => t.ret)) ?? 0); }
  const sorted = pfs.map((x) => (Number.isFinite(x) ? x : 99)).sort((a, b) => a - b);
  return { seeds: 35, pfAbove1: r4(pfs.filter((x) => x > 1).length / 35), medianPF: r4(sorted[17]) };
}
function verdict(s, b, { minN = 30 } = {}) {
  if (!s.n) return "REJETER";
  const pf = s.pf === "∞" ? Infinity : s.pf ?? 0;
  if (s.n >= minN && pf >= 1.15 && (s.psr ?? 0) >= 0.9 && (b.pfAbove1 ?? 0) >= 0.8) return "PROMOUVOIR EN D1";
  if (s.n >= minN && pf <= 1) return "REJETER";
  return pf > 1 || s.n < minN ? "EN OBSERVATION" : "REJETER";
}
const cut = (t0, t1) => t0 + SPLIT * (t1 - t0);
const MIN_IS = 20;   // trades minimum dans l'échantillon pour retenir un paramètre (évite de choisir sur une poignée de trades)
const keep = (list, f) => list.map((t) => Object.fromEntries(f.map((k) => [k, typeof t[k] === "number" && k !== "t" ? r4(t[k]) : k === "t" ? iso(t[k]) : t[k]])));

/* =====================================================================================================================
   H1 · cohérence des barrières et probabilité fermée de premier passage
   ===================================================================================================================== */
function runH1() {
  const C = contracts.filter((c) => c.bar && bars[c.bar.asset] && c.end);
  const famOf = (c) => `${c.bar.asset}|${c.bar.kind}|${c.end}`;
  const families = new Map(); for (const c of C) { const k = famOf(c); if (!families.has(k)) families.set(k, []); families.get(k).push(c); }
  const multi = [...families.entries()].filter(([, v]) => new Set(v.map((c) => c.bar.level)).size >= 2);
  const T0 = Math.max(pmStart, marketStart + VOL_BARS * H), T1 = Math.min(pmEnd, marketEnd), CUT = cut(T0, T1);

  // a) monotonie, heure par heure, par famille (cotes de l'heure, spread observé)
  let famHours = 0, grossHours = 0, netHours = 0; const arbs = [];
  for (const [key, fam] of multi) {
    const hours = new Set(fam.flatMap((c) => c.pts.map((p) => Math.floor(p[0] / H))));
    for (const hh of hours) {
      const T = (hh + 1) * H; if (T < T0 || T > T1) continue;
      const S = spotAt(fam[0].bar.asset, T); if (!S) continue;
      const rows = [];
      for (const c of fam) { if (!(c.end > T)) continue; const q = [...c.pts].reverse().find((p) => p[0] <= T && T - p[0] <= H); if (!q) continue;
        rows.push({ id: c.cid, c, kind: touchSide(c.bar.kind, c.bar.level, S), level: c.bar.level, mid: q[1], spr: sprAt(c, T) }); }
      if (rows.length < 2) continue;
      famHours++;
      const A = auditFamily(rows, { maxSpread: PM_MAX });
      if (A.gross.length) grossHours++;
      if (A.net.length) { netHours++; for (const v of A.net) arbs.push({ T, key, ...v, easyC: rows.find((r) => r.id === v.easy).c, hardC: rows.find((r) => r.id === v.hard).c }); }
    }
  }
  // un arbitrage par paire (le premier), tenu jusqu'à l'échéance si la résolution est connue, sinon soldé à 24 h au prix exécutable
  const seenPair = new Set(), arbTrades = [];
  for (const a of arbs.sort((x, y) => x.T - y.T)) {
    const k = a.easy + a.hard; if (seenPair.has(k)) continue; seenPair.add(k);
    let value = null;
    if (a.easyC.res && a.hardC.res) value = a.easyC.res.y + (1 - a.hardC.res.y);
    else { const qe = quoteAfter(a.easyC, a.T + HORIZON), qh = quoteAfter(a.hardC, a.T + HORIZON);
      if (qe && qh) value = quote(qe[1], lastSpr(a.easyC, qe[0]) ?? 0).bid + (1 - quote(qh[1], lastSpr(a.hardC, qh[0]) ?? 0).ask); }
    if (value != null) arbTrades.push({ t: a.T, ret: (value - a.cost - 2 * PM_FEE) / a.cost, oos: a.T >= CUT, edge: a.edge });
  }

  // b) écart à la probabilité fermée : entrée si l'écart après spread dépasse θ (θ choisi dans l'échantillon)
  function gapTrades({ mu = 0, tail = 1, theta }) {
    const out = [];
    for (const c of C) {
      let busyUntil = -Infinity;
      for (const [t, mid] of c.pts) {
        const T = t; if (T < T0 || T > T1 || T < busyUntil || !(c.end > T + H)) continue;
        if (mid >= 0.97 || mid <= 0.03) continue;
        const spr = sprAt(c, T); if (spr == null || spr > PM_MAX) continue;
        const a = c.bar.asset, S = spotAt(a, T), sigma = sigmaAt(a, T); if (!S || !sigma) continue;
        const p = modelProb(c.bar, { S, sigma, now: T, mu, tail }); if (p == null || p >= 0.999) continue;   // barrière déjà franchie selon le cours
        const q = quote(mid, spr), buyYes = p - q.ask - PM_FEE, buyNo = q.bid - p - PM_FEE;
        const side = buyYes >= buyNo ? 1 : -1, edge = Math.max(buyYes, buyNo);
        if (!(edge > theta)) continue;
        const cost = side > 0 ? q.ask : 1 - q.bid;
        // sortie : 24 h plus tard au prix exécutable, ou à la résolution si l'échéance tombe avant
        let value = null, tExit = T + HORIZON;
        if (c.end <= T + HORIZON && c.res) { value = side > 0 ? c.res.y : 1 - c.res.y; tExit = c.end; }
        else { const qx = quoteAfter(c, T + HORIZON); if (!qx || qx[0] > c.end) { if (c.res) { value = side > 0 ? c.res.y : 1 - c.res.y; tExit = c.end; } }
          else { const x = quote(qx[1], lastSpr(c, qx[0]) ?? spr); value = side > 0 ? x.bid : 1 - x.ask; tExit = qx[0]; } }
        if (value == null) continue;
        out.push({ t: T, cid: c.cid, ret: (value - cost - PM_FEE) / cost, gross: (side > 0 ? (value - mid) / mid : (value - (1 - mid)) / (1 - mid)), oos: T >= CUT, edge, p, mid, spr, side, asset: a });
        busyUntil = tExit;
      }
    }
    return out;
  }
  const THETAS = [0.02, 0.04, 0.06, 0.08, 0.10, 0.15];
  const isScore = THETAS.map((theta) => { const tr = gapTrades({ theta }).filter((t) => !t.oos); const s = summarize(tr); return { theta, n: s.n, pf: s.pf, meanRet: s.meanRet }; });
  const best = isScore.filter((x) => x.n >= MIN_IS && Number.isFinite(x.pf)).sort((a, b) => b.pf - a.pf)[0] ?? { theta: 0.06 };
  const oosGrid = THETAS.map((theta) => { const s = summarize(gapTrades({ theta }).filter((t) => t.oos)); return { theta, n: s.n, pf: s.pf, meanRet: s.meanRet }; });   // information seulement, jamais utilisé pour choisir
  const base = gapTrades({ theta: best.theta }), oos = base.filter((t) => t.oos), oosDays = (T1 - CUT) / DAY;
  const sens = [];
  for (const mu of [-0.5, 0, 0.5]) for (const tail of [1, 1.25, 1.5]) { const tr = gapTrades({ mu, tail, theta: best.theta }).filter((t) => t.oos); const s = summarize(tr); sens.push({ mu, tail, n: s.n, pf: s.pf, meanRet: s.meanRet }); }
  const S = summarize(oos, { days: oosDays }), boot = seeds35(oos);
  const arbOos = arbTrades.filter((t) => t.oos);
  // capacité : sans profondeur L2 dans pm_history, borne indicative = opportunités par jour × ticket de 100 $ (hypothèse)
  return {
    hypothesis: "H1 · barrières : monotonie et probabilité fermée de premier passage (GBM, vol. réalisée 7 j)",
    period: { from: iso(T0), cut: iso(CUT), to: iso(T1) },
    families: { barrierContracts: C.length, families: families.size, multiLevel: multi.length, multiLevelContracts: multi.reduce((a, [, v]) => a + v.length, 0) },
    monotonicity: { familyHours: famHours, grossViolationHours: grossHours, grossRate: r4(famHours ? grossHours / famHours : null), netViolationHours: netHours,
      netRate: r4(famHours ? netHours / famHours : null), distinctNetPairs: seenPair.size, trades: summarize(arbTrades), oos: summarize(arbOos), meanEdge: r4(mean(arbs.map((a) => a.edge))),
      arbTrades: keep(arbTrades, ["t", "edge", "ret", "oos"]) },
    modelGap: { thetaGrid: isScore, thetaMinTradesIS: MIN_IS, theta: best.theta, oosGridInfoOnly: oosGrid, inSample: summarize(base.filter((t) => !t.oos)), oos: S, grossOosMeanRet: r4(mean(oos.map((t) => t.gross))),
      bootstrap35: boot, sensitivity: sens, byAsset: Object.fromEntries([...new Set(oos.map((t) => t.asset))].map((a) => [a, summarize(oos.filter((t) => t.asset === a))])),
      capacityUsdPerDay: S.perDay != null ? r4(S.perDay * STAKE) : null, distinctContracts: new Set(oos.map((t) => t.cid)).size,
      sideMix: { yes: oos.filter((t) => t.side > 0).length, no: oos.filter((t) => t.side < 0).length },
      oosTrades: keep(oos, ["t", "asset", "side", "mid", "spr", "p", "edge", "ret"]) },
    verdict: verdict(S, boot),
    subVerdicts: { modelGap: verdict(S, boot), monotonicity: arbOos.length >= 30 ? verdict(summarize(arbOos), seeds35(arbOos)) : arbTrades.length ? "EN OBSERVATION" : "REJETER" },
  };
}

/* =====================================================================================================================
   H2 · calibration logit hors échantillon (biais favori / outsider)
   ===================================================================================================================== */
const logit = (p) => Math.log(p / (1 - p)), sig = (x) => 1 / (1 + Math.exp(-x));
// régression logistique y ~ σ(g0 + g1 x) par Newton-Raphson ; covariance = inverse de l'information de Fisher (pondérée)
function fitLogit(X, Y, W = null) {
  let g0 = 0, g1 = 1;
  for (let it = 0; it < 50; it++) {
    let a = 0, b = 0, c = 0, u0 = 0, u1 = 0;
    for (let i = 0; i < X.length; i++) { const w = W ? W[i] : 1, p = sig(g0 + g1 * X[i]), v = w * p * (1 - p);
      a += v; b += v * X[i]; c += v * X[i] * X[i]; u0 += w * (Y[i] - p); u1 += w * (Y[i] - p) * X[i]; }
    const det = a * c - b * b; if (!(Math.abs(det) > 1e-12)) return null;
    const d0 = (c * u0 - b * u1) / det, d1 = (-b * u0 + a * u1) / det;
    g0 += d0; g1 += d1;
    if (Math.abs(d0) + Math.abs(d1) < 1e-9) return { g0, g1, se1: Math.sqrt(a / det), se0: Math.sqrt(c / det) };
  }
  return { g0, g1, se1: null, se0: null };
}
function runH2() {
  // observations : prix horaires des contrats résolus ; poids 1/n par contrat (chaque contrat pèse 1)
  const R = contracts.filter((c) => c.res && c.end);
  const obsOf = (c) => c.pts.filter(([t, p]) => t < c.end - H && p > 0.01 && p < 0.99);
  const T0 = pmStart, T1 = pmEnd, CUT = cut(T0, T1);
  const all = R.map((c) => ({ c, obs: obsOf(c) })).filter((x) => x.obs.length);
  const build = (list) => { const X = [], Y = [], W = []; for (const { c, obs } of list) for (const [, p] of obs) { X.push(logit(p)); Y.push(c.res.y); W.push(1 / obs.length); } return { X, Y, W }; };
  const full = build(all), fit = fitLogit(full.X, full.Y, full.W);
  // IC de gamma_1 : bootstrap par grappe (200 tirages, graine 7). Grappe = famille (même actif, même échéance) : ses contrats
  // dépendent du même chemin du sous-jacent, ce ne sont pas des tirages indépendants (un tirage par contrat sous-estimerait l'IC).
  const clusterOf = (c) => (c.bar ? `${c.bar.asset}|${c.end}` : `${c.coin || "?"}|${c.end}`);
  const groups = [...all.reduce((m, x) => { const k = clusterOf(x.c); if (!m.has(k)) m.set(k, []); m.get(k).push(x); return m; }, new Map()).values()];
  const u = rng(7), g1s = [];
  for (let b = 0; b < 200; b++) { const pick = groups.map(() => groups[Math.floor(u() * groups.length)]).flat(), d = build(pick), f = fitLogit(d.X, d.Y, d.W); if (f && Number.isFinite(f.g1)) g1s.push(f.g1); }
  g1s.sort((a, b) => a - b);
  const ci = g1s.length > 20 ? [g1s[Math.floor(0.025 * g1s.length)], g1s[Math.floor(0.975 * g1s.length)]] : null;
  const seBoot = sd(g1s);
  // échantillon nécessaire pour distinguer gamma_1 de 1 à 95 % (puissance 80 %) si l'écart vrai vaut max(|g1 − 1|, 0,1)
  const delta = Math.max(Math.abs((fit?.g1 ?? 1) - 1), 0.1), nNeeded = seBoot ? Math.ceil(groups.length * ((seBoot * (1.96 + 0.84)) / delta) ** 2) : null;
  const delta2 = 0.2, nNeeded2 = seBoot ? Math.ceil(groups.length * ((seBoot * (1.96 + 0.84)) / delta2) ** 2) : null;
  const significant = ci ? ci[0] > 1 || ci[1] < 1 : false;

  // walk-forward : à l'instant t, modèle ajusté sur les contrats dont l'échéance est ≤ t (étiquettes connues) ; un trade par contrat
  const BUCKETS = [[0.02, 0.15], [0.15, 0.35], [0.35, 0.65], [0.65, 0.85], [0.85, 0.98]];
  const fitCache = new Map();
  const fitAt = (T) => { const k = Math.floor(T / DAY); if (fitCache.has(k)) return fitCache.get(k);
    const tr = all.filter(({ c }) => c.end <= k * DAY), d = build(tr), f = tr.length >= 40 ? fitLogit(d.X, d.Y, d.W) : null; fitCache.set(k, f ? { ...f, n: tr.length } : null); return fitCache.get(k); };
  const trades = [], grossT = [];
  for (const { c } of all) {
    for (const [t, p] of c.pts) {
      if (t < CUT || !(t < c.end - H) || p <= 0.02 || p >= 0.98) continue;
      const f = fitAt(t); if (!f) continue;
      const spr = sprAt(c, t); if (spr == null || spr > PM_MAX) continue;
      const ph = sig(f.g0 + f.g1 * logit(p)), q = quote(p, spr), thr = 2 * (spr / 2 + PM_FEE);
      const side = ph > q.ask ? 1 : ph < q.bid ? -1 : 0; if (!side || Math.abs(ph - (side > 0 ? q.ask : q.bid)) <= thr) continue;
      const cost = side > 0 ? q.ask : 1 - q.bid, value = side > 0 ? c.res.y : 1 - c.res.y;
      const bucket = BUCKETS.findIndex(([a, b]) => p >= a && p < b);
      trades.push({ t, ret: (value - cost - PM_FEE) / cost, gross: side > 0 ? (value - p) / p : (value - (1 - p)) / (1 - p), bucket, side, p, ph, spr, fam: clusterOf(c) });
      break;
    }
  }
  // brut sans filtre de coût : même règle de sens au mid, pour mesurer ce que le spread retire
  for (const { c } of all) for (const [t, p] of c.pts) {
    if (t < CUT || !(t < c.end - H) || p <= 0.02 || p >= 0.98) continue; const f = fitAt(t); if (!f) continue;
    const ph = sig(f.g0 + f.g1 * logit(p)); if (Math.abs(ph - p) < 0.01) continue;
    const side = ph > p ? 1 : -1, value = side > 0 ? c.res.y : 1 - c.res.y;
    grossT.push({ t, ret: side > 0 ? (value - p) / p : (value - (1 - p)) / (1 - p), bucket: BUCKETS.findIndex(([a, b]) => p >= a && p < b) }); break;
  }
  const S = summarize(trades), boot = seeds35(trades), G = summarize(trades.map((t) => ({ ...t, ret: t.gross })));
  const srcCount = R.reduce((a, c) => ((a[c.res.src] = (a[c.res.src] || 0) + 1), a), {});
  const agree = R.filter((c) => c.res.src === "prix réglé" && c.res.path != null), agreeRate = agree.length ? agree.filter((c) => c.res.path === c.res.y).length / agree.length : null;
  return {
    hypothesis: "H2 · calibration logit(p̂) = γ0 + γ1·logit(p_mid), filtre |p̂ − p_exec| > 2(spr/2 + frais)",
    sample: { resolvedContracts: R.length, withObs: all.length, clusters: groups.length, observations: full.X.length, labels: srcCount, pathVsSettledAgreement: r4(agreeRate), yesRate: r4(mean(all.map(({ c }) => c.res.y))),
      note: "contrats « Up or Down » exclus : fenêtres de 5 min, pm_history n'a qu'un relevé horaire (70 côtés sur 1 520 ont deux prix) et aucune échéance publiée" },
    fit: fit ? { gamma0: r4(fit.g0), gamma1: r4(fit.g1), se1Fisher: r4(fit.se1), se1Bootstrap: r4(seBoot), ci95gamma1: ci && ci.map(r4), significantVs1: significant,
      clustersNeeded: nNeeded, missingClusters: nNeeded != null ? Math.max(0, nNeeded - groups.length) : null, deltaAssumed: r4(delta),
      clustersNeededFor0_2: nNeeded2, missingClustersFor0_2: nNeeded2 != null ? Math.max(0, nNeeded2 - groups.length) : null } : null,
    oos: { cut: iso(CUT), net: S, grossSameTrades: G, families: new Set(trades.map((t) => t.fam)).size, noCostFilterAtMid: summarize(grossT), bootstrap35: boot,
      byBucket: BUCKETS.map(([a, b], i) => ({ bucket: `[${a}, ${b}]`, net: summarize(trades.filter((t) => t.bucket === i)), grossSameTrades: summarize(trades.filter((t) => t.bucket === i).map((t) => ({ ...t, ret: t.gross }))), noCostFilterAtMid: summarize(grossT.filter((t) => t.bucket === i)) })),
      trades: keep(trades, ["t", "fam", "side", "p", "ph", "spr", "ret", "gross"]) },
    verdict: significant ? verdict(S, boot) : "EN OBSERVATION",
    subVerdicts: { calibration: significant ? "biais mesuré (γ1 ≠ 1 à 95 %)" : "non significatif", tradingFilter: verdict(S, boot) },
  };
}

/* =====================================================================================================================
   H3 · transmission 24/7 → réouverture cash, persistance AR(1) du funding
   ===================================================================================================================== */
const px = (a, X) => { const i = lastBarIdx(a, X); return i >= 0 && X - (bars[a][i].t + H) < H ? bars[a][i].c : null; };
// séances : actions US (cash 9 h 30 – 16 h ET, 13 h les demi-séances) ; CME (or, pétrole) : fermeture quotidienne 17 h – 18 h ET,
// fermeture du week-end vendredi 17 h → dimanche 18 h ET. Réouverture : 8 premières heures ; entrée 30 min avant l'ouverture
// cash pour les actions (le perp se traite 24/7), à l'ouverture CME pour les matières premières.
function sessions(kind) {
  const out = [], d0 = Math.floor(marketStart / DAY) * DAY;
  const hol = (t) => { const y = new Date(t).getUTCFullYear(); return usHolidays(y).has(new Date(t).toISOString().slice(0, 10)); };
  const wd = (t) => new Date(t).getUTCDay();
  const half = (t) => { const d = new Date(t); return (d.getUTCMonth() === 10 && wd(t) === 5 && hol(t - DAY)) || (d.getUTCMonth() === 11 && d.getUTCDate() === 24); };
  if (kind === "equity") {
    let prevClose = null;
    for (let d = d0; d < marketEnd; d += DAY) {
      if (wd(d) === 0 || wd(d) === 6 || hol(d)) continue;
      const open = nyToUtc(d, 9, 30), close = half(d) ? nyToUtc(d, 13) : nyToUtc(d, 16);
      if (prevClose) { const gapDays = (open - prevClose) / DAY; out.push({ day: d, closeAt: Math.ceil(prevClose / H) * H, entry: Math.floor(open / H) * H, exit: Math.floor(open / H) * H + 8 * H, weekend: gapDays > 1.5 }); }
      prevClose = close;
    }
  } else {
    let prevClose = null;
    for (let d = d0; d < marketEnd; d += DAY) {
      const w = wd(d); if (w === 6) continue;                       // samedi : fermé
      const reopen = nyToUtc(d, 18), close = nyToUtc(d + DAY, 17);  // session du jour d+1 : ouverture d 18 h ET
      if (w === 5) { prevClose = nyToUtc(d, 17); continue; }        // vendredi : fermeture du week-end
      if (prevClose) out.push({ day: d, closeAt: Math.ceil(prevClose / H) * H, entry: Math.ceil(reopen / H) * H, exit: Math.ceil(reopen / H) * H + 8 * H, weekend: (reopen - prevClose) / DAY > 1.5 });
      prevClose = close;
    }
  }
  return out.filter((s) => s.exit <= marketEnd);
}
function runH3() {
  const TARGETS = [["SP500", "equity"], ["NVDA", "equity"], ["GOLD", "cme"], ["CL", "cme"]], SOURCES = ["self", "BTC", "ETH"];
  const T0 = marketStart, T1 = marketEnd, CUT = cut(T0, T1);
  const rows = [];
  for (const [a, kind] of TARGETS) {
    if (!bars[a]) continue;
    for (const s of sessions(kind)) {
      const p0 = px(a, s.entry), p1 = px(a, s.exit); if (!p0 || !p1) continue;
      const y = Math.log(p1 / p0), xs = {};
      for (const src of SOURCES) { const k = src === "self" ? a : src, c0 = px(k, s.closeAt), c1 = px(k, s.entry); xs[src] = c0 && c1 ? Math.log(c1 / c0) : null; }
      rows.push({ asset: a, t: s.entry, oos: s.entry >= CUT, weekend: s.weekend, y, ...xs });
    }
  }
  // règle : sens = signe(x) × s (s = +1 continuation, −1 retournement), seuil |x| > q ; s et q choisis dans l'échantillon
  const Q = [0, 0.0025, 0.005, 0.01];
  const trade = (list, src, s, q) => list.filter((r) => r[src] != null && Math.abs(r[src]) > q).map((r) => ({ t: r.t, ret: s * Math.sign(r[src]) * r.y - PERP_RT, gross: s * Math.sign(r[src]) * r.y }));
  const combos = [];
  for (const src of SOURCES) for (const s of [1, -1]) for (const q of Q) { const tr = trade(rows.filter((r) => !r.oos), src, s, q); const S = summarize(tr); if (S.n >= 8) combos.push({ src, s, q, n: S.n, pf: S.pf, meanRet: S.meanRet }); }
  combos.sort((a, b) => (b.pf ?? 0) - (a.pf ?? 0));
  const best = combos[0] ?? { src: "self", s: 1, q: 0 };
  const oosRows = rows.filter((r) => r.oos), oosTr = trade(oosRows, best.src, best.s, best.q), S = summarize(oosTr), boot = seeds35(oosTr);
  const corr = (list, src) => { const L = list.filter((r) => r[src] != null); if (L.length < 4) return null; const mx = mean(L.map((r) => r[src])), my = mean(L.map((r) => r.y));
    const cov = L.reduce((a, r) => a + (r[src] - mx) * (r.y - my), 0), vx = L.reduce((a, r) => a + (r[src] - mx) ** 2, 0), vy = L.reduce((a, r) => a + (r.y - my) ** 2, 0); return vx > 0 && vy > 0 ? r4(cov / Math.sqrt(vx * vy)) : null; };

  // funding : AR(1) estimé dans l'échantillon, demi-vie, filtre « funding attendu sur la demi-vie > 2 × frais aller-retour »
  const FUND = ["BTC", "ETH", "SOL", "GOLD", "CL", "SP500", "NVDA"], fund = [];
  for (const a of FUND) {
    const B = bars[a]; if (!B) continue;
    const f = B.map((b) => b.f), isN = B.filter((b) => b.t + H <= CUT).length;
    const x = f.slice(0, isN - 1), y = f.slice(1, isN); if (x.length < 50 || x.some((v) => v == null)) continue;
    const mx = mean(x), my = mean(y), phi = x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0) / x.reduce((a, v) => a + (v - mx) ** 2, 0), mu = my - phi * mx, fbar = mu / (1 - phi);
    // φ ≥ 0,999 : funding par paliers, persistance quasi unitaire → demi-vie plus longue que la période, prévision « marche aléatoire »
    const unit = !(phi < 0.999), half = phi > 0 && !unit ? -Math.log(2) / Math.log(phi) : null, Hh = Math.max(1, Math.min(72, Math.round(half ?? 72)));
    const expected = (ft) => (unit ? ft * Hh : fbar * Hh + (ft - fbar) * (phi * (1 - phi ** Hh)) / (1 - phi));
    let maxE = 0;
    const all = [], filt = [];
    for (let i = isN; i + Hh < B.length; i += Hh) {            // blocs non chevauchants de la durée de la demi-vie, hors échantillon
      const ft = f[i]; if (ft == null || ft === 0) continue;
      const dir = -Math.sign(ft);                               // funding positif : les longs paient, on est vendeur
      const ret = Math.log(B[i + Hh].c / B[i].c), recv = -dir * f.slice(i + 1, i + 1 + Hh).reduce((a, v) => a + (v ?? 0), 0);
      const tr = { t: B[i].t, ret: dir * ret + recv - PERP_RT, carry: recv };
      all.push(tr); maxE = Math.max(maxE, Math.abs(expected(ft))); if (Math.abs(expected(ft)) > 2 * PERP_RT) filt.push(tr);
    }
    fund.push({ asset: a, phi1: Math.round(phi * 1e6) / 1e6, unitRoot: unit, halfLifeH: half == null ? "> période" : r4(half), holdH: Hh, meanHourlyBps: r4(mean(x) * 1e4),
      oosAll: summarize(all), oosFiltered: summarize(filt), carryMeanBps: r4(mean(all.map((t) => t.carry)) * 1e4), maxExpectedBps: r4(maxE * 1e4), thresholdBps: r4(2 * PERP_RT * 1e4) });
  }
  const filtN = fund.reduce((a, x) => a + x.oosFiltered.n, 0);
  return {
    hypothesis: "H3 · transmission week-end / hors séance → 8 premières heures de réouverture ; persistance AR(1) du funding",
    period: { from: iso(T0), cut: iso(CUT), to: iso(T1) },
    gap: { sessions: rows.length, oosSessions: oosRows.length, weekendSessions: rows.filter((r) => r.weekend).length, weekendSessionsOos: oosRows.filter((r) => r.weekend).length,
      chosenInSample: best, inSampleTop: combos.slice(0, 5), oos: S, oosGrossMeanRet: r4(mean(oosTr.map((t) => t.gross))), bootstrap35: boot,
      correlations: Object.fromEntries(SOURCES.map((src) => [src, { all: corr(rows, src), weekend: corr(rows.filter((r) => r.weekend), src), nWeekend: rows.filter((r) => r.weekend && r[src] != null).length }])),
      oosTrades: keep(oosTr, ["t", "ret", "gross"]) },
    funding: { assets: fund, roundTripCost: PERP_RT, filteredTradesOos: filtN },
    verdict: verdict(S, boot),
    subVerdicts: { sessionGap: verdict(S, boot), fundingFilter: filtN < 5 ? "REJETER" : "EN OBSERVATION" },
  };
}

/* ---------- exécution ---------- */
const started = Date.now();
const report = { generatedAt: new Date().toISOString(), source: DATA ? DATA : `${REF} (git show)`, data: { pmHistoryAt: pmh.updatedAt, pmContracts: contracts.length, pmFrom: iso(pmStart), pmTo: iso(pmEnd), marketFrom: iso(marketStart), marketTo: iso(marketEnd) },
  costs: { pmMaxSpread: PM_MAX, pmFee: PM_FEE, perpRoundTrip: PERP_RT, sprMaxAgeH: SPR_MAX_AGE / H, stakeUsd: STAKE, split: SPLIT },
  H1: runH1(), H2: runH2(), H3: runH3() };
report.ms = Date.now() - started;
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
const line = (k, x) => { const s = x.oos?.net ?? x.modelGap?.oos ?? x.gap?.oos ?? x.oos; return `${k.padEnd(3)} n=${String(s?.n ?? "—").padStart(4)}  net=${String(s?.netUsd ?? "—").padStart(9)} $  PF=${String(s?.pf ?? "—").padStart(6)}  PSR=${String(s?.psr ?? "—").padStart(6)}  DD=${String(s?.maxDDUsd ?? "—").padStart(7)} $  → ${x.verdict}`; };
console.log(`Banc alpha · ${report.source} · pm ${report.data.pmFrom} → ${report.data.pmTo} · ${report.ms} ms`);
for (const k of ["H1", "H2", "H3"]) console.log(line(k, report[k]), report[k].subVerdicts ? " · " + Object.entries(report[k].subVerdicts).map(([a, b]) => `${a} : ${b}`).join(" · ") : "");
if (!OUT) console.log("(--out=rapport.json pour le détail complet)");
