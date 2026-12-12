// Paquet d'audit quantitatif exportable (JSON déterministe), assemblé à partir des noyaux purs du dépôt :
//   - part des coûts dans le brut : intervalle de Fieller (lib/fieller_friction.mjs)
//   - net par trade certifié à tout instant et trades restants (lib/sequential_gate.mjs)
//   - taxe de rotation (lib/cost_drag.mjs)
// Il ne contient que des agrégats par poche : aucun trade, aucun symbole, aucun paramètre ni seuil d'exécution, aucune clé.
// Les champs d'entrée inconnus sont ignorés (liste blanche) ; les nombres non finis sont publiés à null avec un indicateur
// explicite quand l'infini a un sens (demi-largeur infinie = trop peu de trades pour trancher).
// Déterminisme : generatedAt fourni par l'appelant, poches triées par identifiant (comparaison de code points, stable),
// trades triés par date de clôture puis par rang d'arrivée, sérialisation à clés ordonnées (serializeAuditBundle).
// Module pur : aucune dépendance réseau, interface ni clé.
import { computeFiellerCostShare, classifyFieller } from "./fieller_friction.mjs";
import { computeAnytimeNetSequence, estimateAdditionalTradesToCertify } from "./sequential_gate.mjs";
import { computeExecutionDrag } from "./cost_drag.mjs";

export const AUDIT_BUNDLE_SCHEMA = "1.0.0";
export const AUDIT_BUNDLE_CFG = Object.freeze({ alpha: 0.05, z: 1.96, minTrades: 5, deployMinTrades: 30, defaultPriorStdBp: 100, maxTotalTrades: 20000 });

const fin = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const PRIVATE = /key|secret|token|password|threshold|seuil|param|signal|entry|exit|symbol|ticker/i;

// copie plate et filtrée d'un objet de statistiques : valeurs primitives seulement, clés « privées » écartées
function flatPublic(o) {
  if (!o || typeof o !== "object") return null;
  const out = {};
  for (const k of Object.keys(o).sort()) {
    if (PRIVATE.test(k)) continue;
    const v = o[k];
    if (typeof v === "string" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "number") out[k] = fin(v);
  }
  return out;
}

// conditions de mise en capital réel, toutes exigées : assez de trades, part des coûts bornée sous 100 % du brut,
// net par trade certifié positif à tout instant
export function deployableChecks({ n, fieller, sequential } = {}) {
  const checks = { minTrades: Number.isFinite(n) && n >= AUDIT_BUNDLE_CFG.deployMinTrades,
    costShareBelowGross: fieller?.bounded === true && typeof fieller.ciHigh === "number" && Number.isFinite(fieller.ciHigh) && fieller.ciHigh < 1,
    netCertifiedPositive: sequential?.certifiedPositive === true };
  return { checks, ready: checks.minTrades && checks.costShareBelowGross && checks.netCertifiedPositive };
}

function pocketAudit(p) {
  const capital = fin(p?.capital) > 0 ? p.capital : 10000;
  const priorStdBp = fin(p?.priorStdBp) > 0 ? p.priorStdBp : AUDIT_BUNDLE_CFG.defaultPriorStdBp;
  const trades = (Array.isArray(p?.trades) ? p.trades : [])
    .map((t, i) => ({ gross: Number(t?.gross), cost: Number(t?.cost), tClose: fin(t?.tClose) ?? 0, i }))
    .filter((t) => Number.isFinite(t.gross) && Number.isFinite(t.cost) && t.cost >= 0)
    .sort((a, b) => a.tClose - b.tClose || a.i - b.i);
  const n = trades.length;

  const f = computeFiellerCostShare(trades.map(({ gross, cost }) => ({ gross, cost })), { z: AUDIT_BUNDLE_CFG.z, minTrades: AUDIT_BUNDLE_CFG.minTrades });
  const s = computeAnytimeNetSequence(trades.map((t) => ((t.gross - t.cost) / capital) * 1e4), { alpha: AUDIT_BUNDLE_CFG.alpha, priorStd: priorStdBp, minTrades: AUDIT_BUNDLE_CFG.minTrades });
  const k = s.n >= AUDIT_BUNDLE_CFG.minTrades ? estimateAdditionalTradesToCertify({ currentN: s.n, meanNet: s.meanNet, perTradeStd: s.sampleStd, alpha: AUDIT_BUNDLE_CFG.alpha, priorStd: priorStdBp, maxTotalTrades: AUDIT_BUNDLE_CFG.maxTotalTrades }) : null;
  const gPer = n ? trades.reduce((a, t) => a + t.gross, 0) / n : null, cPer = n ? trades.reduce((a, t) => a + t.cost, 0) / n : null;
  const turnover = fin(p?.turnoverPerDay) ?? 0;
  const d = n ? computeExecutionDrag({ grossReturnPerTrade: gPer / capital, roundTripCost: cPer / capital, turnoverPerPeriod: turnover }) : null;

  const fieller = { status: f.status, reading: classifyFieller(f), bounded: f.bounded === true, pointShare: fin(f.pointShare), ciLow: fin(f.ciLow), ciHigh: fin(f.ciHigh), grossTStat: fin(f.grossTStat) };
  const sequential = { status: s.status, meanNetBp: fin(s.meanNet), sdNetBp: fin(s.sampleStd), csLowBp: fin(s.csLow), csHighBp: fin(s.csHigh), halfWidthBp: fin(s.halfWidth),
    halfWidthInfinite: s.halfWidth === Infinity, eValueZero: fin(s.eValueZero), certifiedPositive: s.certifiedPositive === true, certifiedNegative: s.certifiedNegative === true,
    priorStdBp, tradesToCertify: k?.nRemaining ?? null, projection: k?.reason ?? null };
  const drag = d ? { grossPerTradeBp: fin((gPer / capital) * 1e4), costPerTradeBp: fin((cPer / capital) * 1e4), turnoverPerDay: turnover, dragPerDayBp: fin(d.costDragPerPeriod * 1e4),
    netPerDayBp: fin(d.netReturnPerPeriod * 1e4), breakevenTurnover: fin(d.breakevenTurnover) } : null;
  const { checks, ready } = deployableChecks({ n, fieller, sequential });
  return { id: String(p?.id ?? ""), name: String(p?.name ?? ""), n, fieller, sequential, drag, deployableChecks: checks, deployableReady: ready };
}

export function buildAuditBundle({ generatedAt = null, pockets = [], tapeStats = null, cgmSummary = null } = {}) {
  const rows = (Array.isArray(pockets) ? pockets : []).map((p, i) => ({ a: pocketAudit(p), i }))
    .sort((x, y) => (x.a.id < y.a.id ? -1 : x.a.id > y.a.id ? 1 : x.i - y.i)).map((x) => x.a);
  return {
    schemaVersion: AUDIT_BUNDLE_SCHEMA,
    generatedAt: typeof generatedAt === "string" ? generatedAt : null,
    methodology: {
      costShare: "Fieller (1954), IC à 95 % de E[coût] / E[brut] par trade",
      netSequence: "mélange normal auto-normalisé (de la Peña 1999 ; Howard et al. 2021), α = 0,05, valide à tout instant sous symétrie conditionnelle",
      units: "net et brut par trade en points de base du capital du livre",
      deployableReady: `n ≥ ${AUDIT_BUNDLE_CFG.deployMinTrades}, IC de Fieller borné de borne haute < 100 % du brut, net certifié positif`,
    },
    pockets: rows,
    summary: { pockets: rows.length, deployableReady: rows.filter((r) => r.deployableReady).length, certifiedPositive: rows.filter((r) => r.sequential.certifiedPositive).length,
      certifiedNegative: rows.filter((r) => r.sequential.certifiedNegative).length },
    tapeStats: flatPublic(tapeStats),
    cgmSummary: flatPublic(cgmSummary),
  };
}

// sérialisation canonique : clés triées à chaque niveau, tableaux dans leur ordre
export function serializeAuditBundle(bundle) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  return JSON.stringify(canon(bundle));
}
