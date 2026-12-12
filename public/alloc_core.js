"use strict";
/* Allocation D3 · modèle pur (sans DOM : testé dans test/paper/terminal_front.test.mjs).
   Cible par défaut : inverse-volatilité / inverse-drawdown, pour égaliser la contribution au risque de chaque poche D3.
     a_i = (1/σ_i) / Σ(1/σ)   σ_i : écart-type des rendements par cycle du livre D2 de la stratégie (book.returns)
     b_i = (1/DD_i) / Σ(1/DD) DD_i : drawdown maximal du livre (metrics.maxDrawdown)
     w_i = ½·a_i + ½·b_i, appliqué au capital investi (capital × (1 − réserve)).
   Plafond par poche (part du capital total) avec redistribution itérative aux poches non plafonnées ; si toutes le sont,
   le surplus rejoint la réserve. Planchers sur σ et DD : un livre presque sans perte ne doit pas tout absorber.
   Dérive : montant détenu / montant cible − 1 ; hors de la bande ±band, la poche est à rééquilibrer.
   Corrélation : rendements journaliers (jour UTC, cycles composés) de chaque poche, Pearson sur les corrWindow derniers
   jours communs à la paire ; en dessous de corrMin jours communs, pas de chiffre (échantillon insuffisant).
   Coûts : chaque trade porte fees (frais) et exec (demi-spread Polymarket ou glissement perp) depuis le 11/12/2026.
   Trade perp antérieur : estimé à partir de SIM (frais et glissement par côté, quantité retrouvée depuis le PnL) ;
   trade Polymarket antérieur : spread inconnu, hors couverture. Brut = net + coûts. */
const AllocCore = (() => {
  const DEF = Object.freeze({ capital: 5000, reserve: 0.1, cap: 0.4, band: 0.1, volFloor: 0.001, ddFloor: 0.01, corrWindow: 14, corrMin: 7,
    sim: Object.freeze({ fee: 0.00035, slippage: 0.0003 }) });   // = SIM de lib/paper/blueprint_eval.mjs
  const sd = (a) => { if (a.length < 2) return null; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  // poches D3 tirées de leagues.json
  function pockets(lg) {
    return (lg?.entries || []).filter((e) => e.division === "D3").map((e) => {
      const r = (e.d2?.book?.returns || []).map((x) => (Array.isArray(x) ? x[1] : x)).filter(Number.isFinite), m = e.d2?.metrics || {};
      return { id: e.id, name: e.name, entry: e, sigma: sd(r), n: r.length, maxDD: m.maxDrawdown ?? null, ret: m.totalReturn ?? null, pf: m.profitFactor ?? null };
    });
  }
  // plafonne des parts (somme = total) à capShare chacune, en redistribuant au prorata des parts non plafonnées
  function capWeights(w, capShare, total) {
    const out = w.map((x) => x * total), fixed = new Array(w.length).fill(false);
    for (let it = 0; it < w.length + 1; it++) {
      const over = out.map((x, i) => !fixed[i] && x > capShare + 1e-12);
      if (!over.some(Boolean)) break;
      let excess = 0;
      out.forEach((x, i) => { if (over[i]) { excess += x - capShare; out[i] = capShare; fixed[i] = true; } });
      const free = out.map((x, i) => (fixed[i] ? 0 : x)), fs = free.reduce((a, b) => a + b, 0);
      if (!(fs > 0)) break;   // tout est plafonné : le surplus reste hors des poches (réserve)
      out.forEach((x, i) => { if (!fixed[i]) out[i] = x + excess * (x / fs); });
    }
    return out;
  }
  function target(P, opt = {}) {
    const o = { ...DEF, ...opt }, invest = 1 - o.reserve;
    if (!P.length) return { rows: [], reserve: 1, capital: o.capital, opt: o, manual: false };
    const iv = P.map((p) => 1 / Math.max(o.volFloor, p.sigma ?? Infinity)), idd = P.map((p) => 1 / Math.max(o.ddFloor, p.maxDD ?? Infinity));
    const sv = iv.reduce((a, b) => a + b, 0), sdd = idd.reduce((a, b) => a + b, 0);
    const a = iv.map((x) => (sv > 0 ? x / sv : 1 / P.length)), b = idd.map((x) => (sdd > 0 ? x / sdd : 1 / P.length));
    const raw = P.map((_, i) => 0.5 * a[i] + 0.5 * b[i]);
    const auto = capWeights(raw, o.cap, invest);
    const man = opt.overrides && P.every((p) => Number.isFinite(opt.overrides[p.id])) ? P.map((p) => Math.max(0, opt.overrides[p.id])) : null;
    const w = man || auto, used = w.reduce((x, y) => x + y, 0);
    const rows = P.map((p, i) => ({ ...p, a: a[i], b: b[i], raw: raw[i], auto: auto[i], w: w[i], eur: Math.round(w[i] * o.capital), capped: !man && auto[i] >= o.cap - 1e-9 }));
    return { rows, reserve: Math.max(0, 1 - used), reserveEur: Math.round(Math.max(0, 1 - used) * o.capital), capital: o.capital, opt: o, manual: !!man, over: used > 1 + 1e-9 };
  }
  // held : { id → montant détenu (€) }, "reserve" compris. Dérive relative à la cible ; poches détenues hors D3 signalées.
  function drift(T, held = {}, band = T.opt?.band ?? DEF.band) {
    const ids = new Set(T.rows.map((r) => r.id));
    const total = Object.values(held).filter(Number.isFinite).reduce((a, b) => a + b, 0);
    const rows = T.rows.map((r) => {
      const h = held[r.id];
      if (!Number.isFinite(h)) return { id: r.id, held: null, d: null, out: false, action: null };
      const tgt = total > 0 ? r.w * total : r.eur, d = tgt > 0 ? h / tgt - 1 : null, out = d != null && Math.abs(d) > band;
      return { id: r.id, held: h, tgtEur: Math.round(tgt), d, out, action: out ? Math.round(tgt - h) : 0 };
    });
    const orphans = Object.entries(held).filter(([k, v]) => k !== "reserve" && !ids.has(k) && v > 0).map(([id, v]) => ({ id, held: v }));
    return { total, rows, orphans, band, nOut: rows.filter((x) => x.out).length + orphans.length };
  }
  // rendements journaliers : { "AAAA-MM-JJ" → Π(1 + r) − 1 } sur les cycles du jour UTC
  function dailyReturns(entry) {
    const out = {};
    for (const x of entry?.d2?.book?.returns || []) {
      if (!Array.isArray(x) || !Number.isFinite(x[0]) || !Number.isFinite(x[1])) continue;
      const d = new Date(x[0]).toISOString().slice(0, 10); out[d] = (1 + (out[d] ?? 0)) * (1 + x[1]) - 1;
    }
    return out;
  }
  const pearson = (a, b) => {
    const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
    return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
  };
  // corrélation glissante par paire de poches : les `window` derniers jours communs, chiffre seulement à partir de `min` jours
  function correlation(P, { window = DEF.corrWindow, min = DEF.corrMin } = {}) {
    const D = P.map((p) => dailyReturns(p.entry)), pairs = [];
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const days = Object.keys(D[i]).filter((d) => d in D[j]).sort(), last = days.slice(-window);
      const rho = last.length >= min ? pearson(last.map((d) => D[i][d]), last.map((d) => D[j][d])) : null;
      pairs.push({ a: P[i].id, b: P[j].id, an: P[i].name, bn: P[j].name, common: days.length, n: last.length, from: last[0] ?? null, to: last.at(-1) ?? null, rho, enough: last.length >= min });
    }
    return { pairs, window, min, enough: pairs.some((p) => p.enough) };
  }
  // coûts d'un trade : journalisés, sinon estimés (perp), sinon inconnus (Polymarket antérieur au journal)
  function tradeCost(t, sim = DEF.sim) {
    if (Number.isFinite(t.fees) && Number.isFinite(t.exec)) return { fees: t.fees, exec: t.exec, src: "journal" };
    if (/^PM/.test(String(t.T)) || !Number.isFinite(t.pnl) || !(t.entry > 0) || !(t.exit > 0)) return null;
    const dir = t.side === "short" ? -1 : 1, f = sim.fee, s = sim.slippage;
    const qty = Number.isFinite(t.qty) ? t.qty : t.pnl / (dir * (t.exit - t.entry) - f * (t.entry + t.exit));
    if (!(qty > 0) || !Number.isFinite(qty)) return null;
    const fees = Number.isFinite(t.fees) ? t.fees : f * qty * (t.entry + t.exit);
    const exec = qty * (Math.abs(t.entry - t.entry / (1 + dir * s)) + Math.abs(t.exit / (1 - dir * s) - t.exit));
    return { fees, exec, src: "estimé" };
  }
  // décomposition par poche : net (tous les trades), et sur les trades couverts : brut, frais, exécution, part des coûts
  function costs(P, sim = DEF.sim) {
    const rows = P.map((p) => {
      const tr = p.entry?.d2?.book?.trades || [];
      let net = 0, cNet = 0, fees = 0, exec = 0, n = 0, est = 0;
      for (const t of tr) {
        if (Number.isFinite(t.pnl)) net += t.pnl;
        const c = tradeCost(t, sim); if (!c) continue;
        n++; if (c.src === "estimé") est++; cNet += t.pnl; fees += c.fees; exec += c.exec;
      }
      const cost = fees + exec, gross = cNet + cost;
      return { id: p.id, name: p.name, trades: tr.length, covered: n, estimated: est, net, cNet, gross, fees, exec, cost,
        ofGross: gross > 0 ? cost / gross : null, ofNet: Math.abs(cNet) > 1e-9 ? cost / Math.abs(cNet) : null };
    });
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0), cost = sum("cost"), gross = sum("gross"), cNet = sum("cNet");
    return { rows, total: { trades: sum("trades"), covered: sum("covered"), estimated: sum("estimated"), net: sum("net"), cNet, gross, fees: sum("fees"), exec: sum("exec"), cost,
      ofGross: gross > 0 ? cost / gross : null, ofNet: Math.abs(cNet) > 1e-9 ? cost / Math.abs(cNet) : null } };
  }
  // Repère diagnostique Kelly rétréci plafonné (KellyCore, miroir de lib/cost_drag.mjs) : μ_net = rendement journalier moyen
  // du livre D2, Σ par paires sur les jours communs (≥ 7), κ = 0,25, δ = 0,50, réserve 10 %, plafond 40 %. Distinct des poids
  // actifs, jamais appliqué. Poches de moins de 7 jours : hors repère (poids 0). t = μ / (σ / √jours) pour juger le bruit.
  const KELLY = Object.freeze({ kellyFraction: 0.25, shrinkage: 0.5, reserve: 0.1, maxWeight: 0.4, minDays: 7, minCommon: 7 });
  function kelly(P, K = (typeof KellyCore !== "undefined" ? KellyCore : null), o = KELLY) {
    if (!K || !P.length) return null;
    const D = P.map((p) => dailyReturns(p.entry)), ok = D.map((d) => Object.keys(d).length >= o.minDays), idx = P.map((_, i) => i).filter((i) => ok[i]);
    if (!idx.length) return { rows: P.map((p) => ({ id: p.id, name: p.name, w: 0, days: Object.keys(dailyReturns(p.entry)).length, mu: null, t: null, eligible: false })), cash: 1, opt: o, n: 0 };
    const DK = idx.map((i) => D[i]), mu = DK.map((d) => { const v = Object.values(d); return v.reduce((x, y) => x + y, 0) / v.length; });
    const { cov } = K.pairwiseCovariance(DK, { minCommon: o.minCommon });
    const r = K.solve({ muNet: mu, cov, kellyFraction: o.kellyFraction, shrinkage: o.shrinkage, reserve: o.reserve, maxWeight: o.maxWeight });
    const rows = P.map((p, i) => { const k = idx.indexOf(i), days = Object.keys(D[i]).length;
      return k < 0 ? { id: p.id, name: p.name, w: 0, days, mu: null, t: null, eligible: false }
        : { id: p.id, name: p.name, w: r.weights[k], days, mu: mu[k], t: cov[k][k] > 0 ? mu[k] / Math.sqrt(cov[k][k] / days) : null, eligible: true, capped: r.weights[k] >= o.maxWeight - 1e-9 }; });
    return { rows, cash: r.cashWeight, opt: o, n: idx.length, noisy: rows.some((x) => x.eligible && x.t != null && Math.abs(x.t) < 2) };
  }
  // Identifiabilité de la part des coûts (FiellerCore, miroir de lib/fieller_friction.mjs) : sur les trades couverts,
  // brut = PnL net + frais + exécution, coût = frais + exécution ; IC de Fieller à 95 % de θ = E[coût] / E[brut], non borné
  // tant que le brut moyen n'est pas significatif (A = ḡ² − z² v_g ≤ 0).
  function fieller(P, F = (typeof FiellerCore !== "undefined" ? FiellerCore : null), sim = DEF.sim) {
    if (!F) return null;
    const rows = P.map((p) => {
      const pairs = [];
      for (const t of p.entry?.d2?.book?.trades || []) { const c = tradeCost(t, sim); if (c && Number.isFinite(t.pnl)) pairs.push({ gross: t.pnl + c.fees + c.exec, cost: c.fees + c.exec }); }
      const f = F.costShare(pairs);
      return { id: p.id, name: p.name, fieller: f, reading: F.classify(f) };
    });
    return { rows, byId: Object.fromEntries(rows.map((r) => [r.id, r.fieller])) };
  }
  // Porte séquentielle à tout instant (SequentialCore, miroir de lib/sequential_gate.mjs) : net par trade couvert = PnL net
  // (frais et exécution déjà déduits) rapporté au capital du livre, en pb, dans l'ordre de clôture. A priori fixé par règle,
  // jamais ajusté sur l'échantillon : 250 pb si plus de la moitié des trades couverts sont Polymarket, 100 pb sinon.
  const SEQ = Object.freeze({ alpha: 0.05, priorStdPerpBp: 100, priorStdPolymarketBp: 250, minTrades: 5, maxTotalTrades: 20000 });
  function sequential(P, S = (typeof SequentialCore !== "undefined" ? SequentialCore : null), sim = DEF.sim) {
    if (!S) return null;
    const rows = P.map((p) => {
      const book = p.entry?.d2?.book || {}, cap = book.capital || 10000;
      const tr = (book.trades || []).filter((t) => tradeCost(t, sim) && Number.isFinite(t.pnl)).sort((a, b) => (a.tClose ?? 0) - (b.tClose ?? 0));
      const pm = tr.filter((t) => /^PM/.test(String(t.T))).length, priorStd = tr.length > 0 && pm * 2 > tr.length ? SEQ.priorStdPolymarketBp : SEQ.priorStdPerpBp;
      const s = S.computeAnytimeNetSequence(tr.map((t) => (t.pnl / cap) * 1e4), { alpha: SEQ.alpha, priorStd, minTrades: SEQ.minTrades });
      const k = s.n >= SEQ.minTrades ? S.estimateAdditionalTradesToCertify({ currentN: s.n, meanNet: s.meanNet, perTradeStd: s.sampleStd, alpha: SEQ.alpha, priorStd, maxTotalTrades: SEQ.maxTotalTrades }) : null;
      const all = book.trades || [], t0 = Math.min(...all.map((t) => t.tOpen).filter(Number.isFinite)), t1 = Math.max(...all.map((t) => t.tClose).filter(Number.isFinite));
      const perDay = t1 > t0 ? all.length / ((t1 - t0) / 864e5) : null; // rythme de trades du livre, pour traduire les trades restants en jours
      return { id: p.id, name: p.name, priorStd, seq: s, proj: k, perDay };
    });
    return { rows, opt: SEQ };
  }
  return { DEF, KELLY, SEQ, pockets, target, drift, capWeights, sd, dailyReturns, correlation, tradeCost, costs, kelly, fieller, sequential };
})();
if (typeof module !== "undefined") module.exports = AllocCore;
