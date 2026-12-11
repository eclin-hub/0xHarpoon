"use strict";
/* Project Zephyr · modèle de présentation de l'onglet « Zephyr · Arbitrage météo d'ensemble ».
   Fonctions pures (aucun DOM) : la vue (zephyr.js) les met en forme ; les tests les exécutent sous Node.
   Repli gracieux : fichier absent, vide ou partiel → sections vides, jamais d'exception. */
const ZephyrCore = (() => {
  const SCALES = { paper: { label: "10 000 $ Paper", capital: 10000 }, real: { label: "1 000 $ Réel", capital: 1000 } };
  const DIV = { D2: ["D2 · live", "up"], D3: ["D3 · champion", "up"], D1Q: ["D1 qualifiée", "neutral"], OUT: ["Éliminée", "down"], D1: ["D1", "neutral"] };
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const fr = (x, d = 1) => x.toFixed(d).replace(".", ",");
  const pct = (x, d = 1) => (num(x) == null ? "—" : fr(x * 100, d) + " %");
  const pts = (x) => (num(x) == null ? "—" : (x > 0 ? "+" : "") + fr(x * 100, 1) + " pts");
  const usd = (x) => (num(x) == null ? "—" : fr(x, x >= 100 ? 0 : 2) + " $");
  const temp = (c, unit) => (num(c) == null ? "—" : unit === "F" ? fr(c * 1.8 + 32, 1) + " °F" : fr(c, 1) + " °C");
  const DAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  const dayLabel = (iso) => { const [y, m, d] = String(iso || "").split("-").map(Number); if (!y) return "—"; const t = new Date(Date.UTC(y, m - 1, d)); return `${DAYS[t.getUTCDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`; };
  const CITY = (x) => String(x || "").replace(/\b\w/g, (c) => c.toUpperCase());
  // télémétrie des filtres d'entrée D2 (weather_strategies.mjs : e.telemetry) : refus cumulés par motif, échantillon vers 30 trades
  const REJ = [["edge_insuffisant", "Edge insuffisant"], ["spread_trop_large", "Spread trop large"], ["profondeur_L2", "Profondeur L2"], ["hors_univers", "Hors univers"], ["autre", "Autres"]];
  const int = (n) => Math.round(n).toLocaleString("fr-FR");
  function telemetry(t) {
    if (!t || typeof t !== "object") return null;
    const R = t.rejects || {}, total = REJ.reduce((a, [k]) => a + (num(R[k]) ?? 0), 0);
    const n = num(t.sample?.trades) ?? 0, target = num(t.sample?.target) ?? 30;
    return { total: int(total), cycles: num(t.cycles) ?? 0, since: t.since ? dayLabel(String(t.since).slice(0, 10)) : "—",
      rows: REJ.map(([k, l]) => ({ key: k, label: l, n: int(num(R[k]) ?? 0), last: num(t.last?.[k]) ?? 0, share: total ? pct((num(R[k]) ?? 0) / total, 0) : "—" })).filter((r) => r.key !== "autre" || r.n !== "0"),
      progress: { n, target, pct: Math.min(1, n / target), label: `${n} / ${target} trades live`, done: n >= target } };
  }

  function model(data, scale = "real") {
    const d = data && typeof data === "object" ? data : {};
    const sc = SCALES[scale] ? scale : "real", key = sc === "paper" ? "paper" : "micro";
    const markets = (Array.isArray(d.markets) ? d.markets : []).filter((m) => m && typeof m === "object").map((m) => {
      const bins = (Array.isArray(m.bins) ? m.bins : []).filter(Boolean).map((b) => ({ label: String(b.label || "?"), price: pct(b.ask ?? b.price, 0), pMeteo: pct(b.pMeteo, 0),
        edge: pts(b.edge), edgeTone: num(b.edge) == null ? "neutral" : b.edge >= 0.12 ? "up" : b.edge <= -0.12 ? "down" : "neutral", depth: usd(b.depthUsd), hot: num(b.edge) != null && Math.abs(b.edge) >= 0.12 }));
      const best = bins.filter((b) => b.hot).length;
      return { key: m.key || `${m.city}|${m.date}`, city: m.cityName || CITY(m.city), station: [m.name, m.icao].filter(Boolean).join(" · "), date: dayLabel(m.date), unit: m.unit === "F" ? "°F" : "°C",
        tradable: !!m.tradable, lead: num(m.leadDays) == null ? "—" : fr(m.leadDays, 1) + " j",
        ensemble: temp(m.dist?.mu, m.unit), sigma: num(m.dist?.sigma) == null ? "—" : "± " + fr(m.dist.sigma * (m.unit === "F" ? 1.8 : 1), 1), consensus: temp(m.consensus, m.unit),
        members: m.dist?.n ?? 0, models: m.dist?.models ? Object.entries(m.dist.models).map(([k, v]) => `${k.toUpperCase()} ${temp(v.mu, m.unit)} (${v.n})`).join(" · ") : "",
        normal: m.normal ? temp(m.normal.mu, m.unit) : "—", zMkt: num(m.anomaly?.zMkt), zEns: num(m.anomaly?.zEns), bins, hot: best };
    });
    const signals = (Array.isArray(d.signals) ? d.signals : []).filter(Boolean).map((s) => {
      const sz = s[key] || {};
      return { strategy: s.strategy === "zephyr-2" ? "Zephyr-2" : "Zephyr-1", where: `${s.cityName || CITY(s.city)} · ${dayLabel(s.date)}`, bet: `${s.side === "No" ? "NON" : "OUI"} « ${s.label} »`,
        tone: s.side === "No" ? "down" : "up", p: pct(s.p, 0), ask: pct(s.ask, 0), edge: pts(s.edge), depth: usd(s.depthUsd), ticket: num(sz.usd) == null ? "—" : usd(sz.usd),
        why: num(sz.usd) == null ? sz.why || "" : sz.capBy ? `plafond : ${sz.capBy}` : "", liquid: s.liquid !== false };
    });
    const league = (Array.isArray(d.league) ? d.league : []).filter(Boolean).map((e) => {
      const b = e[key] || {}, dv = DIV[e.division] || [String(e.division || "—"), "neutral"];
      return { id: e.id, name: e.name || e.id, division: dv[0], tone: dv[1], outReason: e.outReason || null, equity: usd(b.equity), ret: pct(b.totalReturn), trades: b.trades ?? 0,
        pf: num(b.profitFactor) == null ? "—" : fr(b.profitFactor, 2), dd: pct(b.maxDrawdown), open: b.open ?? 0, exposure: usd(b.exposure),
        lab: e.d1 ? `Labo : ${e.d1.trades} trades, PF ${num(e.d1.profitFactor) == null ? "—" : fr(e.d1.profitFactor, 2)}, survie ${pct(e.d1.stressSurvivalRate, 0)}` + (e.d1.protocol35 ? ` · protocole 35 : ${e.d1.protocol35.pass ? "réussi" : "échoué"} (PF hors Labo ${num(e.d1.protocol35.oosPF) == null ? "—" : fr(e.d1.protocol35.oosPF, 2)}, DD max ${pct(e.d1.protocol35.maxDrawdown)})` : "") : "",
        telemetry: ["D2", "D3"].includes(e.division) ? telemetry(e.telemetry) : null,
        positions: sc === "real" ? (e.positions || []).map((p) => `${p.cityName || CITY(p.city)} ${dayLabel(p.date)} · ${p.side === "No" ? "NON" : "OUI"} « ${p.label} » · ${usd(p.cost)}`) : [] };
    });
    const tickets = signals.map((s) => s.ticket).filter((t) => t !== "—");
    return { at: d.at || null, empty: !markets.length && !league.length, scale: sc, scaleLabel: SCALES[sc].label, capital: SCALES[sc].capital, markets, signals, league,
      stats: { markets: markets.length, tradable: markets.filter((m) => m.tradable).length, signals: signals.length, hot: markets.reduce((a, m) => a + m.hot, 0) }, tickets };
  }
  return { model, telemetry, SCALES };
})();
if (typeof globalThis !== "undefined") globalThis.ZephyrCore = ZephyrCore;
