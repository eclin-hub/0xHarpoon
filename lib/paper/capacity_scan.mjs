// Frontière de capacité en direct (paper/capacity.json) : perps crypto Hyperliquid classés par volume 24 h, notés pour un
// ticket de 1 000 € (lib/capacity_frontier.mjs). Seuls les actifs éligibles hors top 5 sont détaillés, triés par ratio net
// ajusté des sauts. Entrées : marchés du cycle (metaAndAssetCtxs), séries horaires des ligues (clôtures et funding),
// carnets L2 des candidats. Pur : le cycle paper récupère les carnets (capacityCandidates) avant d'appeler capacityScan.
import { scoreCapacityTier, trailingFeatures, fundingZ, detectFundingUnwind, frontierOrder, oiForSignal, FRONTIER_SIGNAL } from "../capacity_frontier.mjs";
import { exAnteJumpShare, pastLogReturns } from "../jump_regime.mjs";
import { computeSignedJumpAsymmetry, hamiltonPath, DEFAULT_HAMILTON_PARAMS } from "../regime_hamilton.mjs";
import { gzipSync } from "node:zlib";
import { tapeCoverageDays, alignTapeOi, impactHalfSpread, TAPE_CFG } from "./perp_micro_tape.mjs";

export const CAPACITY_CFG = Object.freeze({
  ticketEur: 1000, eurusdFallback: 1.1, feeRoundTrip: 0.0009, impactCoeff: 0.7,
  minDailyVolumeUsd: 5_000_000, maxHalfSpread: 0.0025, maxParticipation: 0.002,
  minBars: 72,                  // au moins 3 jours de clôtures horaires pour la volatilité et le saut du centile 99
  // edge brut moyen par trade du signal de déséquilibre sur la frontière, mesuré par scripts/research_capacity_frontier.mjs.
  // Banc du 12/12/2026 (179 perps, 15/06 → 12/12, coupure 01/10) : brut −0,29 % en apprentissage, +1,48 % hors échantillon,
  // écart au témoin de même strate non significatif (IC 95 % [−0,04 %, +0,98 %]) → edge non démontré, laissé à 0
  // (l'encart classe alors par coût et par queue). À ne relever que sur un banc qui le démontre.
  grossEdge: 0,
  grossEdgeSource: "banc research_capacity_frontier",
});

// Dernier audit hors ligne (scripts/research_capacity_frontier.mjs --offline --cgm-audit, 12/12/2026, même univers et
// mêmes coûts), recopié ici pour l'encart : écart au témoin des shorts de la frontière, IC à double regroupement
// jour UTC × actif (Cameron-Gelbach-Miller), N_eff de Kish, verdict de evaluateFalsificationVerdict (N_eff ≥ 20,
// placebo < 0,05) ; portefeuille transversal neutre en dollar (quintiles de funding, 500 € + 500 €, 24 h). Conclusion :
// piste du funding directionnel close sur la frontière, grossEdge maintenu à 0.
export const CAPACITY_AUDIT = Object.freeze({
  at: "2026-12-12", source: "research_capacity_frontier --cgm-audit",
  verdict: "REJETER", headline: "funding directionnel sur la frontière : piste close",
  cells: Object.freeze([
    Object.freeze({ id: "a", label: "short seul", verdict: "EN_OBSERVATION", reason: "ECHANTILLON_EFFECTIF_INSUFFISANT", n: 70, nEffTime: 19.76, nEffEntity: 10.99, mean: 0.0186, lo: 0.003, hi: 0.0342 }),
    Object.freeze({ id: "b", label: "short + Hamilton", verdict: "REJETER", reason: "ECHEC_TEST_PLACEBO", placeboP: 0.71, n: 13, nEffTime: 11.27, nEffEntity: 3.6, mean: 0.0175, lo: -0.0204, hi: 0.0554 }),
    Object.freeze({ id: "c", label: "short + Hamilton + asymétrie", verdict: "EN_OBSERVATION", reason: "ECHANTILLON_EFFECTIF_INSUFFISANT", n: 9, nEffTime: 7.36, nEffEntity: 2.79, mean: 0.0241, lo: -0.0281, hi: 0.0763 }),
  ]),
  dollarNeutral: Object.freeze({ daysPre: 101, daysPost: 71, meanPre: -0.0007, loPre: -0.0053, hiPre: 0.0039, meanPost: -0.0017, loPost: -0.0047, hiPost: 0.0013, pfPre: 0.92, pfPost: 0.71, closed: true }),
});

const isCrypto = (m) => m?.coin && !String(m.coin).includes(":") && m.vol > 0 && m.mark > 0;
const ranked = (markets) => Object.values(markets || {}).filter(isCrypto).sort((a, b) => b.vol - a.vol);

/** Candidats dont il faut le carnet : rangs > 5 au volume 24 h suffisant (les autres sont déjà rejetés ou au top 5). */
export function capacityCandidates(markets, cfg = CAPACITY_CFG) {
  return ranked(markets).slice(5).filter((m) => m.vol >= cfg.minDailyVolumeUsd).map((m) => m.coin);
}

export function halfSpreadOf(book) {
  const bid = book?.bids?.[0]?.[0], ask = book?.asks?.[0]?.[0];
  return bid > 0 && ask > bid ? (ask - bid) / (ask + bid) : null;
}

/**
 * Régime causal de désendettement (filtre de Hamilton, paramètres figés) sur le panier équipondéré du top 5 courant :
 * log-rendements de minuit UTC à minuit UTC des jours COMPLETS de la série horaire des ligues (30 jours au plus), clôture
 * retenue = dernière barre au plus tard à minuit et vieille d'au plus 2 h. Départ à 0,5 au premier jour de la fenêtre ;
 * le dernier état sert aux entrées du jour en cours. Composition du panier : top 5 du relevé (affichage, pas le banc).
 */
export function top5Regime(series, symbols, now = Date.now(), params = DEFAULT_HAMILTON_PARAMS) {
  const D = 86400e3, end = Math.floor(now / D) * D, at = (s, T) => { let v = null; for (let i = 0; i < s.t.length && s.t[i] <= T; i++) if (T - s.t[i] <= 2 * 3600e3) v = s.c[i]; else v = null; return v; };
  const ss = symbols.map((k) => series[k]).filter((s) => s?.t?.length && s.c?.length), start = Math.min(...ss.map((s) => Math.ceil(s.t[0] / D) * D));
  if (!ss.length || !Number.isFinite(start)) return null;
  const rets = [];
  for (let T = start + D; T <= end; T += D) {
    const rs = ss.map((s) => { const a = at(s, T - D), b = at(s, T); return a > 0 && b > 0 ? Math.log(b / a) : NaN; }).filter(Number.isFinite);
    rets.push(rs.length ? rs.reduce((x, y) => x + y, 0) / rs.length : NaN);
  }
  const valid = rets.filter(Number.isFinite).length, last = hamiltonPath(rets, params).at(-1);
  return last && valid >= 7 ? { pDeleveraging: last.pDeleveraging, regime: last.regime, days: valid, asOf: new Date(end).toISOString(), basket: symbols } : null;
}

export function capacityScan({ markets = {}, series = {}, books = {}, tape = null, now = Date.now(), cfg = CAPACITY_CFG } = {}) {
  const eurusd = markets["xyz:EUR"]?.mark > 0 ? markets["xyz:EUR"].mark : cfg.eurusdFallback, orderUsd = cfg.ticketEur * eurusd;
  const opts = { orderUsd, feeRoundTrip: cfg.feeRoundTrip, impactCoeff: cfg.impactCoeff, minDailyVolumeUsd: cfg.minDailyVolumeUsd, maxHalfSpread: cfg.maxHalfSpread, maxParticipation: cfg.maxParticipation };
  const list = ranked(markets), rows = [], reasons = {};
  list.forEach((m, k) => {
    const rank = k + 1, s = series[m.coin], c = s?.c ?? [];
    const f = c.length > cfg.minBars ? trailingFeatures(c, c.map(() => 0), c.length - 1, { window: 168, minBars: cfg.minBars }) : null;
    const halfSpread = halfSpreadOf(books[m.coin]);
    if (rank <= 5) { rows.push({ symbol: m.coin, rank, top5: true, dailyVolumeUsd: m.vol }); return; }
    if (m.vol < cfg.minDailyVolumeUsd) { reasons.VOLUME_TROP_FAIBLE = (reasons.VOLUME_TROP_FAIBLE ?? 0) + 1; return; }
    if (!f) { reasons.HISTORIQUE_ABSENT = (reasons.HISTORIQUE_ABSENT ?? 0) + 1; return; }
    if (halfSpread == null) { reasons.CARNET_ABSENT = (reasons.CARNET_ABSENT ?? 0) + 1; return; }
    const sc = scoreCapacityTier({ symbol: m.coin, volumeRank: rank, dailyVolumeUsd: m.vol, dailyVol: f.dailyVol, halfSpread, tailJump99: f.tailJump99, grossEdgePerTrade: cfg.grossEdge }, opts);
    if (!sc.eligible) { reasons[sc.rejectReason] = (reasons[sc.rejectReason] ?? 0) + 1; return; }
    // état du signal de déséquilibre sur la série horaire des ligues (même définition que le banc)
    // contraction réelle d'open interest dès 7 jours de journal pour cet actif, sinon repli sur le dégonflement du funding
    const fu = (s.funding ?? []).map(Number), z = fu.length ? fundingZ(fu, fu.length - 1) : null;
    const cover = tapeCoverageDays(tape, m.coin), { oi, mode } = oiForSignal(s.t ? alignTapeOi(tape, m.coin, s.t) : null, cover, { minDays: TAPE_CFG.minDaysForOi });
    const ev = fu.length > FRONTIER_SIGNAL.window ? detectFundingUnwind(fu, { oi }).at(-1) : null;
    const active = ev && fu.length - 1 - ev.iEntry < FRONTIER_SIGNAL.hold ? { dir: ev.dir, hoursAgo: fu.length - 1 - ev.iEntry } : null;
    rows.push({ symbol: m.coin, rank, top5: false, dailyVolumeUsd: m.vol, oiUsd: m.oi ?? null, funding: m.funding ?? null, fundingZ: z, signal: active,
      jumpShare: exAnteJumpShare(c, c.length - 1, { lookback: 48, minN: 24 }), signedJumpRatio: (() => { const a = computeSignedJumpAsymmetry(pastLogReturns(c, c.length - 1, 48)); return a.n >= 24 && a.rv > 0 ? a.signedJumpRatio : null; })(), oiMode: mode, tapeDays: cover, impactHalfSpread: impactHalfSpread(tape, m.coin),
      dailyVol: f.dailyVol, halfSpread, tailJump99: f.tailJump99, participation: sc.participation, impactOneWay: sc.impactOneWay, totalCost: sc.totalCost, netEdge: sc.netEdge, ratio: sc.jumpAdjustedRatio });
  });
  const top5Syms = rows.filter((r) => r.top5).map((r) => r.symbol);
  const frontier = rows.filter((r) => !r.top5).sort((a, b) => frontierOrder({ ...a, jumpAdjustedRatio: a.ratio }, { ...b, jumpAdjustedRatio: b.ratio }));
  return {
    at: new Date(now).toISOString(), version: 1,
    cfg: { ticketEur: cfg.ticketEur, eurusd, orderUsd, feeRoundTrip: cfg.feeRoundTrip, impactCoeff: cfg.impactCoeff, minDailyVolumeUsd: cfg.minDailyVolumeUsd, maxHalfSpread: cfg.maxHalfSpread, maxParticipation: cfg.maxParticipation, grossEdge: cfg.grossEdge, grossEdgeSource: cfg.grossEdgeSource },
    top5: rows.filter((r) => r.top5).map((r) => ({ symbol: r.symbol, dailyVolumeUsd: r.dailyVolumeUsd })),
    frontier, rejected: { count: Math.max(0, list.length - 5 - frontier.length), reasons }, universe: list.length,
    tape: (() => { const js = tape ? JSON.stringify(tape) : ""; return { days: tapeCoverageDays(tape), needDays: TAPE_CFG.minDaysForOi, symbols: Object.keys(tape?.symbols ?? {}).length,
      format: tape?.version ?? null, bytes: js.length, gzipBytes: js ? gzipSync(js).length : 0 }; })(),
    audit: CAPACITY_AUDIT,
    regime: top5Regime(series, top5Syms, now),
  };
}
