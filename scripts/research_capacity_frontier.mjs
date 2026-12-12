// Banc « frontière de capacité » : le même signal de déséquilibre rapporte-t-il plus, net de coûts, sur la couronne
// intermédiaire des perps Hyperliquid (rangs > 5 mais éligibles) que sur le top 5 et sur la queue illiquide ?
//   node scripts/research_capacity_frontier.mjs                 télécharge (API publique) puis met en cache
//   … --days=180                                                profondeur d'historique (heures de bougies : ≤ 5 000)
//   … --cache=<dir>                                             cache (défaut data/cache/capacity_frontier, hors git)
//   … --offline                                                 n'utilise que le cache
//   … --out=<fichier.json>                                      rapport complet ; sinon tableau seul
//   … --decompose                                               matrice 2 × 2 (tous sens / short seul × sans filtre /
//                                                               part de saut ex-ante ≤ 0,35 sur les 48 rendements
//                                                               horaires antérieurs à l'entrée), frontière et top5
//                                                               (avec --offline : relit le cache sans télécharger)
//   … --hamilton                                                short seul sur la frontière : sans filtre, filtre causal
//                                                               de Hamilton P(désendettement) ≥ 0,65 (panier top5),
//                                                               puis + semi-variance signée ≤ 0,25 sur 48 h ; placebo par
//                                                               500 rotations circulaires (≥ 14 jours, graine fixe)
//   … --cgm-audit                                               inclut --hamilton : IC à double regroupement (jour UTC ×
//                                                               actif, Cameron-Gelbach-Miller), N_eff de Kish et verdict
//                                                               corrigé des variantes (a)(b)(c) ; portefeuille transversal
//                                                               neutre en dollar sur la frontière (quintiles de funding)
//
// Lecture seule : API publique Hyperliquid (metaAndAssetCtxs, candleSnapshot 1 h, fundingHistory, l2Book), aucune clé,
// rien n'est écrit dans state. Règles :
//   · univers : perps crypto listés sur le dex principal au moment du téléchargement (les perps radiés manquent : biais
//     du survivant, favorable à la queue) ;
//   · strates recalculées chaque jour à 00:00 UTC sur les 7 jours précédents seulement (volume journalier moyen, rang
//     parmi tous les perps ayant l'historique, volatilité, saut du centile 99) et appliquées aux 24 heures suivantes ;
//   · coûts d'un ticket de 1 000 € : frais taker aller-retour 0,09 %, deux demi-spreads (carnet relevé au téléchargement :
//     l'historique des spreads n'est pas public), deux impacts c·σ·√(Q/V) avec c = 0,7 ;
//   · signal identique sur toutes les strates (FRONTIER_SIGNAL, figé a priori) : l'historique d'open interest n'est pas
//     public, la contraction est donc approchée par le dégonflement du funding ;
//   · témoin : pour chaque trade, la moyenne des autres perps de la même strate, même heure, même sens, même tenue
//     (sépare le signal de la dérive du marché) ;
//   · découpage chronologique 60 / 40 sur l'heure d'entrée, 35 graines = 35 bootstraps par blocs journaliers ;
//   · sauts : seuil commun = centile 99 groupé des |rendements horaires| de la période d'apprentissage, toutes strates.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  scoreCapacityTier, partitionLiquidityFrontier, stratumOf, trailingFeatures, detectFundingUnwind, netTradeReturn,
  percentile, fundingZ, FRONTIER_SIGNAL,
} from "../lib/capacity_frontier.mjs";
import { profitFactor, psr, maxDrawdown } from "../lib/barrier_edge.mjs";
import { exAnteJumpShare, pastLogReturns } from "../lib/jump_regime.mjs";
import { computeTwoWayClusterStats, evaluateFalsificationVerdict } from "../lib/cluster_inference.mjs";
import { computeSignedJumpAsymmetry, hamiltonPath, circularShiftPlacebo, DEFAULT_HAMILTON_PARAMS } from "../lib/regime_hamilton.mjs";

const H = 3600e3, DAY = 86400e3, INFO = "https://api.hyperliquid.xyz/info";
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DAYS = Number(arg("days") || 180), CACHE = arg("cache") || "data/cache/capacity_frontier", OUT = arg("out");
const OFFLINE = process.argv.includes("--offline"), SPLIT = 0.6, TICKET_EUR = 1000, FEE_RT = 0.0009, IMPACT_C = 0.7;
const STRATA = ["top5", "midFrontier", "illiquidTail"];
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : null; };
const r4 = (x) => (x == null || !Number.isFinite(x) ? x ?? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? x ?? null : Math.round(x * 1e6) / 1e6);
const iso = (t) => new Date(t).toISOString().slice(0, 16);
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0Run = Date.now();

/* ---------- téléchargement (API publique) avec cache ---------- */
mkdirSync(join(CACHE, "coins"), { recursive: true });
const cacheFile = (name) => join(CACHE, name);
const readCache = (name) => (existsSync(cacheFile(name)) ? JSON.parse(readFileSync(cacheFile(name), "utf8")) : null);
const writeCache = (name, v) => writeFileSync(cacheFile(name), JSON.stringify(v));
let calls = 0;
async function post(body, tries = 6) {
  if (OFFLINE) throw new Error("hors ligne : donnée absente du cache");
  for (let k = 0; k < tries; k++) {
    calls++;
    const r = await fetch(INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (r?.ok) return r.json();
    await sleep(r?.status === 429 ? 15000 * (k + 1) : 2000 * (k + 1));
  }
  throw new Error(`échec ${body.type} ${body.coin ?? body.req?.coin ?? ""}`);
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }

let meta = readCache("meta.json");
if (!meta && !OFFLINE) {
  const [m, ctx] = await post({ type: "metaAndAssetCtxs" });
  let eurusd = null;
  try { const [mx, cx] = await post({ type: "metaAndAssetCtxs", dex: "xyz" }); const i = mx.universe.findIndex((u) => u.name === "xyz:EUR"); if (i >= 0) eurusd = Number(cx[i].markPx) || null; } catch {}
  meta = { at: Date.now(), eurusd, coins: m.universe.map((u, i) => ({ coin: u.name, delisted: !!u.isDelisted, dayNtlVlm: Number(ctx[i]?.dayNtlVlm) || 0, oiUsd: (Number(ctx[i]?.openInterest) || 0) * (Number(ctx[i]?.markPx) || 0), funding: Number(ctx[i]?.funding) || 0 })).filter((c) => !c.delisted) };
  writeCache("meta.json", meta);
}
if (!meta) throw new Error("cache vide : relancer sans --offline");
const EURUSD = Number(arg("eurusd")) || meta.eurusd || 1.1, ORDER_USD = TICKET_EUR * EURUSD;
const END = Math.floor(meta.at / H) * H, START = END - DAYS * DAY;
const COINS = meta.coins.map((c) => c.coin);

let books = readCache("books.json") ?? {};
const missingBooks = COINS.filter((c) => !(c in books));
if (missingBooks.length && !OFFLINE) {
  await pool(missingBooks, 4, async (coin) => {
    try { const b = await post({ type: "l2Book", coin }); const bid = Number(b.levels?.[0]?.[0]?.px), ask = Number(b.levels?.[1]?.[0]?.px); books[coin] = bid > 0 && ask > bid ? (ask - bid) / (ask + bid) : null; } catch { books[coin] = null; }
  });
  writeCache("books.json", books);
}

let done = 0;
const DATA = await pool(COINS, 3, async (coin) => {
  const f = `coins/${coin.replace(/[^A-Za-z0-9_-]/g, "_")}.json`;
  let d = readCache(f);
  if (!d || d.start > START || d.end < END) {
    if (OFFLINE) return null;
    const candles = await post({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: START, endTime: END } });
    const funding = []; let from = START;
    for (let k = 0; k < 40; k++) {
      const page = await post({ type: "fundingHistory", coin, startTime: from, endTime: END });
      if (!Array.isArray(page) || !page.length) break;
      funding.push(...page.map((x) => [x.time, Number(x.fundingRate)]));
      if (page.length < 500) break;
      from = page.at(-1).time + 1;
    }
    d = { coin, start: START, end: END, candles: (candles ?? []).map((c) => [c.t, Number(c.c), Number(c.v)]), funding };
    writeCache(f, d);
  }
  if (++done % 20 === 0) console.error(`… ${done}/${COINS.length} perps (${calls} appels)`);
  return d;
});

/* ---------- grille horaire alignée sur les clôtures ---------- */
const NH = Math.round((END - START) / H) + 1, hourAt = (i) => START + i * H, idxOf = (T) => Math.round((T - START) / H);
const series = new Map();
for (const d of DATA) {
  if (!d?.candles?.length) continue;
  const close = new Float64Array(NH).fill(NaN), notional = new Float64Array(NH).fill(NaN), funding = new Float64Array(NH).fill(NaN);
  for (const [t, c, v] of d.candles) { const i = idxOf(t + H); if (i >= 0 && i < NH && c > 0) { close[i] = c; notional[i] = v * c; } }   // bougie ouverte à t, close à t + 1 h
  for (const [t, f] of d.funding) { const i = Math.floor((t - START) / H); if (i >= 0 && i < NH && Number.isFinite(f)) funding[i] = f; }   // taux versé à l'heure pleine, connu à cette heure
  // trous de prix d'une heure : dernier cours connu (pas de volume) ; le funding manquant reste NaN
  for (let i = 1; i < NH; i++) if (!Number.isFinite(close[i]) && Number.isFinite(close[i - 1])) { close[i] = close[i - 1]; notional[i] = 0; }
  series.set(d.coin, { close, notional, funding, halfSpread: books[d.coin] ?? null });
}
const CUT = START + SPLIT * (END - START);

/* ---------- strates journalières (connues à 00:00 UTC, appliquées aux 24 heures suivantes) ---------- */
const days = [];
for (let T = Math.ceil((START + 7 * DAY) / DAY) * DAY; T < END; T += DAY) {
  const i = idxOf(T), assets = [];
  for (const [coin, s] of series) {
    const f = trailingFeatures(s.close, s.notional, i, { window: 168, minBars: 120 });
    if (f && s.halfSpread != null) assets.push({ symbol: coin, ...f, halfSpread: s.halfSpread });
  }
  const P = partitionLiquidityFrontier(assets, { orderUsd: ORDER_USD, feeRoundTrip: FEE_RT, impactCoeff: IMPACT_C, now: T });
  const map = new Map();
  for (const s of [...P.top5, ...P.midFrontier, ...P.illiquidTail]) map.set(s.symbol, { ...s, stratum: stratumOf(s) });
  days.push({ T, map, counts: { top5: P.top5.length, midFrontier: P.midFrontier.length, illiquidTail: P.illiquidTail.length } });
}
const dayOf = (T) => { let lo = 0, hi = days.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (days[m].T <= T) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 0 && T - days[k].T < DAY ? days[k] : null; };

/* ---------- trades du signal ---------- */
const hold = FRONTIER_SIGNAL.hold;
function tradeAt(s, i, dir, info) {
  const j = i + hold; if (j >= NH) return null;
  const entryPx = s.close[i], exitPx = s.close[j];
  let fsum = 0, nf = 0; for (let k = i + 1; k <= j; k++) if (Number.isFinite(s.funding[k])) { fsum += s.funding[k]; nf++; }
  if (nf < hold * 0.8) return null;
  const r = netTradeReturn({ dir, entryPx, exitPx, fundingSum: fsum * hold / nf, feeRoundTrip: FEE_RT, halfSpread: info.halfSpread, impactOneWay: info.impactOneWay });
  return r && Number.isFinite(r.net) ? r : null;
}
const trades = [];
for (const [coin, s] of series) {
  for (const ev of detectFundingUnwind(Array.from(s.funding))) {
    const T = hourAt(ev.iEntry), day = dayOf(T), info = day?.map.get(coin);
    if (!info) continue;
    const r = tradeAt(s, ev.iEntry, ev.dir, info); if (!r) continue;
    // témoin : autres perps de la même strate, même heure, même sens, même tenue, mêmes coûts propres
    const ctl = [];
    for (const [c2, i2] of day.map) if (c2 !== coin && i2.stratum === info.stratum) { const s2 = series.get(c2), r2 = s2 && tradeAt(s2, ev.iEntry, ev.dir, i2); if (r2) ctl.push(r2.net); }
    // saut pendant la tenue : un |rendement horaire| au-delà du seuil commun (fixé plus bas, après coup sur la seule
    // période d'apprentissage) ; on garde le plus grand mouvement défavorable et le plus grand absolu
    let maxAbs = 0, maxAdverse = 0;
    for (let k = ev.iEntry + 1; k <= ev.iEntry + hold; k++) { const a = s.close[k - 1], b = s.close[k]; if (a > 0 && b > 0) { const x = Math.log(b / a); maxAbs = Math.max(maxAbs, Math.abs(x)); maxAdverse = Math.max(maxAdverse, -ev.dir * x); } }
    trades.push({ coin, t: T, dir: ev.dir, zPeak: r4(ev.zPeak), stratum: info.stratum, rank: info.rank, oos: T >= CUT, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, r6(v)])),
      control: ctl.length ? r6(mean(ctl)) : null, excess: ctl.length ? r6(r.net - mean(ctl)) : null, nControl: ctl.length, maxAbs: r6(maxAbs), maxAdverse: r6(maxAdverse) });
  }
}
trades.sort((a, b) => a.t - b.t);

/* ---------- sauts : fréquence au-delà du centile 99 groupé (apprentissage) ---------- */
const isRets = [];
for (const day of days) if (day.T < CUT) for (const [coin] of day.map) { const s = series.get(coin), i0 = idxOf(day.T); for (let i = i0 + 1; i <= Math.min(NH - 1, i0 + 24); i++) { const a = s.close[i - 1], b = s.close[i]; if (a > 0 && b > 0 && s.notional[i] > 0) isRets.push(Math.abs(Math.log(b / a))); } }
const JUMP = percentile(isRets, 0.99);
function jumpStats(oos) {
  const acc = Object.fromEntries(STRATA.map((k) => [k, { hours: 0, jumps: 0, assetDays: 0, p99: [] }]));
  for (const day of days) {
    if ((day.T >= CUT) !== oos) continue;
    for (const [coin, info] of day.map) {
      const s = series.get(coin), i0 = idxOf(day.T), a = acc[info.stratum]; a.assetDays++; a.p99.push(info.tailJump99);
      for (let i = i0 + 1; i <= Math.min(NH - 1, i0 + 24); i++) { const p = s.close[i - 1], q = s.close[i]; if (p > 0 && q > 0 && s.notional[i] > 0) { a.hours++; if (Math.abs(Math.log(q / p)) > JUMP) a.jumps++; } }
    }
  }
  return Object.fromEntries(STRATA.map((k) => { const a = acc[k]; return [k, { assetDays: a.assetDays, hours: a.hours, jumps: a.jumps, freq: r4(a.hours ? a.jumps / a.hours : null), vsUniform: r4(a.hours ? a.jumps / a.hours / 0.01 : null), medianTailJump99: r4(percentile(a.p99, 0.5)) }]; }));
}

/* ---------- statistiques ---------- */
const skew = (a) => { const m = mean(a), s = sd(a); return a.length > 2 && s > 0 ? a.reduce((x, y) => x + ((y - m) / s) ** 3, 0) / a.length : null; };
function seeds35(list, key = "net") {
  if (list.length < 5) return { seeds: 35, pfAbove1: null, medianPF: null, note: "moins de 5 trades : bootstrap non significatif" };
  const byDay = new Map(); for (const t of list) { const d = Math.floor(t.t / DAY); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t[key]); }
  const dd = [...byDay.values()], pfs = [];
  for (let s = 1; s <= 35; s++) { const u = rng(s), pick = []; for (let k = 0; k < dd.length; k++) pick.push(...dd[Math.floor(u() * dd.length)]); pfs.push(profitFactor(pick) ?? 0); }
  const sorted = pfs.map((x) => (Number.isFinite(x) ? x : 99)).sort((a, b) => a - b);
  return { seeds: 35, pfAbove1: r4(pfs.filter((x) => x > 1).length / 35), medianPF: r4(sorted[17]) };
}
// IC 95 % de la moyenne par bootstrap en blocs journaliers (les trades d'un même jour partagent le même marché)
function dayCI(list, key = "net", B = 2000, seed = 99) {
  const vals = list.map((t) => t[key]).filter(Number.isFinite); if (vals.length < 3) return null;
  const g = new Map(); for (const t of list) if (Number.isFinite(t[key])) { const d = Math.floor(t.t / DAY); if (!g.has(d)) g.set(d, []); g.get(d).push(t[key]); }
  const groups = [...g.values()], u = rng(seed), ms = [];
  for (let b = 0; b < B; b++) { const pick = []; for (let k = 0; k < groups.length; k++) pick.push(...groups[Math.floor(u() * groups.length)]); ms.push(mean(pick)); }
  ms.sort((a, b) => a - b);
  return { days: groups.length, lo: r4(ms[Math.floor(0.025 * B)]), hi: r4(ms[Math.floor(0.975 * B)]) };
}
// différence de moyennes entre deux strates, bootstrap des jours communs à l'une ou l'autre
function diffCI(a, b, B = 2000, seed = 7) {
  if (a.length < 3 || b.length < 3) return null;
  const da = new Map(), db = new Map(), put = (m, t) => { const d = Math.floor(t.t / DAY); if (!m.has(d)) m.set(d, []); m.get(d).push(t.net); };
  a.forEach((t) => put(da, t)); b.forEach((t) => put(db, t));
  const daysAll = [...new Set([...da.keys(), ...db.keys()])], u = rng(seed), ds = [];
  for (let k = 0; k < B; k++) { const pa = [], pb = []; for (let j = 0; j < daysAll.length; j++) { const d = daysAll[Math.floor(u() * daysAll.length)]; pa.push(...(da.get(d) ?? [])); pb.push(...(db.get(d) ?? [])); } if (pa.length && pb.length) ds.push(mean(pa) - mean(pb)); }
  ds.sort((x, y) => x - y);
  return { diff: r4(mean(a.map((t) => t.net)) - mean(b.map((t) => t.net))), lo: r4(ds[Math.floor(0.025 * ds.length)]), hi: r4(ds[Math.floor(0.975 * ds.length)]) };
}
function summarize(list) {
  const net = list.map((t) => t.net), pnlEur = net.map((x) => x * TICKET_EUR), pf = profitFactor(net), ex = list.map((t) => t.excess).filter(Number.isFinite);
  const calm = list.filter((t) => !(t.maxAbs > JUMP)), jumpy = list.filter((t) => t.maxAbs > JUMP);
  return {
    n: list.length, perps: new Set(list.map((t) => t.coin)).size, meanNet: r4(mean(net)), medianNet: r4(percentile(net, 0.5)),
    meanGross: r4(mean(list.map((t) => t.gross))), meanPrice: r4(mean(list.map((t) => t.price))), meanCarry: r6(mean(list.map((t) => t.carry))), meanCost: r4(mean(list.map((t) => t.cost))),
    pf: pf === Infinity ? "∞" : r4(pf), psr: r4(psr(net)), winRate: r4(list.length ? list.filter((t) => t.net > 0).length / list.length : null),
    netEur: r4(pnlEur.reduce((a, b) => a + b, 0)), maxDDEur: r4(maxDrawdown(pnlEur)), worst: r4(net.length ? Math.min(...net) : null), best: r4(net.length ? Math.max(...net) : null), skew: r4(skew(net)),
    ci: dayCI(list), meanExcessVsControl: r4(mean(ex)), ciExcess: dayCI(list, "excess"),
    jumpTrades: jumpy.length, jumpShare: r4(list.length ? jumpy.length / list.length : null), meanNetJump: r4(mean(jumpy.map((t) => t.net))), meanNetNoJump: r4(mean(calm.map((t) => t.net))),
    bootstrap35: seeds35(list),
  };
}

/* ---------- résultats ---------- */
const by = (oos, k) => trades.filter((t) => t.oos === oos && t.stratum === k);
const result = { inSample: {}, oos: {} };
for (const k of STRATA) { result.inSample[k] = summarize(by(false, k)); result.oos[k] = summarize(by(true, k)); }
const diffs = { midVsTop5: diffCI(by(true, "midFrontier"), by(true, "top5")), midVsTail: diffCI(by(true, "midFrontier"), by(true, "illiquidTail")),
  inSampleMidVsTop5: diffCI(by(false, "midFrontier"), by(false, "top5")), inSampleMidVsTail: diffCI(by(false, "midFrontier"), by(false, "illiquidTail")) };
const jumps = { threshold: r4(JUMP), inSample: jumpStats(false), oos: jumpStats(true) };

// PROMOUVOIR EN D1 : frontière hors échantillon n ≥ 30, PF ≥ 1,15, PSR ≥ 0,9, PF > 1 sur ≥ 80 % des 35 graines, IC de
// l'écart au témoin au-dessus de 0, et différence avec top5 et queue positive ; REJETER : n ≥ 30 et (PF ≤ 1, ou moyenne
// nette ≤ 0, ou l'avantage sur top5 et sur la queue a son IC sous 0) ; sinon EN OBSERVATION.
function decide() {
  const m = result.oos.midFrontier, pf = m.pf === "∞" ? Infinity : m.pf ?? 0;
  if (m.n >= 30 && pf >= 1.15 && (m.psr ?? 0) >= 0.9 && (m.bootstrap35.pfAbove1 ?? 0) >= 0.8 && (m.ciExcess?.lo ?? -1) > 0 && (diffs.midVsTop5?.diff ?? -1) > 0 && (diffs.midVsTail?.diff ?? -1) > 0) return "PROMOUVOIR EN D1";
  if (m.n >= 30 && (pf <= 1 || (m.meanNet ?? 0) <= 0 || ((diffs.midVsTop5?.hi ?? 1) < 0 && (diffs.midVsTail?.hi ?? 1) < 0))) return "REJETER";
  return "EN OBSERVATION";
}
const verdict = decide();
const nNeeded = (() => { const r = by(true, "midFrontier").map((t) => t.net), m = mean(r), s = sd(r); return m > 0 && s > 0 ? Math.ceil((1.645 * s / m) ** 2) : null; })();

// frontière du jour (dernière journée complète) : actifs éligibles hors top 5, gross edge = moyenne brute groupée du signal
// sur la frontière en apprentissage (la même pour tous : le classement ne reflète que les coûts et la queue)
const last = days.at(-1), grossIS = result.inSample.midFrontier.meanGross ?? 0;
const frontierNow = last ? [...last.map.values()].filter((s) => s.stratum === "midFrontier").map((s) => scoreCapacityTier({ ...s, volumeRank: s.rank, grossEdgePerTrade: grossIS }, { orderUsd: ORDER_USD, feeRoundTrip: FEE_RT, impactCoeff: IMPACT_C }))
  .sort((a, b) => b.jumpAdjustedRatio - a.jumpAdjustedRatio).map((s) => ({ symbol: s.symbol, rank: s.rank, volM: r4(s.dailyVolumeUsd / 1e6), halfSpreadBp: r4(s.halfSpread * 1e4), impactBp: r4(s.impactOneWay * 1e4), costBp: r4(s.totalCost * 1e4), participation: r6(s.participation), tailJump99: r4(s.tailJump99), ratio: r4(s.jumpAdjustedRatio) })) : [];

/* ---------- --decompose : matrice 2 × 2, règles fixées avant le calcul ---------- */
// cellules : sens (tous | short seul = excès de funding positif qui dégonfle) × filtre (aucun | jumpShare ex-ante ≤ 0,35,
// BNS sur les 48 rendements horaires qui se terminent à la clôture d'entrée). Le témoin reste celui de chaque trade (pairs
// non filtrés de même strate, heure et sens). PROMOUVOIR EN D1 : borne basse de l'IC 95 % de l'écart au témoin > 0 AVANT
// ET APRÈS la coupure, n ≥ 30 sur chaque période, PF hors échantillon ≥ 1,15 ; REJETER : écart moyen au témoin ≤ 0 sur les
// deux périodes, ou n ≥ 30 hors échantillon et PF ≤ 1 ; sinon EN OBSERVATION.
const DECOMPOSE = process.argv.includes("--decompose"), GATE = { lookback: 48, minN: 24, maxJumpShare: 0.35 };
function topDaysShare(list) {
  const g = new Map(); for (const t of list) { const d = Math.floor(t.t / DAY); g.set(d, (g.get(d) ?? 0) + t.net); }
  const tot = [...g.values()].reduce((a, b) => a + b, 0);
  return tot > 0 ? r4([...g.values()].sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0) / tot) : null;
}
function cellStats(list) {
  const net = list.map((t) => t.net), pf = profitFactor(net), ex = list.map((t) => t.excess).filter(Number.isFinite);
  return { n: list.length, meanNet: r4(mean(net)), meanExcess: r4(mean(ex)), ciExcess: dayCI(list, "excess"), pf: pf === Infinity ? "∞" : r4(pf),
    maxDDEur: r4(maxDrawdown(net.map((x) => x * TICKET_EUR))), top5DaysShare: topDaysShare(list), tailShare: r4(list.length ? list.filter((t) => t.maxAbs > JUMP).length / list.length : null),
    worst: r4(net.length ? Math.min(...net) : null), meanJumpShare: r4(mean(list.map((t) => t.jumpShareExAnte).filter(Number.isFinite))) };
}
function cellVerdict(is, oos) {
  const pf = oos.pf === "∞" ? Infinity : oos.pf ?? 0;
  if (is.n >= 30 && oos.n >= 30 && (is.ciExcess?.lo ?? -1) > 0 && (oos.ciExcess?.lo ?? -1) > 0 && pf >= 1.15) return "PROMOUVOIR EN D1";
  if (((is.meanExcess ?? 0) <= 0 && (oos.meanExcess ?? 0) <= 0) || (oos.n >= 30 && pf <= 1)) return "REJETER";
  return "EN OBSERVATION";
}
let decompose = null;
if (DECOMPOSE) {
  for (const t of trades) { const s = series.get(t.coin); t.jumpShareExAnte = r4(exAnteJumpShare(s.close, idxOf(t.t), GATE)); }
  const cells = [["tous sens · sans filtre", () => true], ["tous sens · saut ex-ante ≤ 0,35", (t) => t.jumpShareExAnte != null && t.jumpShareExAnte <= GATE.maxJumpShare],
    ["short seul · sans filtre", (t) => t.dir === -1], ["short seul · saut ex-ante ≤ 0,35", (t) => t.dir === -1 && t.jumpShareExAnte != null && t.jumpShareExAnte <= GATE.maxJumpShare]];
  decompose = { gate: GATE, strata: {} };
  for (const k of ["midFrontier", "top5"]) {
    decompose.strata[k] = cells.map(([label, keep]) => {
      const is = cellStats(by(false, k).filter(keep)), oos = cellStats(by(true, k).filter(keep));
      return { cell: label, inSample: is, oos, verdict: cellVerdict(is, oos) };
    });
  }
  const mf = by(false, "midFrontier").concat(by(true, "midFrontier"));
  decompose.gateRejected = { midFrontier: r4(mf.filter((t) => !(t.jumpShareExAnte != null && t.jumpShareExAnte <= GATE.maxJumpShare)).length / Math.max(1, mf.length)) };
}

/* ---------- --hamilton : régime causal de désendettement × semi-variance signée, placebo circulaire ---------- */
// Règles fixées avant le calcul. Rendement du jour k = moyenne équipondérée des log-rendements [T(k−1), T(k)] des membres
// du top5 du jour k − 1 (strate connue à T(k−1)) ; le filtre (paramètres DEFAULT_HAMILTON_PARAMS, départ 0,5) avance d'un
// pas à T(k) et sa probabilité filtrée sert aux seules entrées du jour k, toutes à T ≥ T(k). Semi-variance signée : 48
// rendements horaires qui se terminent à la clôture d'entrée. Placebo : la série journalière P(désendettement) est tournée
// circulairement (décalage uniforme dans [14, n − 14] jours, 500 rotations, graine 20261212) ; statistique = écart moyen au
// témoin des shorts autorisés de la période, indéfinie sous 10 trades ; p = (1 + #{placebo ≥ réel}) / (1 + #valides).
// PROMOUVOIR EN D1 : borne basse de l'IC > 0 avant ET après la coupure, n ≥ 30 sur chaque période, p placebo < 0,05 avant
// ET après, rendement net moyen ≥ 0 avant la coupure. REJETER : p ≥ 0,05 et rendement net < 0 avant la coupure, ou écart
// au témoin ≤ 0 sur les deux périodes. Sinon EN OBSERVATION. grossEdge n'est jamais relevé par ce banc.
const CGM_AUDIT = process.argv.includes("--cgm-audit"), HAMILTON = CGM_AUDIT || process.argv.includes("--hamilton"), HG = { minDelev: 0.65, maxUp: 0.25, lookback: 48, rotations: 500, minShift: 14, seed: 20261212, minN: 10 };
let hamilton = null, hamShorts = null, hamPDel = null, hamKeeps = null;
if (HAMILTON) {
  const basket = days.map((d, k) => {
    if (!k) return NaN;
    const prev = days[k - 1], i0 = idxOf(prev.T), i1 = idxOf(d.T), rs = [];
    for (const [coin, info] of prev.map) if (info.stratum === "top5") { const s = series.get(coin), a = s.close[i0], b = s.close[i1]; if (a > 0 && b > 0) rs.push(Math.log(b / a)); }
    return rs.length ? mean(rs) : NaN;
  });
  const path = hamiltonPath(basket, DEFAULT_HAMILTON_PARAMS), pDel = path.map((s) => s.pDeleveraging);
  const dayIdx = (T) => { const d = dayOf(T); return d ? days.indexOf(d) : -1; };
  const shorts = trades.filter((t) => t.stratum === "midFrontier" && t.dir === -1).map((t) => {
    const s = series.get(t.coin), k = dayIdx(t.t);
    return { ...t, dayK: k, sjr: r4(computeSignedJumpAsymmetry(pastLogReturns(s.close, idxOf(t.t), HG.lookback)).signedJumpRatio) };
  }).filter((t) => t.dayK >= 0);
  const cells = [["(a) short seul · sans filtre", () => true], ["(b) short + P(désendettement) ≥ 0,65", (t, p) => p[t.dayK] >= HG.minDelev],
    ["(c) (b) + semi-variance signée ≤ 0,25", (t, p) => p[t.dayK] >= HG.minDelev && t.sjr <= HG.maxUp], ["hors régime : short + P < 0,65", (t, p) => !(p[t.dayK] >= HG.minDelev)]];
  const placebo = (keep, oos) => circularShiftPlacebo(pDel, (p) => { const ex = shorts.filter((t) => t.oos === oos && keep(t, p)).map((t) => t.excess).filter(Number.isFinite); return ex.length >= HG.minN ? mean(ex) : NaN; },
    { rotations: HG.rotations, minShift: HG.minShift, seed: HG.seed });
  const pl = (x) => x && { real: r4(x.real), p: r4(x.p), valid: x.valid, undefined: x.undefinedCount, q50: r4(x.q50), q95: r4(x.q95) };
  const rows = cells.map(([label, keep], ci) => {
    const is = cellStats(shorts.filter((t) => !t.oos && keep(t, pDel))), oos = cellStats(shorts.filter((t) => t.oos && keep(t, pDel)));
    const pIS = ci === 0 ? null : placebo(keep, false), pOOS = ci === 0 ? null : placebo(keep, true);
    let verdict = null;
    if (ci === 1 || ci === 2) {
      const promote = is.n >= 30 && oos.n >= 30 && is.ciExcess?.lo > 0 && oos.ciExcess?.lo > 0 && pIS?.p < 0.05 && pOOS?.p < 0.05 && is.meanNet >= 0;
      const reject = (!(pIS?.p < 0.05) && !(pOOS?.p < 0.05) && is.meanNet < 0) || ((is.meanExcess ?? 0) <= 0 && (oos.meanExcess ?? 0) <= 0);
      verdict = promote ? "PROMOUVOIR EN D1" : reject ? "REJETER" : "EN OBSERVATION";
    }
    return { cell: label, inSample: is, oos, placeboIS: pl(pIS), placeboOOS: pl(pOOS), verdict };
  });
  const daysIS = days.filter((d) => d.T < CUT).length, delevIS = days.filter((d, k) => d.T < CUT && pDel[k] >= HG.minDelev).length, delevOOS = days.filter((d, k) => d.T >= CUT && pDel[k] >= HG.minDelev).length;
  const cumIS = basket.reduce((a, r, k) => a + (days[k].T < CUT && Number.isFinite(r) ? r : 0), 0), cumOOS = basket.reduce((a, r, k) => a + (days[k].T >= CUT && Number.isFinite(r) ? r : 0), 0);
  hamShorts = shorts; hamPDel = pDel; hamKeeps = cells;
  hamilton = { gate: HG, params: DEFAULT_HAMILTON_PARAMS, regimeDays: { inSample: [delevIS, daysIS], oos: [delevOOS, days.length - daysIS] },
    top5Basket: { cumLogIS: r4(cumIS), cumLogOOS: r4(cumOOS) }, rows,
    path: days.map((d, k) => ({ day: iso(d.T).slice(0, 10), r: r6(basket[k]), pDel: r4(pDel[k]) })) };
}

/* ---------- --cgm-audit : inférence à double regroupement et portefeuille neutre en dollar ---------- */
// Règles fixées avant le calcul. Statistique : écart au témoin (et rendement net) par trade, regroupé par jour UTC d'entrée
// et par actif ; IC 95 % = moyenne ± 1,96 · √Var_CGM ; verdict = evaluateFalsificationVerdict (N_eff min ≥ 20, p placebo
// de la période après coupure quand il existe). Portefeuille neutre en dollar : chaque jour à 00:00 UTC, parmi les actifs de
// la frontière du jour dont le z du funding (fenêtre 168 h, connu à l'heure pleine) existe, au moins 10 : short à poids
// égaux sur le quintile supérieur (500 €), long à poids égaux sur le quintile inférieur (500 €), tenue 24 h, coûts complets
// de chaque jambe (impact compté au ticket entier : prudent) et funding net ; rendement rapporté aux 1 000 € engagés.
// Clôture de la piste si l'IC du portefeuille ne bat zéro ni avant ni après la coupure.
let cgmAudit = null;
if (CGM_AUDIT) {
  const day = (t) => Math.floor(t.t / DAY), sym = (t) => t.coin;
  const st = (list, key) => { const r = computeTwoWayClusterStats(list, { valueFn: (t) => t[key], timeKeyFn: day, entityKeyFn: sym });
    return { n: r.n, mean: r4(r.mean), se: r4(r.se), lo: r4(r.ci95Low), hi: r4(r.ci95High), tStat: r4(r.tStat), days: r.timeClusters, assets: r.entityClusters, nEffTime: r4(r.nEffTime), nEffEntity: r4(r.nEffEntity), nEffMin: r4(r.nEffMin),
      ci95Low: r.ci95Low, ci95High: r.ci95High, nEffMinRaw: r.nEffMin }; };
  const pub = ({ ci95Low, ci95High, nEffMinRaw, ...x }) => x;
  const cells = hamKeeps.slice(0, 3).map(([label, keep], ci) => {
    const pre = hamShorts.filter((t) => !t.oos && keep(t, hamPDel)), post = hamShorts.filter((t) => t.oos && keep(t, hamPDel));
    const exPre = st(pre, "excess"), exPost = st(post, "excess"), netPre = st(pre, "net"), netPost = st(post, "net");
    const p = ci === 0 ? null : hamilton.rows[ci].placeboOOS?.p ?? null;
    const v = evaluateFalsificationVerdict({ pre: { ci95Low: exPre.ci95Low, ci95High: exPre.ci95High, nEffMin: exPre.nEffMinRaw }, post: { ci95Low: exPost.ci95Low, ci95High: exPost.ci95High, nEffMin: exPost.nEffMinRaw }, placeboPValue: p });
    const iidPost = (() => { const x = post.map((t) => t.excess).filter(Number.isFinite), m = mean(x), s = sd(x); return x.length > 1 ? { lo: r4(m - 1.96 * s / Math.sqrt(x.length)), hi: r4(m + 1.96 * s / Math.sqrt(x.length)) } : null; })();
    return { cell: label, placeboP: p, excess: { pre: pub(exPre), post: pub(exPost) }, net: { pre: pub(netPre), post: pub(netPost) }, iidPostExcess: iidPost, ...v };
  });
  // portefeuille transversal neutre en dollar
  const port = [];
  for (const d of days) {
    const i = idxOf(d.T), elig = [];
    for (const [coin, info] of d.map) if (info.stratum === "midFrontier") { const z = fundingZ(Array.from(series.get(coin).funding), i); if (Number.isFinite(z)) elig.push({ coin, info, z }); }
    if (elig.length < 10) continue;
    elig.sort((a, b) => b.z - a.z);
    const q = Math.max(1, Math.floor(elig.length / 5)), shortLeg = elig.slice(0, q), longLeg = elig.slice(-q);
    const leg = (L, dir) => { const r = L.map((e) => tradeAt(series.get(e.coin), i, dir, e.info)).filter(Boolean); return r.length === L.length ? { net: mean(r.map((x) => x.net)), gross: mean(r.map((x) => x.gross ?? NaN)), cost: mean(r.map((x) => x.cost ?? NaN)) } : null; };
    const s = leg(shortLeg, -1), l = leg(longLeg, 1);
    if (!s || !l) continue;
    port.push({ t: d.T, coin: "PORTEFEUILLE", oos: d.T >= CUT, n: elig.length, q, net: 0.5 * s.net + 0.5 * l.net, gross: 0.5 * s.gross + 0.5 * l.gross, cost: 0.5 * s.cost + 0.5 * l.cost, shortNet: s.net, longNet: l.net, shorts: shortLeg.map((e) => e.coin), longs: longLeg.map((e) => e.coin) });
  }
  const pst = (list) => { const r = st(list, "net"), pf = profitFactor(list.map((x) => x.net)); return { ...pub(r), pf: pf === Infinity ? "∞" : r4(pf), maxDDEur: r4(maxDrawdown(list.map((x) => x.net * TICKET_EUR))), shortLeg: r4(mean(list.map((x) => x.shortNet))), longLeg: r4(mean(list.map((x) => x.longNet))), meanAssets: r4(mean(list.map((x) => x.n))),
    // rendement brut (prix + funding) et coût déduit : un aller-retour complet par jambe, pondéré 50/50 sur les 1 000 € engagés
    grossMean: r4(mean(list.map((x) => x.gross))), costMean: r4(mean(list.map((x) => x.cost))) }; };
  const pPre = pst(port.filter((x) => !x.oos)), pPost = pst(port.filter((x) => x.oos));
  const beatsPre = pPre.lo > 0, beatsPost = pPost.lo > 0;
  cgmAudit = { rule: { minEffectiveN: 20, z: 1.96 }, cells,
    dollarNeutral: { pre: pPre, post: pPost, days: port.length, closed: !beatsPre && !beatsPost,
      decision: !beatsPre && !beatsPost ? "PISTE CLOSE : funding directionnel sur la frontière, grossEdge maintenu à 0" : beatsPre && beatsPost ? "BAT ZÉRO DES DEUX CÔTÉS" : "BAT ZÉRO D'UN SEUL CÔTÉ" } };
}

const report = {
  generatedAt: new Date().toISOString(), source: "API publique Hyperliquid (cache " + CACHE + ")", ms: Date.now() - t0Run, apiCalls: calls,
  window: { start: iso(START), end: iso(END), cut: iso(CUT), days: DAYS }, ticket: { eur: TICKET_EUR, eurusd: r4(EURUSD), usd: r4(ORDER_USD) },
  costs: { feeRoundTrip: FEE_RT, impactCoeff: IMPACT_C, spread: "demi-spread du carnet au téléchargement (constant)" },
  signal: { ...FRONTIER_SIGNAL, direction: "contre la foule", oiProxy: "dégonflement du funding (pas d'historique public d'open interest)" },
  universe: { perps: series.size, withSpread: [...series.values()].filter((s) => s.halfSpread != null).length, stratumDaysMean: Object.fromEntries(STRATA.map((k) => [k, r4(mean(days.map((d) => d.counts[k])))])) },
  result, diffs, jumps, verdict, nNeededOosMid: nNeeded, frontierNow, decompose, hamilton, cgmAudit, trades,
};
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1));

const pad = (s, n) => String(s ?? "—").padStart(n);
console.log(`Banc frontière de capacité · ${report.window.start} → ${report.window.end} · coupure ${report.window.cut} · ${series.size} perps · ticket ${TICKET_EUR} € = ${r4(ORDER_USD)} $ · ${report.ms} ms`);
console.log("strate         période  n     moyNette  IC95            vsTémoin  PF      PSR    graines  sauts%  moySansSaut");
for (const k of STRATA) for (const [lab, R] of [["appr.", result.inSample[k]], ["HORS", result.oos[k]]])
  console.log(`${k.padEnd(14)} ${lab.padEnd(7)} ${pad(R.n, 4)} ${pad(R.meanNet, 9)}  ${R.ci ? `[${R.ci.lo}, ${R.ci.hi}]` : "—"}`.padEnd(70) + `${pad(R.meanExcessVsControl, 8)}  ${pad(R.pf, 6)}  ${pad(R.psr, 5)}  ${pad(R.bootstrap35.pfAbove1, 6)}  ${pad(R.jumpShare, 6)}  ${pad(R.meanNetNoJump, 8)}`);
console.log(`écart HORS : frontière − top5 ${JSON.stringify(diffs.midVsTop5)} · frontière − queue ${JSON.stringify(diffs.midVsTail)}`);
console.log(`sauts > ${r4(JUMP)} (p99 groupé) HORS : ` + STRATA.map((k) => `${k} ${jumps.oos[k].freq} (×${jumps.oos[k].vsUniform})`).join(" · "));
console.log(`verdict : ${verdict}`);
if (cgmAudit) {
  console.log("\nAudit CGM (regroupement jour UTC × actif) · écart au témoin");
  console.log("cellule                                   période  n     moyenne   IC95 CGM            IC95 iid            N_eff jour  N_eff actif  verdict");
  for (const c of cgmAudit.cells) for (const [lab, R] of [["appr.", c.excess.pre], ["HORS", c.excess.post]])
    console.log(`${c.cell.padEnd(41)} ${lab.padEnd(7)} ${pad(R.n, 4)} ${pad(R.mean, 8)}   ${`[${R.lo}, ${R.hi}]`.padEnd(19)} ${(lab === "HORS" && c.iidPostExcess ? `[${c.iidPostExcess.lo}, ${c.iidPostExcess.hi}]` : "").padEnd(19)} ${pad(R.nEffTime, 9)}  ${pad(R.nEffEntity, 10)}  ${lab === "HORS" ? `${c.verdict} (${c.reason}${c.placeboP != null ? `, p = ${c.placeboP}` : ""})` : ""}`);
  const D0 = cgmAudit.dollarNeutral;
  console.log(`\nPortefeuille neutre en dollar (frontière, quintiles de funding, 500 € + 500 €, 24 h) · ${D0.days} jours`);
  for (const [lab, R] of [["appr.", D0.pre], ["HORS", D0.post]]) console.log(`  ${lab.padEnd(6)} jours ${pad(R.n, 4)} · net moyen ${R.mean} · IC95 CGM [${R.lo}, ${R.hi}] · PF ${R.pf} · DD max ${R.maxDDEur} € · brut moyen ${R.grossMean} · coût déduit ${R.costMean} · jambe short ${R.shortLeg} · jambe long ${R.longLeg} · actifs/jour ${R.meanAssets}`);
  console.log(`  → ${D0.decision}`);
}
if (hamilton) {
  const H0 = hamilton;
  console.log(`\nHamilton causal (panier top5) · jours en désendettement : appr. ${H0.regimeDays.inSample.join(" / ")} · HORS ${H0.regimeDays.oos.join(" / ")} · log-rendement cumulé du panier : appr. ${H0.top5Basket.cumLogIS} · HORS ${H0.top5Basket.cumLogOOS}`);
  console.log("cellule                                   période  n     moyNette  écartTémoin  IC95 (blocs jour)    PF      DDmax€    top5j   p placebo (méd. / q95)");
  for (const c of H0.rows) {
    for (const [lab, R, P] of [["appr.", c.inSample, c.placeboIS], ["HORS", c.oos, c.placeboOOS]])
      console.log(`${c.cell.padEnd(41)} ${lab.padEnd(7)} ${pad(R.n, 4)} ${pad(R.meanNet, 9)}  ${pad(R.meanExcess, 10)}  ${(R.ciExcess ? `[${R.ciExcess.lo}, ${R.ciExcess.hi}]` : "—").padEnd(19)} ${pad(R.pf, 6)}  ${pad(R.maxDDEur, 8)}  ${pad(R.top5DaysShare, 6)}  ${P ? `${P.p} (${P.q50} / ${P.q95}, ${P.valid} valides)` : "—"}`);
    if (c.verdict) console.log(`${"".padEnd(41)} → ${c.verdict}`);
  }
}
if (decompose) {
  console.log(`\nMatrice 2 × 2 (saut ex-ante BNS, ${GATE.lookback} h, seuil ${GATE.maxJumpShare}) · trades frontière écartés par la porte : ${decompose.gateRejected.midFrontier}`);
  console.log("strate       cellule                              période  n     moyNette  écartTémoin  IC95 (blocs jour)    PF      DDmax€    top5j   queue>p99");
  for (const [k, rows] of Object.entries(decompose.strata)) for (const c of rows) {
    for (const [lab, R] of [["appr.", c.inSample], ["HORS", c.oos]])
      console.log(`${k.padEnd(12)} ${c.cell.padEnd(36)} ${lab.padEnd(7)} ${pad(R.n, 4)} ${pad(R.meanNet, 9)}  ${pad(R.meanExcess, 10)}  ${(R.ciExcess ? `[${R.ciExcess.lo}, ${R.ciExcess.hi}]` : "—").padEnd(19)} ${pad(R.pf, 6)}  ${pad(R.maxDDEur, 8)}  ${pad(R.top5DaysShare, 6)}  ${pad(R.tailShare, 6)}`);
    console.log(`${"".padEnd(12)} → ${c.verdict}`);
  }
}
