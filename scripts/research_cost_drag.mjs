// Audit de friction des poches (lecture seule) : verdict après coûts (la règle D3 elle-même, lib/paper/verdict.mjs),
// taxe de rotation, horizon minimal de détention, et microstructure d'impact du journal v2.
//   node scripts/research_cost_drag.mjs --cost-audit                lit paper/leagues.json et paper/perp_micro_tape.json sur
//                                                                    origin/state (git show, aucune écriture sur state)
//   … --leagues=<fichier> --tape=<fichier>                           fichiers locaux à la place de origin/state
//   … --out=<fichier.json>                                           rapport complet
// Poches : stratégies en D3 et en D2 (livre D2 de chacune). Le verdict est recalculé ici avec la même fonction que le cycle
// horaire, pour contrôler ce que publie entry.verdict.
// Microstructure : dernier relevé de chaque actif du journal, EN OBSERVATION — JOURNALISATION PROSPECTIVE (aucun backtest,
// aucun relèvement de grossEdge avant 30 jours de journal et N_eff ≥ 20).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { computeExecutionDrag, distributionSummary, minHoldingHorizon, extractImpactMicrostructure } from "../lib/cost_drag.mjs";
import { rowsOf, tapeCoverageDays } from "../lib/paper/perp_micro_tape.mjs";
import { pocketVerdict, tradeCost, VERDICT_CFG } from "../lib/paper/verdict.mjs";

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const rawOf = (file, statePath) => (file ? readFileSync(file, "utf8") : execFileSync("git", ["show", `origin/state:${statePath}`], { encoding: "utf8", maxBuffer: 256 << 20 }));
const raws = {};
const load = (file, statePath) => { try { return JSON.parse((raws[statePath] = rawOf(file, statePath))); } catch (e) { return { error: String(e.message || e).split("\n")[0] }; } };
if (!process.argv.includes("--cost-audit")) { console.error("mode attendu : --cost-audit"); process.exit(2); }

export const AUDIT_CFG = Object.freeze({ journalDaysForPromotion: 30, minEffectiveN: 20 });
const lg = load(arg("leagues"), "paper/leagues.json"), tape = load(arg("tape"), "paper/perp_micro_tape.json");
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : x ?? null);
const H = 3600e3, DAY = 86400e3;

/* ---------- verdict et friction par poche ---------- */
const pockets = (lg.entries || []).filter((e) => (e.division === "D3" || e.division === "D2") && e.d2?.book).map((e) => {
  const book = e.d2.book, cap = book.capital || 10000, tr = book.trades || [], v = pocketVerdict(tr, { capital: cap });
  const cov = tr.map((t) => ({ t, c: tradeCost(t) })).filter((x) => x.c && Number.isFinite(x.t.pnl));
  const gross = cov.reduce((a, x) => a + x.t.pnl + x.c.fees + x.c.exec, 0), cost = cov.reduce((a, x) => a + x.c.fees + x.c.exec, 0);
  const t0 = Math.min(...tr.map((t) => t.tOpen).filter(Number.isFinite)), t1 = Math.max(...tr.map((t) => t.tClose).filter(Number.isFinite));
  const turnover = t1 > t0 ? tr.length / ((t1 - t0) / DAY) : null;
  const holds = cov.map((x) => (x.t.tClose - x.t.tOpen) / H).filter((h) => h > 0), meanHold = holds.length ? holds.reduce((a, b) => a + b, 0) / holds.length : null;
  const gPer = cov.length ? gross / cov.length : null, cPer = cov.length ? cost / cov.length : null;
  const drag = cov.length ? computeExecutionDrag({ grossReturnPerTrade: gPer / cap, roundTripCost: cPer / cap, turnoverPerPeriod: turnover ?? 0 }) : null;
  return { id: e.id, name: e.name, division: e.division, verdict: v, published: e.verdict ?? null, grossUsd: r4(gross), costUsd: r4(cost),
    turnoverPerDay: r4(turnover), dragPerDayBp: r4(drag ? drag.costDragPerPeriod * 1e4 : null), netPerDayBp: r4(drag && Number.isFinite(drag.netReturnPerPeriod) ? drag.netReturnPerPeriod * 1e4 : null),
    meanHoldHours: r4(meanHold), hMinHours: r4(minHoldingHorizon({ grossPerTrade: gPer, costPerTrade: cPer, meanHoldHours: meanHold })) };
});

/* ---------- microstructure d'impact (journal v2), dernier relevé par actif ---------- */
const syms = Object.keys(tape?.symbols || {}), micro = [];
for (const k of syms) { const r = rowsOf(tape, k).at(-1); if (!r) continue; const m = extractImpactMicrostructure({ bidImpact: r[6], askImpact: r[7], midPx: r[5], markPx: r[4] }); if (m) micro.push({ symbol: k, at: r[0], ...m }); }
const sum = (key) => { const s = distributionSummary(micro.map((x) => x[key])); return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === "n" ? v : r4(v)])); };
const tapeDays = tapeCoverageDays(tape);
const microstructure = { label: "EN OBSERVATION — JOURNALISATION PROSPECTIVE", journalFormat: tape?.version ?? null, journalDays: r4(tapeDays), readings: tape?.hours?.length ?? null,
  promotionGate: { journalDays: AUDIT_CFG.journalDaysForPromotion, minEffectiveN: AUDIT_CFG.minEffectiveN, eligible: tapeDays >= AUDIT_CFG.journalDaysForPromotion },
  assets: micro.length, impactSpreadBps: sum("impactSpreadBps"), bookSkew: sum("bookSkew"), oracleBasisBps: sum("oracleBasisBps"),
  widest: [...micro].sort((a, b) => b.impactSpreadBps - a.impactSpreadBps).slice(0, 5).map((x) => `${x.symbol} ${r4(x.impactSpreadBps)} pb`) };
const iso = (h) => (Number.isFinite(h) ? new Date(h * 1000).toISOString().slice(0, 16) + "Z" : null);
const tapeRaw = raws["paper/perp_micro_tape.json"];
const tapeFile = tapeRaw ? { cycles: tape?.hours?.length ?? null, bytes: Buffer.byteLength(tapeRaw, "utf8"), gzipBytes: gzipSync(Buffer.from(tapeRaw, "utf8")).length,
  newlines: (tapeRaw.match(/\n/g) || []).length, firstHour: iso(tape?.hours?.[0]), lastHour: iso(tape?.hours?.at?.(-1)) } : null;
const stateHead = arg("leagues") ? null : (() => { try { return execFileSync("git", ["log", "-1", "--format=%h %s", "origin/state"], { encoding: "utf8" }).trim(); } catch { return null; } })();

const report = { at: new Date().toISOString(), source: arg("leagues") ? "fichiers locaux" : "origin/state (lecture seule)", stateHead, errors: [lg.error, tape.error].filter(Boolean),
  verdictCfg: VERDICT_CFG, pockets, microstructure, tapeFile };
if (arg("out")) writeFileSync(arg("out"), JSON.stringify(report, null, 1));

const pad = (s, n) => String(s ?? "—").padStart(n), bp = (x) => (Number.isFinite(x) ? (x < 0 ? "−" : "+") + Math.abs(x).toFixed(1) : "—");
console.log(`Audit de friction (${report.source}${stateHead ? " · " + stateHead : ""}) · ${pockets.length} poches D2/D3${report.errors.length ? " · erreurs : " + report.errors.join(" ; ") : ""}`);
console.log(`Verdict après coûts (règle D3 : gain certifié à tout instant, α ${VERDICT_CFG.alpha}, n ≥ ${VERDICT_CFG.minTrades} trades couverts)`);
console.log("poche                                            n/total   net pb   IC à tout instant pb   brut $   coûts $  drag pb/j  H_min h  tenue h  verdict");
for (const p of pockets) { const v = p.verdict;
  console.log(`${(p.division + " " + p.name).slice(0, 48).padEnd(48)} ${pad(`${v.n}/${v.trades}`, 7)}  ${pad(bp(v.meanNetBp), 7)}  ${`[${bp(v.csLowBp)} ; ${bp(v.csHighBp)}]`.padEnd(21)} ${pad(p.grossUsd?.toFixed?.(0), 7)}  ${pad(p.costUsd?.toFixed?.(0), 7)}  ${pad(p.dragPerDayBp?.toFixed?.(1), 8)}  ${pad(p.hMinHours?.toFixed?.(1), 7)}  ${pad(p.meanHoldHours?.toFixed?.(1), 7)}  ${v.text}${p.published && p.published.text !== v.text ? `  (publié : ${p.published.text})` : ""}`); }
const M = microstructure, line = (k, s) => `  ${k.padEnd(16)} n ${s.n} · moy ${s.mean} · min ${s.min} · p10 ${s.p10} · méd ${s.median} · p90 ${s.p90} · max ${s.max}`;
console.log(`\nMicrostructure d'impact · ${M.label} · journal v${M.journalFormat} · ${M.readings} relevé(s) · ${M.journalDays} j (promotion : ${M.promotionGate.journalDays} j et N_eff ≥ ${M.promotionGate.minEffectiveN})`);
console.log(line("impactSpreadBps", M.impactSpreadBps)); console.log(line("bookSkew", M.bookSkew)); console.log(line("oracleBasisBps", M.oracleBasisBps));
console.log(`  plus larges : ${M.widest.join(" · ")}`);
if (tapeFile) console.log(`  fichier paper/perp_micro_tape.json : ${tapeFile.cycles} cycle(s) (${tapeFile.firstHour} → ${tapeFile.lastHour}) · ${tapeFile.bytes} o bruts · ${tapeFile.gzipBytes} o gzip · ${tapeFile.newlines} saut(s) de ligne`);
