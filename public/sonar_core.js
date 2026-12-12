"use strict";
/* SONAR v2 · modèle de présentation de paper/sonar.json (écrit à chaque cycle horaire par lib/paper/sonar_scan.mjs).
   Pur et sans DOM : testé sous vm (test/paper/sonar_front.test.mjs). Lu par le bloc « Audit d'échelles » de Ligues & Labo
   (sonar.js) et par le calque « Tension de queue SONAR » du Cockpit (cockpit.js).
   Lecture : H(x) = −ln q (q : cote du Oui « le cours touche la barrière ») en fonction de la distance x au cours ; points =
   barreaux cotés (bid / ask en barre), bande = enveloppe de Kou-Wang calibrée sur l'échelle (σ réalisée, sauts ajustés). */
const SonarCore = (() => {
  const ASSET = { BTC: "Bitcoin", ETH: "Ether", SOL: "Solana", XRP: "XRP", DOGE: "Dogecoin", GOLD: "Or", SILVER: "Argent", CL: "Pétrole (WTI)", SP500: "S&P 500", NVDA: "Nvidia" };
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const fr = (x, d = 3) => (x == null ? "—" : x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const lvl = (v) => (v >= 1000 ? Math.round(v).toLocaleString("fr-FR") : String(+Number(v).toPrecision(6)));
  const day = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : "—"; };
  // distance au cours (part du cours) : barrière basse 1 − e^(−x), haute e^x − 1
  const dist = (x, side) => (side === "upper" ? Math.exp(x) - 1 : 1 - Math.exp(-x));
  const Hq = (q) => -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, q)));

  function ladder(L, i) {
    const side = L.side === "upper" ? "upper" : "lower";
    const rungs = (Array.isArray(L.rungs) ? L.rungs : []).filter((r) => num(r?.barrier) && num(r?.mid) && num(r?.x)).map((r) => ({
      barrier: r.barrier, label: lvl(r.barrier), mid: r.mid, bid: num(r.bid) ?? r.mid, ask: num(r.ask) ?? r.mid, spr: num(r.spr), x: r.x, dist: dist(r.x, side), title: r.title || "",
      H: Hq(r.mid), Hlo: Hq(num(r.ask) ?? r.mid), Hhi: Hq(num(r.bid) ?? r.mid) }));
    const env = (Array.isArray(L.envelope) ? L.envelope : []).filter((e) => num(e?.x) && num(e?.mid)).map((e) => ({ x: e.x, dist: dist(e.x, side), H: Hq(e.mid), Hlo: Hq(num(e.hi) ?? e.mid), Hhi: Hq(num(e.lo) ?? e.mid) }));
    const pairs = (Array.isArray(L.pairs) ? L.pairs : []).map((p) => ({ floor: num(p.guaranteedFloorProfit), cost: num(p.entryCost),
      text: `Oui ${lvl(p.innerBarrier)} + Non ${lvl(p.outerBarrier)} : coût ${fr(num(p.entryCost))} → plancher ${fr(num(p.guaranteedFloorProfit))} (+1 si seule ${lvl(p.innerBarrier)} est touchée)` }));
    const a = L.audit;
    const audit = !a ? null : a.reason ? { tone: "muted", text: `Barreau externe ${lvl(a.barrier)} : Kou-Wang ne reproduit pas les barreaux internes dans leur fourchette, pas de lecture.` }
      : a.signal ? { tone: "warn", text: `Barreau externe ${lvl(a.barrier)} : bid ${fr(a.bid)} au-dessus de la borne Kou-Wang ${fr(a.qKouHi)} de plus de ${fr(a.threshold)} → surcote mesurée.` }
      : { tone: "up", text: `Barreau externe ${lvl(a.barrier)} : bid ${fr(a.bid)} dans l'enveloppe Kou-Wang (borne ${fr(a.qKouHi)}, seuil ${fr(a.threshold)}).` };
    const kou = L.kou ? `λ ${fr(num(L.kou.lambda), 1)} sauts / an · saut moyen ${num(L.kou.eta) ? fr((1 - Math.exp(-1 / L.kou.eta)) * 100, 1) + " %" : "—"}${L.kou.exactFit ? "" : " · ajustement approché"}` : null;
    const all = [...rungs.map((r) => r.Hhi), ...env.map((e) => e.Hhi)].filter(Number.isFinite);
    return { id: `${L.asset}|${side}|${L.end}|${i}`, asset: L.asset, assetLabel: ASSET[L.asset] || L.asset, side, sideLabel: side === "upper" ? "barrières hautes « reach »" : "barrières basses « dip to »",
      end: day(L.end), days: num(L.days), sigma: num(L.sigma), spot: num(L.spot), rungs, env, pairs, audit, kou,
      plot: { xMax: Math.max(...rungs.map((r) => r.dist), ...env.map((e) => e.dist), 0.01), yMax: all.length ? Math.min(8, Math.max(...all)) : 1 } };
  }

  function model(d) {
    const data = d && typeof d === "object" ? d : {};
    const ladders = (Array.isArray(data.ladders) ? data.ladders : []).map(ladder).filter((l) => l.rungs.length >= 2);
    const s = data.stats || {};
    return { at: data.at || null, empty: !ladders.length, ladders, model: data.model || "",
      stats: { ladders: ladders.length, rungs: ladders.reduce((a, l) => a + l.rungs.length, 0), pairs: num(s.pairs) ?? ladders.reduce((a, l) => a + l.pairs.length, 0), outer: num(s.outerSignals) ?? 0 } };
  }

  // bascules confirmées (double NIS) de β̂ pour un actif, dans [t0, t1] : dir −1 = pente en baisse (queue plus épaisse)
  function shifts(d, asset, t0 = -Infinity, t1 = Infinity) {
    const b = d?.beta?.[asset]; if (!b || !Array.isArray(b.shifts)) return [];
    return b.shifts.map((s) => ({ ...s, t: Date.parse(s.t) })).filter((s) => Number.isFinite(s.t) && s.t >= t0 && s.t <= t1).map((s) => ({
      t: s.t, dir: s.dir < 0 ? -1 : 1, tone: s.dir < 0 ? "down" : "up", beta: num(s.beta), z: num(s.z), nis: num(s.nis), rungs: num(s.rungs),
      label: s.dir < 0 ? "tension de queue en hausse (pente β̂ en baisse)" : "détente de la queue (pente β̂ en hausse)" }));
  }
  const tracks = (d, asset) => !!d?.beta?.[asset] && Array.isArray(d.beta[asset].points);
  return { model, shifts, tracks, dist, Hq };
})();
if (typeof module !== "undefined") module.exports = SonarCore;
