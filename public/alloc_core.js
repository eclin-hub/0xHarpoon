"use strict";
/* Allocation D3 · modèle pur (sans DOM : testé dans test/paper/terminal_front.test.mjs).
   Cible par défaut : inverse-volatilité / inverse-drawdown, pour égaliser la contribution au risque de chaque poche D3.
     a_i = (1/σ_i) / Σ(1/σ)   σ_i : écart-type des rendements par cycle du livre D2 de la stratégie (book.returns)
     b_i = (1/DD_i) / Σ(1/DD) DD_i : drawdown maximal du livre (metrics.maxDrawdown)
     w_i = ½·a_i + ½·b_i, appliqué au capital investi (capital × (1 − réserve)).
   Plafond par poche (part du capital total) avec redistribution itérative aux poches non plafonnées ; si toutes le sont,
   le surplus rejoint la réserve. Planchers sur σ et DD : un livre presque sans perte ne doit pas tout absorber.
   Dérive : montant détenu / montant cible − 1 ; hors de la bande ±band, la poche est à rééquilibrer. */
const AllocCore = (() => {
  const DEF = Object.freeze({ capital: 5000, reserve: 0.1, cap: 0.4, band: 0.1, volFloor: 0.001, ddFloor: 0.01 });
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
  return { DEF, pockets, target, drift, capWeights, sd };
})();
if (typeof module !== "undefined") module.exports = AllocCore;
