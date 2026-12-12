"use strict";
/* Frontière de capacité · modèle de présentation de paper/capacity.json (pur, sans DOM ; testé sous vm).
   Seuls les actifs éligibles hors top 5 sont listés, triés par ratio net ajusté des sauts (edge net / saut horaire p99). */
const CapacityCore = (() => {
  const nf = (x, d) => (x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const usd = (x) => (x == null ? "—" : x >= 1e9 ? nf(x / 1e9, 2) + " G$" : x >= 1e6 ? nf(x / 1e6, 1) + " M$" : nf(x / 1e3, 0) + " k$");
  const bp = (x) => (x == null || !Number.isFinite(x) ? "—" : nf(x * 1e4, 1) + " pb");
  const mo = (n) => (!(n > 0) ? null : n >= 1e6 ? nf(n / 1e6, 2) + " Mo" : nf(n / 1e3, 0) + " ko");
  const sgn = (x) => (x == null || !Number.isFinite(x) ? "—" : (x > 0 ? "+" : x < 0 ? "−" : "") + nf(Math.abs(x), 2));
  const REGIME = { DELEVERAGING: "désendettement", EXPANSION: "expansion", NEUTRAL: "neutre" };
  const pc = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : nf(x * 100, d) + " %");
  const REASONS = { VOLUME_TROP_FAIBLE: "volume < 5 M$", SPREAD_TROP_LARGE: "demi-spread > 25 pb", PARTICIPATION_TROP_ELEVEE: "participation > 0,2 %", HISTORIQUE_ABSENT: "pas d'historique horaire", CARNET_ABSENT: "carnet indisponible" };
  function model(d) {
    const rows = Array.isArray(d?.frontier) ? d.frontier.filter((r) => r && !r.top5 && r.rank > 5) : null;
    if (!rows) return { empty: true, rows: [] };
    const cfg = d.cfg || {}, edgeKnown = Number.isFinite(cfg.grossEdge) && cfg.grossEdge !== 0;
    return {
      empty: false, at: d.at || null,
      ticket: `ticket ${nf(cfg.ticketEur ?? 1000, 0)} € ≈ ${nf(cfg.orderUsd, 0)} $ · frais A/R ${bp(cfg.feeRoundTrip)} · impact c = ${nf(cfg.impactCoeff, 1)}`,
      edgeNote: edgeKnown ? `edge brut du signal ${bp(cfg.grossEdge)} par trade (${cfg.grossEdgeSource || "banc"})` : "edge brut du signal non démontré : le ratio classe les actifs par coût et par queue (edge net = − coût)",
      top5: (d.top5 || []).map((t) => t.symbol).join(" · "),
      // journal horaire OI / impact (perp_micro_tape) : bascule du signal sur la vraie contraction d'OI à 7 jours
      // régime causal de Hamilton sur le panier top 5 (probabilité filtrée, jours complets seulement)
      regime: d.regime && Number.isFinite(d.regime.pDeleveraging) ? { state: d.regime.regime, label: REGIME[d.regime.regime] || d.regime.regime, p: pc(d.regime.pDeleveraging, 0),
        tone: d.regime.regime === "DELEVERAGING" ? "down" : d.regime.regime === "EXPANSION" ? "up" : "muted", note: `filtre de Hamilton causal, panier top 5, ${d.regime.days} j` } : null,
      // dernier audit à double regroupement (verdict pré-enregistré corrigé, N_eff de Kish jour / actif)
      audit: d.audit?.cells?.length ? (() => { const a = d.audit.cells[0], dn = d.audit.dollarNeutral, V = { REJETER: "REJETER", EN_OBSERVATION: "EN OBSERVATION", PROMOUVOIR_EN_D1: "PROMOUVOIR EN D1" };
        return { verdict: V[d.audit.verdict] || d.audit.verdict, tone: d.audit.verdict === "REJETER" ? "down" : d.audit.verdict === "PROMOUVOIR_EN_D1" ? "up" : "warn", headline: d.audit.headline || "",
          neff: `N_eff ${nf(a.nEffTime, 1)} j / ${nf(a.nEffEntity, 1)} actifs (${a.n} trades)`,
          cells: d.audit.cells.map((c) => `(${c.id}) ${V[c.verdict] || c.verdict}${Number.isFinite(c.placeboP) ? ` · placebo ${nf(c.placeboP, 2)}` : ""}`).join(" · "),
          neutral: dn ? `neutre en dollar : ${sgn(dn.meanPre * 100)} % [${sgn(dn.loPre * 100)} ; ${sgn(dn.hiPre * 100)}] avant, ${sgn(dn.meanPost * 100)} % [${sgn(dn.loPost * 100)} ; ${sgn(dn.hiPost * 100)}] après le 01/10` : "",
          at: d.audit.at }; })() : null,
      tape: d.tape ? { label: `journal OI/impact ${nf(Math.min(d.tape.days ?? 0, 99), 1)} / ${d.tape.needDays ?? 7} j`, size: [d.tape.format ? `format v${d.tape.format}` : null, mo(d.tape.bytes), d.tape.gzipBytes ? `${mo(d.tape.gzipBytes)} gzip` : null].filter(Boolean).join(" · ") || null, ready: (d.tape.days ?? 0) >= (d.tape.needDays ?? 7),
        note: (d.tape.days ?? 0) >= (d.tape.needDays ?? 7) ? "signal sur la contraction réelle d'open interest" : "en attendant : repli sur le dégonflement du funding" } : null,
      rejected: d.rejected?.count ? `${d.rejected.count} hors top 5 écartés : ` + Object.entries(d.rejected.reasons || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${REASONS[k] || k}`).join(", ") : "",
      // ordre de l'agent (frontierOrder) : edges nets positifs par ratio, puis edges négatifs par edge net et queue fine
      rows: rows.map((r) => ({
        symbol: r.symbol, rank: r.rank, vol: usd(r.dailyVolumeUsd), participation: pc(r.participation, 3), cost: bp(r.totalCost), impact: bp(r.impactOneWay), spread: bp(r.halfSpread),
        tail: pc(r.tailJump99, 2), ratio: r.netEdge > 0 ? nf(r.ratio, 2) : r.netEdge == null ? "—" : "edge " + bp(r.netEdge), tone: r.netEdge > 0 ? "up" : "muted",
        sjr: sgn(r.signedJumpRatio), sjrHigh: Number.isFinite(r.signedJumpRatio) && r.signedJumpRatio > 0.25,
        jump: pc(r.jumpShare, 0), jumpHigh: Number.isFinite(r.jumpShare) && r.jumpShare > 0.35,
        signal: r.signal ? `${r.signal.dir < 0 ? "short" : "long"} · il y a ${r.signal.hoursAgo} h` : r.fundingZ == null ? "—" : `z ${nf(r.fundingZ, 1)}`, signalOn: !!r.signal,
      })),
    };
  }
  return { model, usd, bp, pc, sgn, mo };
})();
if (typeof module !== "undefined") module.exports = CapacityCore;
