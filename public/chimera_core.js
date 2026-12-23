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

  // relevés antérieurs au correctif du parseur : « hit (LOW) » lu à l'envers, résultats d'entreprise pris pour un cours, semaine déjà passée
  const misread = (a) => /revenue|guidance|\bguide\b/i.test(a?.q || "") || (/hit \(low\)/i.test(a?.q || "") && a.kind === "touch_up") || (/week of/i.test(a?.q || "") && a.T_days > 60);
  function model(data) {
    const raw = data && typeof data === "object" ? data : {};
    const keep = (l) => (Array.isArray(l) ? l.filter((a) => !misread(a)) : l), fixed = (Array.isArray(raw.top) ? raw.top : []).some(misread);
    const d = fixed ? { ...raw, top: keep(raw.top), leadLag: keep(raw.leadLag) } : raw, dropped = fixed ? raw.top.length - d.top.length : 0;
    if (fixed && raw.stats) d.stats = { ...raw.stats, signals: d.top.length };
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
    const dionysos = dionysosModel(d.dionysos), orpheus = orpheusModel(d.orpheus);
    return { at: d.at || null, empty: !gauge && !rows.length && !weights.length, regime: reg, gauge, rows, leads, weights, dionysos, orpheus,
      bayesRegime: d.bayes?.regime || null, stats, techBlock: !!sp?.blockTechShorts, techDivergence: num(sp?.techDivergence),
      dropped, loadings: sp?.loadings && typeof sp.loadings === "object" ? Object.entries(sp.loadings).map(([k, v]) => ({ asset: k, f1: num(v?.f1), f2: num(v?.f2), block: v?.block || "" })) : [] };
  }
  /* Project Dionysos : horloge thermodynamique, Hurst, pièges Lotka-Volterra, journal du Saboteur Red-Team */
  const TEMP = { FROZEN: ["Gelé", "cyan"], COLD: ["Froid", "cyan"], WARM: ["Tiède", "neutral"], HOT: ["Chaud", "warn"], CRITICAL_SURGE: ["Poussée critique", "warn"] };
  const PHASE = { CRYSTALLINE: ["Cristallin", "cyan"], NOISE: ["Bruit", "neutral"], TRANSITION: ["Transition", "warn"], BALLISTIC: ["Balistique", "warn"] };
  const ATTACK = { entropy: "entropique", trap: "piège", longshot: "longshot", lag: "retard", phantom: "corrélation fantôme", hypnosis: "concentration du discours" };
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
        label: v.trap_score >= 0.4 ? "piège à vendeurs (short squeeze)" : v.trap_score <= -0.4 ? "piège à acheteurs (cascade de longs)" : "calme", crowd: v.crowd || "—", dynamic: !!v.dynamic, phase: ({ PREDATOR_BLOOM: "pression en hausse", PREY_RECOVERY: "liquidité en reconstitution", PREDATOR_DECLINE: "pression en baisse", GRAZING: "équilibré" })[v.phase] || v.phase || null, alert: Math.abs(v.trap_score) >= 0.4 }));
    const rt = d.redTeam && typeof d.redTeam === "object" ? d.redTeam : {};
    const recent = (Array.isArray(rt.recent) ? rt.recent : []).filter(Boolean).slice(-12).reverse().map((r) => ({ id: String(r.id || "?"), verdict: r.verdict === "veto" ? "Veto" : r.verdict === "halve" ? "Taille ÷ 2" : "Passé",
      tone: r.verdict === "veto" ? "down" : r.verdict === "halve" ? "warn" : "neutral", hits: (Array.isArray(r.hits) ? r.hits : []).map((h) => ATTACK[h] || h).join(", ") || "aucune faille", at: r.at || null }));
    const total = num(rt.total) ?? 0;
    return { empty: !thermo.length && !traps.length && !total, thermo, traps, alerts: traps.filter((t) => t.alert).length,
      redTeam: { total, vetoes: num(rt.vetoes) ?? 0, halved: num(rt.halved) ?? 0, recent } };
  }
  /* Project Orpheus : bugs de convexité Polymarket, hypnose lexicale de la foule, résonance acoustique des carnets */
  const BUG = { strike_monotonicity: "Inversion de strike", calendar_monotonicity: "Inversion d'échéance", duplicate_divergence: "Doublon divergent" };
  function orpheusModel(x) {
    const d = x && typeof x === "object" ? x : {};
    const bugs = (Array.isArray(d.convexity) ? d.convexity : []).filter((b) => b && typeof b === "object").map((b) => ({ type: BUG[b.type] || String(b.type || "?"), asset: b.asset || "",
      gap: num(b.gap) == null ? "—" : (b.gap * 100).toFixed(1).replace(".", ",") + " pts", cost: num(b.cost) == null ? "—" : b.cost.toFixed(3).replace(".", ","),
      rich: b.rich ? `${String(b.rich.q || "").slice(0, 70)} (${p2(b.rich.p)})` : "—", cheap: b.cheap ? `${String(b.cheap.q || "").slice(0, 70)} (${p2(b.cheap.p)})` : "—", trade: String(b.trade || "") }));
    const hy = d.hypnosis && typeof d.hypnosis === "object" ? d.hypnosis : {};
    const crowd = Object.entries(hy).filter(([k, v]) => v && typeof v === "object" && k !== "_ALL").sort((a, b) => (b[1].hhiRatio ?? 0) - (a[1].hhiRatio ?? 0))
      .map(([asset, v]) => ({ asset, state: v.state === "CROWD_HYPNOSIS" ? "Concentré" : "Diversifié", tone: v.state === "CROWD_HYPNOSIS" ? "down" : "up", posts: num(v.posts) ?? 0,
        hhi: num(v.hhiRatio) == null ? "—" : v.hhiRatio.toFixed(2).replace(".", ",") + "×", lzw: num(v.lzwDrop) == null ? "—" : (v.lzwDrop > 0 ? "−" : "+") + Math.abs(Math.round(v.lzwDrop * 100)) + " %",
        top: (Array.isArray(v.top) ? v.top : []).slice(0, 3).map((t) => (Array.isArray(t) ? t[0] : t)).join(" · ") }));
    const ac = d.acoustic && typeof d.acoustic === "object" ? d.acoustic : {};
    const acoustic = Object.entries(ac).filter(([, v]) => v && typeof v === "object").map(([coin, v]) => ({ coin, mechanical: !!v.mechanical,
      spatial: num(v.spatial?.purity) == null ? "—" : Math.round(v.spatial.purity * 100) + " %", temporal: num(v.temporal?.purity) == null ? "—" : Math.round(v.temporal.purity * 100) + " %",
      period: num(v.spatial?.period) ?? num(v.temporal?.period) })).sort((a, b) => b.mechanical - a.mechanical);
    return { empty: !bugs.length && !crowd.length && !acoustic.length, bugs, crowd, hypnotized: crowd.filter((c) => c.tone === "down").length, acoustic };
  }
  return { model, dionysosModel, orpheusModel, REGIMES, HERDING };
})();
if (typeof globalThis !== "undefined") globalThis.ChimeraCore = ChimeraCore;
