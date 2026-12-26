"use strict";
/* Le crible : où s'arrête chaque stratégie du registre. Calculs seulement, sans page ni réseau.
   Lu par la vitrine (fils 3D, mur des noms) et par le terminal (barre du crible). Aucun chiffre n'est produit ici : tout est compté dans strategy_ledger.json. */
const Crible = (() => {
  // Où s'arrête un fil : lab = éliminée au laboratoire ; wait = qualifiée, pas encore en simulation ; sim = éliminée en simulation ;
  // live = simulation en cours ; down = montée en sélection puis reléguée, encore suivie ; held = en sélection aujourd'hui.
  const STOP = { D1_PENDING: "wait", D1_QUALIFIED: "wait", D1_OUT: "lab", D2_ACTIVE: "live", D2_OUT: "sim", D3_RELEGATED: "down", D3_CHAMPION: "held" };
  const LABEL = { lab: "Rejetée au laboratoire", wait: "Qualifiée, en attente", sim: "Rejetée en simulation", live: "En simulation", down: "Reléguée de la sélection", held: "En sélection" };
  const isOut = (stop) => stop === "lab" || stop === "sim", was = (s, re) => re.test(s.status) || (s.history || []).some((h) => re.test(h.status));
  const fin = Number.isFinite;
  // Facteur de profit (gains divisés par pertes) ramené entre −1 et 1, en échelle logarithmique ; 1 (équilibre) tombe à 0. Sans opération : null.
  const level = (pf) => (fin(pf) && pf > 0 ? Math.max(-1, Math.min(1, Math.log2(pf) / 1.6)) : null);
  const origin = (src) => (/^GitHub/.test(src) ? "GitHub" : /^arXiv/.test(src) ? "arXiv" : /^(Medium|Substack|Reddit|HackerNews)/.test(src) ? "blogs et forums" : /^Mutation|^Immunité/.test(src) ? "variantes générées" : /^Quant Vault/.test(src) ? "travaux maison" : "autres");
  function threads(ledger) {
    if (!Array.isArray(ledger?.strategies)) return [];
    return ledger.strategies.filter((s) => STOP[s.status]).map((s) => ({ id: s.id, name: s.name, stop: STOP[s.status], pf: s.d1Stats?.profitFactor ?? null, trades: s.d1Stats?.trades ?? null, livePf: s.d2Stats?.profitFactor ?? null, liveTrades: s.d2Stats?.trades ?? null, why: s.exitReason || s.history?.at(-1)?.note || null, from: origin(s.source || ""), at: Date.parse(s.dates?.createdAt) || 0 })).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }
  function stageLedger(ledger, stage) {
    if (!Array.isArray(ledger?.strategies) || stage === 0) return ledger;
    return {...ledger, strategies: ledger.strategies.filter(s => stage === 1 ? was(s, /^D[23]_/) : stage === 2 ? was(s, /^D3_/) : s.status === "D3_CHAMPION")};
  }
  // Sonde : étape la plus lointaine documentée ; quatrième cercle = en sélection actuellement.
  function sounder(ledger) {
    const sets = [1,2,3].map(i=>new Set(threads(stageLedger(ledger,i)).map(t=>t.id)));
    return threads(ledger).map((t,i)=>({t,i,stage:sets[2].has(t.id)?3:sets[1].has(t.id)?2:sets[0].has(t.id)?1:0}));
  }
  // The lens is a visibility filter, not a change to the original cohort or order.
  function sounderFilter(rays,filter="stage:0") {
    if(filter==="open")return rays.filter(r=>!isOut(r.t.stop));
    if(filter==="out")return rays.filter(r=>isOut(r.t.stop));
    const i=["stage:0","stage:1","stage:2","stage:3"].indexOf(filter);
    return i<0?[]:rays.filter(r=>r.stage>=i);
  }
  function sounderPair(rays,a,b) {
    if(!a||!b||a===b)return null;
    const A=rays.find(r=>r.t.id===a),B=rays.find(r=>r.t.id===b);
    return A&&B?[A,B].map(({t,stage})=>({id:t.id,name:t.name,status:LABEL[t.stop],stage,
      pf:fin(t.pf)?t.pf:null,trades:fin(t.trades)?t.trades:null,
      livePf:fin(t.livePf)?t.livePf:null,liveTrades:fin(t.liveTrades)?t.liveTrades:null})):null;
  }
  function funnel(ledger) {
    const T = threads(ledger); if (!T.length) return null; const n = (k) => T.filter((t) => t.stop === k).length, S = ledger.strategies, by = {};
    for (const t of T) by[t.from] = (by[t.from] || 0) + 1;
    return { total: T.length, lab: n("lab"), wait: n("wait"), sim: n("sim"), live: n("live"), down: n("down"), held: n("held"), running: n("live") + n("down"), followed: n("wait") + n("live") + n("down"), out: n("lab") + n("sim"), open: T.length - n("lab") - n("sim"),
      simEver: S.filter((s) => was(s, /^D[23]_/)).length, selEver: S.filter((s) => was(s, /^D3_/)).length, origins: Object.entries(by).sort((a, b) => b[1] - a[1]), at: Date.parse(ledger.updatedAt) || null };
  }
  // Les désillusions : stratégies les mieux notées au laboratoire, puis perdantes sur prix observés. Une seule fiche par nom.
  const fallen = (T, k = 3) => { const seen = new Set(); return T.filter((t) => t.stop === "sim" && fin(t.pf) && t.livePf < 1 && fin(t.livePf)).sort((a, b) => b.pf - a.pf).filter((t) => !seen.has(t.name) && seen.add(t.name)).slice(0, k); };
  // Le parcours en quatre étapes : combien entrent, combien tombent.
  const path = (f) => [["Laboratoire", f.total, `${f.lab} rejetées, ${f.wait} en attente`], ["Simulation", f.simEver, `${f.sim} rejetées, ${f.running} en cours`], ["Sélection", f.selEver, `${f.selEver - f.held} reléguées`], ["En place", f.held, "aujourd'hui"]];
  // Pistes suivies dans le registre : « live » si au moins une version est encore en lice, « out » si toutes sont rejetées, null si aucune n'y figure.
  const TRAILS = {
    tendance: (s) => s.family === "trend_breakout", reversion: (s) => s.family === "mean_reversion" || /pair|cointegration/i.test(s.name), portage: (s) => /carry|portage|funding capture|funding.?arbitrage/i.test(s.name),
    carnet: (s) => /order.?(book|flow)|\bLOB\b|micro.?price/i.test(s.name), avance: (s) => /lead.?lag/i.test(s.name), volatilite: (s) => s.family === "volatility_squeeze", cotes: (s) => /(polymarket|\bpm|prediction market|negrisk).*arb/i.test(s.name),
  };
  const trail = (ledger, k) => { const S = (ledger?.strategies || []).filter((s) => STOP[s.status] && TRAILS[k]?.(s)); return S.length ? (S.some((s) => !isOut(STOP[s.status])) ? "live" : "out") : null; };
  return { TRAILS, trail, STOP, LABEL, isOut, level, threads, stageLedger, sounder, sounderFilter, sounderPair, funnel, fallen, path };
})();
globalThis.Crible = Crible;
