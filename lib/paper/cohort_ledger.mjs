// Journal et bilan de la cohorte séparée (match D2, d2_challengers.mjs). Distincts des journaux historiques, qui ne sont ni
// lus ni réécrits ; sans effet sur les ligues officielles (aucune promotion, relégation ou réallocation).
//   cohort_journal_v2.jsonl : ajout seul. Une ligne « cohort » à l'ouverture (règles gelées, empreintes), puis une ligne par
//     trade clos ; un règlement porte la résolution du CLOB qui le prouve (proof). `id` est unique : deux contenus
//     différents sous un même id bloquent la cohorte.
//   cohort_scores.json : bilan recalculé, trades propres seulement.
import { createHash } from "node:crypto";
import { pocketVerdict, tradeCost } from "./verdict.mjs";
import { timingWitness, witnessStart, fillSeries, WITNESS_CFG } from "./timing_witness.mjs";
import { pool } from "../util.mjs";
import { SPECTRAL_CFG } from "./spectral_regime.mjs";

const iso = (t) => new Date(t).toISOString();
const canon = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const cohortId = (c) => `v${c.version}-${c.since}`;

// Tout le journal se déduit de l'état : ouverture, corps bruts des preuves utilisées, puis une ligne par trade clos.
export function journalLines(c, now = Date.now()) {
  if (c?.status !== "observing") return [];
  const id = cohortId(c), head = { at: iso(now), cohort: id };
  return [{ id: `${id}|open`, type: "cohort", ...head, version: c.version, since: iso(c.since), capital: c.capital,
      accounts: c.accounts.map((a) => ({ slot: a.slot, strategyId: a.originalId, rules: hash(a.blueprint), warmupBars: warmupBars(a.blueprint) })) },
    ...Object.values(c.proofs || {}).map((e) => ({ id: `${id}|proof|${e.sha256}`, type: "proof", ...head, ...e })),
    ...c.accounts.flatMap((a) => a.book.trades.map((t, k) => ({ id: `${id}|${a.slot}|${k}`, type: t.proof ? "settlement" : "trade", ...head, slot: a.slot, strategyId: a.originalId, ...t })))];
}
// Lignes absentes du journal existant. Même id, contenu différent (hors heure d'écriture) : conflit, on lève, rien n'est écrit.
export function newLines(existing, lines) {
  const body = ({ at, ...x }) => canon(x), by = new Map();
  for (const x of [...existing, ...lines]) {
    const b = body(x);
    if (by.has(x.id) && by.get(x.id) !== b) throw new Error(`journal de la cohorte : conflit sur ${x.id}, cohorte bloquée`);
    by.set(x.id, b);
  }
  const have = new Set(existing.map((x) => x.id));   // même id, même contenu : une seule ligne, y compris à l'intérieur du lot
  return lines.filter((x) => !have.has(x.id) && have.add(x.id));
}
// Prix du témoin : relevés du cycle ; pour les perps, les heures manquées viennent des bougies publiques. Demandées
// seulement pour les comptes qui ont assez de trades propres. Lecture en échec : relevés du cycle, soumis à la même couverture.
export async function witnessSeries(cohort, series, fetchCandles, now = Date.now()) {
  const out = { ...series }, problems = [], keys = cohort?.status !== "observing" ? [] : [...new Set(cohort.accounts.flatMap((a) => {
    const tr = a.book.trades.filter((t) => t.obs >= warmupBars(a.blueprint)); return tr.length >= WITNESS_CFG.minTrades ? tr.map((t) => t.T) : [];
  }))].filter((T) => !/^PM:/i.test(T));
  const days = Math.ceil((now - cohort?.since) / 864e5) + 1;
  await pool(keys, 4, async (T) => {
    try { const k = await fetchCandles(T, days); if (!k?.length) throw new Error("aucune bougie"); out[T] = fillSeries(series?.[T], k, now); } catch (e) { problems.push(`témoin : bougies ${T} : ${e.message || e}`); }
  });
  return { series: out, problems };
}
// series : null entre deux cycles horaires (tick rapide) ; le dernier témoin calculé est alors gardé avec son heure.
// Conflit cherché avant toute écriture ; état d'abord, journal ensuite : après une coupure, le cycle suivant complète le journal.
export async function saveCohort(store, FILES, cohort, view, now = Date.now(), series = null) {
  const add = newLines(await store.readJsonl(FILES.cohortJournal), journalLines(cohort, now));
  await store.writeJson(FILES.d2Arena, cohort);
  await store.appendJsonl(FILES.cohortJournal, add);
  const cs = cohortScores(cohort, { now, series });
  if (cs && !series) {
    const old = await store.readJson(FILES.cohortScores).catch(() => null);
    if (old?.cohort === cs.cohort) for (const a of cs.accounts) a.timing = old.accounts.find((x) => x.slot === a.slot)?.timing ?? a.timing;
  }
  if (cs) await store.writeJson(FILES.cohortScores, cs);
  await store.writeJson(FILES.d2ArenaPublic, view);
}

// Plus longue mémoire d'un Blueprint, en nombre de barres. L'historique d'avant la cohorte est gardé tel quel et contient des
// cotes réhorodatées : un signal n'est propre qu'une fois ses fenêtres remplies de relevés postérieurs.
// Se compare au nombre de relevés frais réellement vus (trade.obs), jamais au temps écoulé. Porte spectrale : sa fenêtre compte.
export function warmupBars(bp) {
  const n = (bp?.blocks || []).flatMap((b) => Object.entries(b.params || {}).filter(([k, v]) => /lookback|period|slow|window|bars/i.test(k) && Number.isSafeInteger(v)).map(([, v]) => v));
  return 1 + Math.max(14, ...n, ...((bp?.blocks || []).some((b) => b.type === "spectral_gate") ? [SPECTRAL_CFG.window] : []));
}

// Même suite de trades ramenée à FIXED_USD par entrée : frais et exécution sont proportionnels à la taille, le PnL aussi. Écart
// de signe avec net = le résultat vient de la taille, pas du signal. Descriptif ; une quantité inconnue rend le tout inconnu.
export const FIXED_USD = WITNESS_CFG.usd;
export function fixedSizeNet(trades) {
  const x = trades.map((t) => (t.pnl * FIXED_USD) / (t.qty * t.entry));
  return x.every(Number.isFinite) ? Math.round(x.reduce((a, b) => a + b, 0) * 100) / 100 : null;
}

// Coût d'exécution supposé (exec, journalisé) contre coût aux spreads observés, sur les trades où tout est connu. gapUsd > 0 :
// le simulateur sous-estime le coût. Descriptif.
export function spreadCheck(trades) {
  const known = trades.filter((t) => [t.qty, t.exec, t.spreadIn, t.spreadOut].every(Number.isFinite)), sum = (f) => Math.round(known.reduce((s, t) => s + f(t), 0) * 100) / 100;
  const assumedUsd = sum((t) => t.exec), observedUsd = sum((t) => t.qty * (t.spreadIn + t.spreadOut));
  return { known: known.length, unknown: trades.length - known.length, assumedUsd, observedUsd, gapUsd: Math.round((observedUsd - assumedUsd) * 100) / 100 };
}

// Bilan par compte : trades ouverts après l'amorçage seulement (assez de relevés frais ; compte inconnu : exclu). net2x : les mêmes trades, frais et exécution doublés.
// Corrigé des tests multiples (Bonferroni) : α partagé entre tous les comptes suivis, y compris les inactifs.
// timing : témoin temporel (timing_witness.mjs) sur les séries du cycle ; pAdj corrigé du nombre de comptes. Descriptif.
function timing(tr, series, since, until, hold, tested) {
  const s = witnessStart(tr, series, since), r = timingWitness(tr, series, { since: s ?? since, until, hold });
  return { ...r, at: iso(until), from: s === null ? null : iso(s), pAdj: r.p === null ? null : Math.min(1, r.p * tested) };
}
export function cohortScores(cohort, { now = Date.now(), alpha = 0.05, series = null } = {}) {
  if (cohort?.status !== "observing") return null;
  const tested = cohort.accounts.length, cfg = { alpha: alpha / tested, minTrades: 30, priorStdPerpBp: 100, priorStdPolymarketBp: 250, maxTotalTrades: 20000 };
  const pick = (v) => ({ n: v.n, status: v.status, meanNetBp: v.meanNetBp, csLowBp: v.csLowBp, csHighBp: v.csHighBp, netUsd: v.netUsd, proven: v.promotable });
  return { at: iso(now), cohort: cohortId(cohort), since: iso(cohort.since), tested, alphaPerAccount: cfg.alpha, note: "Observation seulement : ne promeut ni ne relègue rien.",
    accounts: cohort.accounts.map((a) => {
      const need = warmupBars(a.blueprint), tr = a.book.trades.filter((t) => t.obs >= need);
      const x2 = tr.map((t) => { const q = tradeCost(t); return q ? { ...t, pnl: t.pnl - q.fees - q.exec, fees: 2 * q.fees, exec: 2 * q.exec } : null; }).filter(Boolean);
      return { slot: a.slot, strategyId: a.originalId, warmupBars: need, warmupTrades: a.book.trades.length - tr.length, trades: tr.length, fixedSize: { usdPerTrade: FIXED_USD, netUsd: fixedSizeNet(tr) }, spread: spreadCheck(tr), timing: timing(tr, series, cohort.since, now, a.blueprint.exit.max_hold_hours, tested),
        net: pick(pocketVerdict(tr, { capital: a.book.capital, cfg })), net2x: pick(pocketVerdict(x2, { capital: a.book.capital, cfg })) };
    }) };
}
