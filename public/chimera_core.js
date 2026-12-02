"use strict";
/* Project Chimera · modèle de présentation du panneau « Chimera · Cross-Venue & Régime spectral ».
   Fonctions pures (aucun DOM) : la vue (chimera.js) les met en forme ; les tests les exécutent sous Node.
   Repli gracieux : fichier absent, vide ou partiel → sections vides avec un message, jamais d'exception. */
const ChimeraCore = (() => {
  const REGIMES = {
    SYSTEMIC_HERDING: { label: "Herding systémique", tone: "down", text: "Les actifs bougent comme un seul : taille des nouvelles positions × 0,65, 2 positions au plus dans le même sens." },
    ROTATION: { label: "Rotation inter-classes", tone: "warn", text: "Un facteur sépare la tech de la crypto : pas de SHORT sur actions / indices quand la tech diverge par le haut." },
    DISPERSION: { label: "Dispersion", tone: "up", text: "Facteurs propres à chaque actif : le terrain le plus favorable à la sélection." },
  };
  const HERDING = 0.72;
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const p2 = (x) => (num(x) == null ? "—" : (x * 100).toFixed(1).replace(".", ",") + " %");
  const sgn = (x, d = 1) => (num(x) == null ? "—" : (x > 0 ? "+" : "") + (x * 100).toFixed(d).replace(".", ",") + " pts");

  function model(data) {
    const d = data && typeof data === "object" ? data : {};
    const sp = d.spectral && typeof d.spectral === "object" ? d.spectral : null;
    const abs = num(sp?.absorption);
    const reg = sp?.regime && REGIMES[sp.regime] ? { id: sp.regime, ...REGIMES[sp.regime] } : null;
    const gauge = abs == null ? null : { value: abs, pct: Math.max(0, Math.min(100, abs * 100)), threshold: HERDING * 100, label: p2(abs), herding: abs >= HERDING };
    const rows = (Array.isArray(d.top) ? d.top : []).filter((a) => a && typeof a === "object").map((a) => ({
      question: String(a.q || a.cid || "?"), asset: a.asset || "", kind: a.kind || "", pPM: p2(a.pPM), pHL: p2(a.pHL), dP: sgn(a.dP), z: num(a.z) == null ? "—" : a.z.toFixed(2).replace(".", ","),
      side: a.side || "—", tone: /Yes/.test(a.side || "") ? "up" : /No/.test(a.side || "") ? "down" : "neutral", ev: num(a.ev) == null ? "—" : (a.ev * 100).toFixed(0) + " %",
      conf: num(a.confidence) == null ? "—" : Math.round(a.confidence * 100) + " %", days: num(a.T_days) == null ? "—" : Math.round(a.T_days) + " j" }));
    const leads = (Array.isArray(d.leadLag) ? d.leadLag : []).filter(Boolean).map((l) => ({ text: `${l.type === "pm_leads" ? "Polymarket mène" : "Hyperliquid mène"} · ${l.asset || ""} → ${l.side || "—"}`,
      sub: `${String(l.q || "").slice(0, 80)} · cote ${sgn(l.pmMove2h)} en 2 h, implicite perp ${sgn(l.hlImplied2h)}`, conf: num(l.confidence) == null ? "—" : Math.round(l.confidence * 100) + " %" }));
    const active = d.bayes?.active && typeof d.bayes.active === "object" ? d.bayes.active : {};
    const table = d.bayes?.table?.[d.bayes?.regime]?.models || {};
    const weights = Object.entries(active).filter(([, m]) => num(m) != null).sort((a, b) => b[1] - a[1])
      .map(([model, m]) => ({ model, mult: m.toFixed(2).replace(".", ",") + "×", tone: m > 1.02 ? "up" : m < 0.98 ? "down" : "neutral", n: table[model]?.n ?? 0, p: table[model]?.p != null ? p2(table[model].p) : "—" }));
    const stats = d.stats && typeof d.stats === "object" ? d.stats : null;
    const dionysos = dionysosModel(d.dionysos);
    return { at: d.at || null, empty: !gauge && !rows.length && !weights.length, regime: reg, gauge, rows, leads, weights, dionysos,
      bayesRegime: d.bayes?.regime || null, stats, techBlock: !!sp?.blockTechShorts, techDivergence: num(sp?.techDivergence),
      loadings: sp?.loadings && typeof sp.loadings === "object" ? Object.entries(sp.loadings).map(([k, v]) => ({ asset: k, f1: num(v?.f1), f2: num(v?.f2), block: v?.block || "" })) : [] };
  }
  /* Project Dionysos : horloge thermodynamique, Hurst, pièges Lotka-Volterra, journal du Saboteur Red-Team */
  const TEMP = { FROZEN: ["Gelé", "cyan"], COLD: ["Froid", "cyan"], WARM: ["Tiède", "neutral"], HOT: ["Chaud", "warn"], CRITICAL_SURGE: ["Poussée critique", "down"] };
  const PHASE = { CRYSTALLINE: ["Cristallin", "up"], NOISE: ["Bruit", "neutral"], TRANSITION: ["Transition", "warn"], BALLISTIC: ["Balistique", "down"] };
  const ATTACK = { entropy: "entropique", trap: "piège", longshot: "longshot", lag: "retard", phantom: "corrélation fantôme" };
  const MAJORS = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "NVDA", "SOXL", "BRENTOIL"];
  function dionysosModel(x) {
    const d = x && typeof x === "object" ? x : {};
    const th = d.thermo && typeof d.thermo === "object" ? d.thermo : {};
    const thermo = Object.entries(th).filter(([, v]) => v && typeof v === "object").sort((a, b) => (MAJORS.indexOf(a[0]) + 99) % 99 - (MAJORS.indexOf(b[0]) + 99) % 99)
      .map(([asset, v]) => ({ asset, temp: TEMP[v.temperature]?.[0] ?? "—", tempTone: TEMP[v.temperature]?.[1] ?? "neutral", T: num(v.T) == null ? "—" : v.T.toFixed(2).replace(".", ","),
        hurst: num(v.hurst) == null ? "—" : v.hurst.toFixed(2).replace(".", ","), phase: PHASE[v.phase]?.[0] ?? "—", phaseTone: PHASE[v.phase]?.[1] ?? "neutral",
        tau: num(v.tau24) == null ? "—" : Math.round(v.tau24) + " h", hurstPct: num(v.hurst) == null ? null : Math.max(0, Math.min(100, v.hurst * 100)) }));
    const tr = d.traps && typeof d.traps === "object" ? d.traps : {};
    const traps = Object.entries(tr).filter(([, v]) => v && num(v.trap_score) != null).sort((a, b) => Math.abs(b[1].trap_score) - Math.abs(a[1].trap_score))
      .map(([coin, v]) => ({ coin, score: (v.trap_score > 0 ? "+" : "") + v.trap_score.toFixed(2).replace(".", ","), tone: v.trap_score >= 0.4 ? "up" : v.trap_score <= -0.4 ? "down" : "neutral",
        label: v.trap_score >= 0.4 ? "piège à vendeurs (short squeeze)" : v.trap_score <= -0.4 ? "piège à acheteurs (cascade de longs)" : "calme", crowd: v.crowd || "—", dynamic: !!v.dynamic, phase: v.phase || null, alert: Math.abs(v.trap_score) >= 0.4 }));
    const rt = d.redTeam && typeof d.redTeam === "object" ? d.redTeam : {};
    const recent = (Array.isArray(rt.recent) ? rt.recent : []).filter(Boolean).slice(-12).reverse().map((r) => ({ id: String(r.id || "?"), verdict: r.verdict === "veto" ? "Veto" : r.verdict === "halve" ? "Taille ÷ 2" : "Passé",
      tone: r.verdict === "veto" ? "down" : r.verdict === "halve" ? "warn" : "neutral", hits: (Array.isArray(r.hits) ? r.hits : []).map((h) => ATTACK[h] || h).join(", ") || "aucune faille", at: r.at || null }));
    const total = num(rt.total) ?? 0;
    return { empty: !thermo.length && !traps.length && !total, thermo, traps, alerts: traps.filter((t) => t.alert).length,
      redTeam: { total, vetoes: num(rt.vetoes) ?? 0, halved: num(rt.halved) ?? 0, recent } };
  }
  return { model, dionysosModel, REGIMES, HERDING };
})();
if (typeof globalThis !== "undefined") globalThis.ChimeraCore = ChimeraCore;
