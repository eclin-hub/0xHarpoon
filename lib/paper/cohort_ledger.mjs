// Journal et bilan de la cohorte séparée (match D2, d2_challengers.mjs). Distincts des journaux historiques, qui ne sont ni
// lus ni réécrits ; sans effet sur les ligues officielles (aucune promotion, relégation ou réallocation).
//   cohort_journal_v2.jsonl : ajout seul. Une ligne « cohort » à l'ouverture (règles gelées, empreintes), puis une ligne par
//     trade clos ; un règlement porte la résolution du CLOB qui le prouve (proof). `id` est unique : une ligne écrite deux
//     fois après une coupure se dédoublonne par lui.
//   cohort_scores.json : bilan recalculé, trades propres seulement.
import { createHash } from "node:crypto";
import { pocketVerdict, tradeCost } from "./verdict.mjs";

const H = 3600e3, iso = (t) => new Date(t).toISOString();
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const cohortId = (c) => `v${c.version}-${c.since}`;

// Lignes à ajouter entre deux états de la cohorte. prev d'une autre cohorte (ou absent) : ouverture.
export function journalEntries(prev, next, now = Date.now()) {
  if (next?.status !== "observing") return [];
  const id = cohortId(next), same = prev?.status === "observing" && cohortId(prev) === id, out = [];
  if (!same) out.push({ id: `${id}|open`, type: "cohort", at: iso(now), cohort: id, version: next.version, since: iso(next.since), capital: next.capital,
    accounts: next.accounts.map((a) => ({ slot: a.slot, strategyId: a.originalId, rules: hash(a.blueprint), warmupBars: warmupBars(a.blueprint) })) });
  next.accounts.forEach((a, i) => {
    const n = same ? prev.accounts[i]?.book.trades.length ?? 0 : 0;
    a.book.trades.slice(n).forEach((t, k) => out.push({ id: `${id}|${a.slot}|${n + k}`, type: t.proof ? "settlement" : "trade", at: iso(now), cohort: id, slot: a.slot, strategyId: a.originalId, ...t }));
  });
  return out;
}

// Plus longue mémoire d'un Blueprint, en barres horaires. L'historique d'avant la cohorte est gardé tel quel et contient des
// cotes réhorodatées : un signal n'est propre qu'une fois ses fenêtres remplies de relevés postérieurs.
export function warmupBars(bp) {
  const n = (bp?.blocks || []).flatMap((b) => Object.entries(b.params || {}).filter(([k, v]) => /lookback|period|slow|window|bars/i.test(k) && Number.isSafeInteger(v)).map(([, v]) => v));
  return 1 + Math.max(14, ...n);
}

// Bilan par compte : trades ouverts après l'amorçage seulement. net2x : les mêmes trades, frais et exécution doublés.
// Corrigé des tests multiples (Bonferroni) : α partagé entre tous les comptes suivis, y compris les inactifs.
export function cohortScores(cohort, { now = Date.now(), alpha = 0.05 } = {}) {
  if (cohort?.status !== "observing") return null;
  const tested = cohort.accounts.length, cfg = { alpha: alpha / tested, minTrades: 30, priorStdPerpBp: 100, priorStdPolymarketBp: 250, maxTotalTrades: 20000 };
  const pick = (v) => ({ n: v.n, status: v.status, meanNetBp: v.meanNetBp, csLowBp: v.csLowBp, csHighBp: v.csHighBp, netUsd: v.netUsd, proven: v.promotable });
  return { at: iso(now), cohort: cohortId(cohort), since: iso(cohort.since), tested, alphaPerAccount: cfg.alpha, note: "Observation seulement : ne promeut ni ne relègue rien.",
    accounts: cohort.accounts.map((a) => {
      const cleanFrom = cohort.since + warmupBars(a.blueprint) * H, tr = a.book.trades.filter((t) => t.tOpen >= cleanFrom);
      const x2 = tr.map((t) => { const q = tradeCost(t); return q ? { ...t, pnl: t.pnl - q.fees - q.exec, fees: 2 * q.fees, exec: 2 * q.exec } : null; }).filter(Boolean);
      return { slot: a.slot, strategyId: a.originalId, cleanFrom: iso(cleanFrom), warmupTrades: a.book.trades.length - tr.length, trades: tr.length,
        net: pick(pocketVerdict(tr, { capital: a.book.capital, cfg })), net2x: pick(pocketVerdict(x2, { capital: a.book.capital, cfg })) };
    }) };
}
