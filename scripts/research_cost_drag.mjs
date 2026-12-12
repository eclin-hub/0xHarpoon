// Audit de friction et d'allocation des poches (lecture seule) : taxe de rotation, horizon minimal de détention, Kelly
// fractionnaire rétréci sur simplexe plafonné face aux poids actifs, et microstructure d'impact du journal v2.
//   node scripts/research_cost_drag.mjs --cost-audit                lit paper/leagues.json et paper/perp_micro_tape.json sur
//                                                                    origin/state (git show, aucune écriture sur state)
//   … --leagues=<fichier> --tape=<fichier>                           fichiers locaux à la place de origin/state
//   … --out=<fichier.json>                                           rapport complet
// Poches : stratégies en D3 et en D2 (livre D2 de chacune). Coûts : fees et exec journalisés sur chaque trade depuis le
// 11/12/2026, sinon estimés pour les perps (paramètres du simulateur), inconnus pour Polymarket antérieur (AllocCore.costs).
// Kelly : μ_net = rendement journalier moyen du livre, Σ par paires sur les jours communs (≥ 7), κ = 0,25, δ = 0,50,
// réserve 10 %, plafond 40 % ; repère diagnostique, les poids actifs ne sont jamais modifiés.
// Identifiabilité (Fieller, 1954) : IC à 95 % de θ = E[coût] / E[brut] par trade couvert, non borné tant que le brut moyen
// n'est pas significatif. Bande de Whalley-Wilmott (1997) : ε = coût proportionnel par côté (frais + exécution rapportés au
// notionnel déduit des frais au taux du simulateur, perps uniquement), σ² = variance journalière du livre, γ = 2, Γ = 1 ;
// seuil = 2ε + ½ γ σ² h, comparé au brut moyen par trade rapporté au notionnel d'un côté.
// Porte séquentielle (lib/sequential_gate.mjs) : séquence de confiance à tout instant sur le rendement net par trade couvert
// (pnl net des coûts rapporté au capital du livre, en pb, trades dans l'ordre de clôture), a priori fixé avant de regarder
// les données : priorStd 100 pb pour une poche perps, 250 pb pour une poche majoritairement Polymarket ; α = 0,05.
// Journal v2 : nombre de cycles, taille brute et gzip du blob paper/perp_micro_tape.json, absence de saut de ligne.
// Microstructure : dernier relevé de chaque actif du journal, EN OBSERVATION — JOURNALISATION PROSPECTIVE (aucun backtest,
// aucun relèvement de grossEdge avant 30 jours de journal et N_eff ≥ 20).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import vm from "node:vm";
import { computeFiellerCostShare, computeWhalleyWilmottBand, classifyFieller } from "../lib/fieller_friction.mjs";
import { computeExecutionDrag, solveShrunkKellyCapped, pairwiseCovariance, distributionSummary, minHoldingHorizon, extractImpactMicrostructure } from "../lib/cost_drag.mjs";
import { rowsOf, tapeCoverageDays } from "../lib/paper/perp_micro_tape.mjs";
import { computeAnytimeNetSequence, estimateAdditionalTradesToCertify } from "../lib/sequential_gate.mjs";

// modèle d'allocation du terminal (script classique du navigateur) chargé tel quel, comme dans les tests du front
const ctx = vm.createContext({}); vm.runInContext(readFileSync(new URL("../public/alloc_core.js", import.meta.url), "utf8") + "\nglobalThis.A = AllocCore;", ctx);
const AllocCore = ctx.A;
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const rawOf = (file, statePath) => (file ? readFileSync(file, "utf8") : execFileSync("git", ["show", `origin/state:${statePath}`], { encoding: "utf8", maxBuffer: 256 << 20 }));
const raws = {};
const load = (file, statePath) => { try { return JSON.parse((raws[statePath] = rawOf(file, statePath))); } catch (e) { return { error: String(e.message || e).split("\n")[0] }; } };
if (!process.argv.includes("--cost-audit")) { console.error("mode attendu : --cost-audit"); process.exit(2); }

export const AUDIT_CFG = Object.freeze({ kellyFraction: 0.25, shrinkage: 0.5, reserve: 0.1, maxWeight: 0.4, minDays: 7, minCommon: 7, journalDaysForPromotion: 30, minEffectiveN: 20 });
const lg = load(arg("leagues"), "paper/leagues.json"), tape = load(arg("tape"), "paper/perp_micro_tape.json");
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : x ?? null), r6 = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : x ?? null);
const H = 3600e3, DAY = 86400e3;

/* ---------- poches et friction ---------- */
const entries = (lg.entries || []).filter((e) => e.division === "D3" || e.division === "D2");
const P = entries.map((e) => {
  const r = (e.d2?.book?.returns || []).map((x) => (Array.isArray(x) ? x[1] : x)).filter(Number.isFinite), m = e.d2?.metrics || {};
  return { id: e.id, name: e.name, division: e.division, entry: e, sigma: AllocCore.sd(r), n: r.length, maxDD: m.maxDrawdown ?? null, ret: m.totalReturn ?? null, pf: m.profitFactor ?? null };
});
const K = AllocCore.costs(P);
const friction = P.map((p, i) => {
  const c = K.rows[i], book = p.entry.d2?.book || {}, cap = book.capital || 10000, tr = book.trades || [];
  const covered = tr.filter((t) => AllocCore.tradeCost(t));
  const t0 = Math.min(...tr.map((t) => t.tOpen).filter(Number.isFinite)), t1 = Math.max(...tr.map((t) => t.tClose).filter(Number.isFinite));
  const days = Number.isFinite(t0) && t1 > t0 ? (t1 - t0) / DAY : null, turnover = days ? tr.length / days : null;
  const holds = covered.map((t) => (t.tClose - t.tOpen) / H).filter((x) => x > 0), meanHold = holds.length ? holds.reduce((a, b) => a + b, 0) / holds.length : null;
  const grossPer = c.covered ? c.gross / c.covered : null, costPer = c.covered ? c.cost / c.covered : null;
  const drag = c.covered ? computeExecutionDrag({ grossReturnPerTrade: grossPer / cap, roundTripCost: costPer / cap, turnoverPerPeriod: turnover ?? 0 }) : null;
  return { id: p.id, name: p.name, division: p.division, trades: c.trades, covered: c.covered, estimated: c.estimated, journal: c.covered - c.estimated,
    grossUsd: r4(c.gross), feesUsd: r4(c.fees), execUsd: r4(c.exec), netCoveredUsd: r4(c.cNet), netAllUsd: r4(c.net), costShareOfGross: r4(c.ofGross),
    grossPerTradeUsd: r4(grossPer), costPerTradeUsd: r4(costPer), breakevenPerTradeBpCapital: r4(costPer != null ? (costPer / cap) * 1e4 : null),
    turnoverPerDay: r4(turnover), dragPerDayBp: r4(drag ? drag.costDragPerPeriod * 1e4 : null), netPerDayBp: r4(drag && Number.isFinite(drag.netReturnPerPeriod) ? drag.netReturnPerPeriod * 1e4 : null),
    breakevenTurnover: r4(drag?.breakevenTurnover ?? null), meanHoldHours: r4(meanHold), hMinHours: r4(minHoldingHorizon({ grossPerTrade: grossPer, costPerTrade: costPer, meanHoldHours: meanHold })) };
});

/* ---------- poids actifs (50 % inverse-vol / 50 % inverse-DD) contre Kelly rétréci plafonné ---------- */
const daily = P.map((p) => AllocCore.dailyReturns(p.entry));
const eligible = P.map((p, i) => Object.keys(daily[i]).length >= AUDIT_CFG.minDays);
const PK = P.filter((_, i) => eligible[i]), DK = daily.filter((_, i) => eligible[i]);
const active = AllocCore.target(PK, { reserve: AUDIT_CFG.reserve, cap: AUDIT_CFG.maxWeight });
const mu = DK.map((d) => { const v = Object.values(d); return v.reduce((a, b) => a + b, 0) / v.length; });
const { cov, common } = pairwiseCovariance(DK, { minCommon: AUDIT_CFG.minCommon });
const kelly = solveShrunkKellyCapped({ muNet: mu, cov, kellyFraction: AUDIT_CFG.kellyFraction, shrinkage: AUDIT_CFG.shrinkage, reserve: AUDIT_CFG.reserve, maxWeight: AUDIT_CFG.maxWeight });
const corr = (i, j) => (cov[i][i] > 0 && cov[j][j] > 0 && common[i][j] >= AUDIT_CFG.minCommon ? cov[i][j] / Math.sqrt(cov[i][i] * cov[j][j]) : null);
const allocation = PK.map((p, i) => ({ id: p.id, name: p.name, division: p.division, days: Object.keys(DK[i]).length, muDaily: r6(mu[i]), sdDaily: r6(Math.sqrt(cov[i][i])),
  tStat: r4(cov[i][i] > 0 ? mu[i] / Math.sqrt(cov[i][i] / Object.keys(DK[i]).length) : null),
  activeWeight: r4(active.rows[i]?.w ?? null), kellyWeight: r4(kelly.weights[i]) }));
const pairs = []; for (let i = 0; i < PK.length; i++) for (let j = i + 1; j < PK.length; j++) pairs.push({ a: PK[i].name, b: PK[j].name, common: common[i][j], rho: r4(corr(i, j)) });

/* ---------- microstructure d'impact (journal v2), dernier relevé par actif ---------- */
const syms = Object.keys(tape?.symbols || {}), micro = [];
for (const k of syms) { const r = rowsOf(tape, k).at(-1); if (!r) continue; const m = extractImpactMicrostructure({ bidImpact: r[6], askImpact: r[7], midPx: r[5], markPx: r[4] }); if (m) micro.push({ symbol: k, at: r[0], ...m }); }
const sum = (key) => { const s = distributionSummary(micro.map((x) => x[key])); return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === "n" ? v : r4(v)])); };
const tapeDays = tapeCoverageDays(tape);
const microstructure = { label: "EN OBSERVATION — JOURNALISATION PROSPECTIVE", journalFormat: tape?.version ?? null, journalDays: r4(tapeDays), readings: tape?.hours?.length ?? null,
  promotionGate: { journalDays: AUDIT_CFG.journalDaysForPromotion, minEffectiveN: AUDIT_CFG.minEffectiveN, eligible: tapeDays >= AUDIT_CFG.journalDaysForPromotion },
  assets: micro.length, impactSpreadBps: sum("impactSpreadBps"), bookSkew: sum("bookSkew"), oracleBasisBps: sum("oracleBasisBps"),
  widest: [...micro].sort((a, b) => b.impactSpreadBps - a.impactSpreadBps).slice(0, 5).map((x) => `${x.symbol} ${r4(x.impactSpreadBps)} pb`) };

/* ---------- identifiabilité de la part des coûts (Fieller) et bande de non-rebalancement (Whalley-Wilmott) ---------- */
export const FW_CFG = Object.freeze({ z: 1.96, minTrades: 5, riskAversion: 2, gammaExposure: 1 });
const SIM = AllocCore.DEF.sim;
const identifiability = P.map((p) => {
  const pairs = [], eps = [], grossRate = [];
  for (const t of p.entry.d2?.book?.trades || []) {
    const c = AllocCore.tradeCost(t); if (!c || !Number.isFinite(t.pnl)) continue;
    const gross = t.pnl + c.fees + c.exec, cost = c.fees + c.exec; pairs.push({ gross, cost });
    if (!/^PM/.test(String(t.T)) && c.fees > 0) { const notional2 = c.fees / SIM.fee; eps.push(cost / notional2); grossRate.push(gross / (notional2 / 2)); }
  }
  const f = computeFiellerCostShare(pairs, { z: FW_CFG.z, minTrades: FW_CFG.minTrades });
  const d = Object.values(AllocCore.dailyReturns(p.entry)), md = d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0;
  const varDay = d.length > 1 ? d.reduce((a, x) => a + (x - md) ** 2, 0) / (d.length - 1) : null;
  const e = eps.length ? eps.reduce((a, b) => a + b, 0) / eps.length : null, g = grossRate.length ? grossRate.reduce((a, b) => a + b, 0) / grossRate.length : null;
  const w = e != null ? computeWhalleyWilmottBand({ halfCostRate: e, variancePerUnitTime: varDay ?? 0, riskAversion: FW_CFG.riskAversion, gammaExposure: FW_CFG.gammaExposure }) : null;
  return { id: p.id, name: p.name, division: p.division, n: f.n, status: f.status, reading: classifyFieller(f), bounded: f.bounded, pointShare: r4(f.pointShare), grossTStat: r4(f.grossTStat === Infinity ? null : f.grossTStat),
    ciLow: r4(f.ciLow), ciHigh: r4(f.ciHigh), epsBp: r4(e != null ? e * 1e4 : null), varDay: r6(varDay), halfWidth: r4(w?.halfWidth ?? null), minMoveBp: r4(w ? w.minExpectedMoveToRebalance * 1e4 : null),
    grossPerTradeBp: r4(g != null ? g * 1e4 : null), clearsBand: w && g != null ? g >= w.minExpectedMoveToRebalance : null };
});

/* ---------- porte séquentielle sur le rendement net par trade (valide à tout instant) ---------- */
export const SEQ_CFG = Object.freeze({ alpha: 0.05, priorStdPerpBp: 100, priorStdPolymarketBp: 250, minTrades: 5, maxTotalTrades: 20000 });
const sequential = P.map((p) => {
  const book = p.entry.d2?.book || {}, cap = book.capital || 10000;
  const tr = (book.trades || []).filter((t) => AllocCore.tradeCost(t) && Number.isFinite(t.pnl)).sort((a, b) => (a.tClose ?? 0) - (b.tClose ?? 0));
  const pm = tr.filter((t) => /^PM/.test(String(t.T))).length, polymarket = tr.length > 0 && pm * 2 > tr.length;
  const priorStd = polymarket ? SEQ_CFG.priorStdPolymarketBp : SEQ_CFG.priorStdPerpBp;
  const net = tr.map((t) => (t.pnl / cap) * 1e4); // pnl net = brut − (frais + exécution)
  const s = computeAnytimeNetSequence(net, { alpha: SEQ_CFG.alpha, priorStd, minTrades: SEQ_CFG.minTrades });
  const k = s.n >= SEQ_CFG.minTrades ? estimateAdditionalTradesToCertify({ currentN: s.n, meanNet: s.meanNet, perTradeStd: s.sampleStd, alpha: SEQ_CFG.alpha, priorStd, maxTotalTrades: SEQ_CFG.maxTotalTrades }) : null;
  return { id: p.id, name: p.name, division: p.division, n: s.n, polymarketShare: tr.length ? r4(pm / tr.length) : null, priorStdBp: priorStd, meanNetBp: r4(s.meanNet), sdNetBp: r4(s.sampleStd),
    csLowBp: r4(s.csLow), csHighBp: r4(s.csHigh), halfWidthBp: r4(s.halfWidth), eValueZero: r4(s.eValueZero), status: s.status, nRemaining: k?.nRemaining ?? null, certifyReason: k?.reason ?? null };
});
const iso = (h) => (Number.isFinite(h) ? new Date(h * 1000).toISOString().slice(0, 16) + "Z" : null);
const tapeRaw = raws["paper/perp_micro_tape.json"];
const tapeFile = tapeRaw ? { cycles: tape?.hours?.length ?? null, bytes: Buffer.byteLength(tapeRaw, "utf8"), gzipBytes: gzipSync(Buffer.from(tapeRaw, "utf8")).length,
  newlines: (tapeRaw.match(/\n/g) || []).length, firstHour: iso(tape?.hours?.[0]), lastHour: iso(tape?.hours?.at?.(-1)) } : null;
const stateHead = arg("leagues") ? null : (() => { try { return execFileSync("git", ["log", "-1", "--format=%h %s", "origin/state"], { encoding: "utf8" }).trim(); } catch { return null; } })();

const report = { at: new Date().toISOString(), cfg: AUDIT_CFG, source: arg("leagues") ? "fichiers locaux" : "origin/state (lecture seule)", errors: [lg.error, tape.error].filter(Boolean),
  stateHead, friction, identifiability, fwCfg: FW_CFG, sequential, seqCfg: SEQ_CFG, tapeFile, allocation, kellyCash: r4(kelly.cashWeight), activeReserve: r4(active.reserve), pairs, microstructure };
if (arg("out")) writeFileSync(arg("out"), JSON.stringify(report, null, 1));

const pad = (s, n) => String(s ?? "—").padStart(n), pct = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) + " %" : "—");
console.log(`Audit de friction (${report.source}${stateHead ? " · " + stateHead : ""}) · ${P.length} poches D2/D3${report.errors.length ? " · erreurs : " + report.errors.join(" ; ") : ""}`);
console.log("poche                                            trades couv.  brut $   frais $  exéc. $  part brut  brut/trade $  coût/trade $  rot./j  drag pb/j  net pb/j  H_min h  tenue h");
for (const f of friction) console.log(`${(f.division + " " + f.name).slice(0, 48).padEnd(48)} ${pad(f.trades, 6)} ${pad(f.covered, 5)} ${pad(f.grossUsd?.toFixed?.(0), 8)} ${pad(f.feesUsd?.toFixed?.(0), 8)} ${pad(f.execUsd?.toFixed?.(0), 8)} ${pad(pct(f.costShareOfGross), 9)}  ${pad(f.grossPerTradeUsd?.toFixed?.(2), 11)}  ${pad(f.costPerTradeUsd?.toFixed?.(2), 11)}  ${pad(f.turnoverPerDay?.toFixed?.(2), 6)}  ${pad(f.dragPerDayBp?.toFixed?.(2), 9)}  ${pad(f.netPerDayBp?.toFixed?.(2), 8)}  ${pad(f.hMinHours?.toFixed?.(1), 7)}  ${pad(f.meanHoldHours?.toFixed?.(1), 7)}`);
console.log(`\nIdentifiabilité de la part des coûts · Fieller IC ${FW_CFG.z === 1.96 ? "95 %" : "z = " + FW_CFG.z} · Whalley-Wilmott (γ ${FW_CFG.riskAversion}, Γ ${FW_CFG.gammaExposure})`);
console.log("poche                                            n    part ponct.  t brut   IC Fieller                ε pb/côté  h WW     seuil pb  brut pb/trade  passe");
for (const x of identifiability) console.log(`${(x.division + " " + x.name).slice(0, 48).padEnd(48)} ${pad(x.n, 4)} ${pad(pct(x.pointShare), 11)}  ${pad(x.grossTStat?.toFixed?.(2), 6)}   ${({ BORNE: `[${pct(x.ciLow)} ; ${pct(x.ciHigh)}]`, BRUT_NEGATIF: "brut < 0 significatif", INSUFFISANT: "échantillon insuffisant", NON_BORNE: "IC non borné" }[x.reading]).padEnd(24)}  ${pad(x.epsBp?.toFixed?.(2), 9)}  ${pad(x.halfWidth?.toFixed?.(4), 6)}  ${pad(x.minMoveBp?.toFixed?.(2), 8)}  ${pad(x.grossPerTradeBp?.toFixed?.(2), 13)}  ${x.clearsBand == null ? "—" : x.clearsBand ? "oui" : "non"}`);
console.log(`\nPorte séquentielle à tout instant · rendement net par trade (pb du capital), α ${SEQ_CFG.alpha}, a priori ${SEQ_CFG.priorStdPerpBp} pb perps / ${SEQ_CFG.priorStdPolymarketBp} pb Polymarket`);
console.log("poche                                            n    a priori  net moy. pb  σ pb    IC à tout instant pb       e-valeur(0)  statut                   trades restants");
const ci = (x) => (Number.isFinite(x.csLowBp) ? `[${x.csLowBp.toFixed(1)} ; ${x.csHighBp.toFixed(1)}]` : "[−∞ ; +∞]");
for (const x of sequential) console.log(`${(x.division + " " + x.name).slice(0, 48).padEnd(48)} ${pad(x.n, 4)} ${pad(x.priorStdBp, 9)}  ${pad(x.meanNetBp?.toFixed?.(2), 11)}  ${pad(x.sdNetBp?.toFixed?.(1), 6)}  ${ci(x).padEnd(24)}  ${pad(x.eValueZero?.toFixed?.(3), 11)}  ${String(x.status).padEnd(23)}  ${x.nRemaining ?? (x.certifyReason === "AU_DELA_DU_PLAFOND" ? "> " + SEQ_CFG.maxTotalTrades : "—")}`);
console.log(`\nAllocation (${PK.length} poches avec ≥ ${AUDIT_CFG.minDays} jours) · actif 50 % 1/σ + 50 % 1/DD contre Kelly rétréci (κ ${AUDIT_CFG.kellyFraction}, δ ${AUDIT_CFG.shrinkage}, réserve ${pct(AUDIT_CFG.reserve)}, plafond ${pct(AUDIT_CFG.maxWeight)})`);
for (const a of allocation) console.log(`  ${(a.division + " " + a.name).slice(0, 48).padEnd(48)} ${pad(a.days, 3)} j · μ ${pad(((a.muDaily ?? 0) * 1e4).toFixed(1), 6)} pb/j · σ ${pad(((a.sdDaily ?? 0) * 1e4).toFixed(0), 4)} pb/j · t ${pad(a.tStat?.toFixed?.(2), 5)} · actif ${pad(pct(a.activeWeight), 7)} · Kelly ${pad(pct(a.kellyWeight), 7)}`);
console.log(`  réserve : actif ${pct(report.activeReserve)} · Kelly ${pct(report.kellyCash)}`);
for (const p of pairs.filter((x) => x.rho != null)) console.log(`  ρ ${p.a.slice(0, 30)} × ${p.b.slice(0, 30)} : ${p.rho} (${p.common} j)`);
const M = microstructure, line = (k, s) => `  ${k.padEnd(16)} n ${s.n} · moy ${s.mean} · min ${s.min} · p10 ${s.p10} · méd ${s.median} · p90 ${s.p90} · max ${s.max}`;
console.log(`\nMicrostructure d'impact · ${M.label} · journal v${M.journalFormat} · ${M.readings} relevé(s) · ${M.journalDays} j (promotion : ${M.promotionGate.journalDays} j et N_eff ≥ ${M.promotionGate.minEffectiveN})`);
console.log(line("impactSpreadBps", M.impactSpreadBps)); console.log(line("bookSkew", M.bookSkew)); console.log(line("oracleBasisBps", M.oracleBasisBps));
console.log(`  plus larges : ${M.widest.join(" · ")}`);
if (tapeFile) console.log(`  fichier paper/perp_micro_tape.json : ${tapeFile.cycles} cycle(s) (${tapeFile.firstHour} → ${tapeFile.lastHour}) · ${tapeFile.bytes} o bruts · ${tapeFile.gzipBytes} o gzip · ${tapeFile.newlines} saut(s) de ligne`);
