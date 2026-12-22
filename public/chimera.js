"use strict";
/* Project Chimera · panneau « Chimera · Cross-Venue & Régime spectral ». Lecture seule de paper/cross_venue_signals.json
   (écrit à chaque cycle horaire par l'agent : scripts/paper.mjs). Modèle de présentation : ChimeraCore (chimera_core.js). */
/* Project Dionysos : sous-panneau « Physique, Écologie & Red-Team » (section dionysos du même fichier). */
App.views.chimera = (() => {
  const z = {}, D = { data: null, at: 0, err: null };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  async function load(force) {
    if (!force && Date.now() - D.at < 60e3) return;
    D.at = Date.now();
    const b = base();
    if (!b) { D.err = "Version instantanée : le fichier de l'agent n'est pas disponible ici."; return; }
    try { const r = await fetch(b + "cross_venue_signals.json?t=" + Date.now(), { cache: "no-store" }); D.data = r.ok ? await r.json() : null; D.err = r.ok ? null : r.status === 404 ? null : "HTTP " + r.status; }
    catch (e) { D.data = null; D.err = String(e.message || e); }
  }
  const bar = (g) => h("div", { class: "chim-gauge", role: "img", "aria-label": `Absorption systémique ${g.label}` },
    h("div", { class: "chim-track" }, h("div", { class: "chim-fill" + (g.herding ? " hot" : ""), style: `width:${g.pct}%` }), h("div", { class: "chim-thr", style: `left:${g.threshold}%`, title: "seuil de herding : 72 %" })),
    h("div", { class: "chim-scale mono" }, h("span", {}, "0 %"), h("span", { style: `left:${g.threshold}%` }, "72 %"), h("span", {}, "100 %")));
  function render() {
    const m = ChimeraCore.model(D.data);
    const when = m.at ? new Date(m.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
    z.state.replaceChildren(m.empty ? empty(D.err ? `Données Chimera indisponibles (${D.err}).` : "Pas encore de données Chimera : elles apparaîtront après le prochain cycle horaire de l'agent.") : h("span", { class: "muted" }, when ? `Calculé le ${when}` : ""));
    // régime spectral
    z.regime.replaceChildren(m.gauge ? h("div", {},
      h("div", { style: "display:flex;align-items:baseline;gap:12px;flex-wrap:wrap" }, h("div", { class: "v " + (m.regime?.tone || ""), style: "font:500 1.7rem var(--font-display)" }, m.gauge.label),
        m.regime ? h("span", { class: "chip " + m.regime.tone }, m.regime.label) : null, m.techBlock ? h("span", { class: "chip warn" }, "SHORT tech bloqués") : null),
      bar(m.gauge), m.regime ? h("p", { class: "muted", style: "margin:8px 0 0;font-size:.8rem" }, m.regime.text) : null,
      m.loadings.length ? h("div", { class: "chips", style: "margin-top:10px" }, m.loadings.map((l) => h("span", { class: "chip neutral", title: `facteur 1 : ${l.f1} · facteur de rotation : ${l.f2}` }, `${l.asset} ${l.f2 != null ? (l.f2 >= 0 ? "+" : "") + l.f2.toFixed(2) : ""}`))) : null)
      : empty("Régime spectral pas encore calculé."));
    // inefficiences
    z.table.replaceChildren(m.rows.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Marché", "P Polymarket", "P Hyperliquid", "ΔP", "Z", "Signal", "Espérance", "Confiance", "Échéance"].map((t, i) => h("th", { scope: "col", class: i ? "r" : "" }, t)))),
      h("tbody", {}, m.rows.map((r) => h("tr", {}, h("td", {}, h("b", {}, r.question), h("span", { class: "sub2" }, `${r.asset} · ${r.kind}`)), h("td", { class: "r mono" }, r.pPM), h("td", { class: "r mono" }, r.pHL),
        h("td", { class: "r mono" }, r.dP), h("td", { class: "r mono" }, r.z), h("td", { class: "r" }, h("span", { class: "chip " + r.tone }, r.side)), h("td", { class: "r mono" }, r.ev), h("td", { class: "r mono" }, r.conf), h("td", { class: "r mono" }, r.days))))))
      : empty("Aucune inefficience significative (|ΔP| ≥ 5 pts et |Z| ≥ 1,5) pour l'instant."));
    z.leads.replaceChildren(...(m.leads.length ? m.leads.map((l) => h("div", { class: "orow" }, h("div", {}, h("b", {}, l.text), h("div", { class: "muted", style: "font-size:.76rem;margin-top:2px" }, l.sub)), h("span", { class: "mono" }, l.conf))) : [h("div", { class: "muted", style: "font-size:.8rem" }, "Aucun choc d'information asymétrique en ce moment.")]));
    // poids bayésiens
    z.weights.replaceChildren(m.weights.length ? h("div", {}, h("p", { class: "muted", style: "margin:0 0 8px;font-size:.8rem" }, `Régime ${m.bayesRegime || "—"} · multiplicateur appliqué au poids de vote (0,65× à 1,35×, Bêta(1,1) rétréci)`),
      h("div", { class: "feed" }, m.weights.map((w) => h("div", { class: "orow" }, h("span", {}, w.model, h("span", { class: "dim mono", style: "margin-left:8px;font-size:.72rem" }, `${w.n} trades · p ${w.p}`)), h("span", { class: "chip " + w.tone }, w.mult)))))
      : empty("Pas encore assez de trades fantômes pour pondérer les modèles par régime."));
    // Dionysos : horloge thermodynamique, Hurst, pièges, Saboteur
    const dz = m.dionysos;
    z.dThermo.replaceChildren(dz.thermo.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Actif", "Température", "T", "τ 24 h", "Hurst H", "Phase"].map((t, i) => h("th", { scope: "col", class: i ? "r" : "" }, t)))),
      h("tbody", {}, dz.thermo.map((x) => h("tr", {}, h("td", {}, h("b", {}, x.asset)), h("td", { class: "r" }, h("span", { class: "chip " + x.tempTone }, x.temp)), h("td", { class: "r mono" }, x.T), h("td", { class: "r mono" }, x.tau),
        h("td", { class: "r" }, x.hurstPct == null ? "—" : h("div", { class: "dio-h", title: "0 = anti-persistant · 0,5 = marche aléatoire · 1 = persistant" }, h("div", { class: "dio-h-mark", style: `left:${x.hurstPct}%` }), h("span", { class: "mono" }, x.hurst))),
        h("td", { class: "r" }, h("span", { class: "chip " + x.phaseTone }, x.phase))))))) : empty("Temps d'information pas encore calculé (premier cycle horaire après déploiement)."));
    z.dTraps.replaceChildren(dz.traps.length ? h("div", { class: "feed" }, dz.traps.map((t) => h("div", { class: "orow" }, h("div", {}, h("b", {}, t.coin), h("div", { class: "muted", style: "font-size:.76rem;margin-top:2px" }, `${t.label} · positionnement dominant : ${t.crowd}${t.phase ? " · " + t.phase : ""}${t.dynamic ? "" : " · lecture statique (historique d'OI en constitution)"}`)), h("span", { class: "chip " + t.tone }, t.score))))
      : empty("Aucun positionnement dominant identifiable pour l'instant."));
    const r = dz.redTeam;
    z.dRed.replaceChildren(h("div", { class: "kpis", style: "margin-bottom:10px" }, kpi("Ordres examinés", String(r.total)), kpi("Vetos", String(r.vetoes), null, r.vetoes ? "down" : ""), kpi("Tailles ÷ 2", String(r.halved), null, r.halved ? "warn" : "")),
      r.recent.length ? h("div", { class: "feed" }, r.recent.map((x) => h("div", { class: "orow" }, h("div", {}, h("b", { class: "mono", style: "font-size:.78rem" }, x.id.length > 46 ? x.id.slice(0, 45) + "…" : x.id), h("div", { class: "muted", style: "font-size:.76rem;margin-top:2px" }, `${x.hits}${x.at ? " · " + new Date(x.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}`)), h("span", { class: "chip " + x.tone }, x.verdict))))
        : h("div", { class: "muted", style: "font-size:.8rem" }, "Aucun ordre examiné pour l'instant. Chaque ouverture validée passe par cette revue."));
    // Orpheus
    const o = m.orpheus, small = (t) => h("div", { class: "muted", style: "font-size:.76rem;margin-top:2px" }, t);
    z.oBugs.replaceChildren(o.bugs.length ? h("div", { class: "feed" }, o.bugs.map((b) => h("div", { class: "orow" }, h("div", {}, h("b", {}, `${b.type} · ${b.asset}`), small(`surpayé : ${b.rich}`), small(`sous-payé : ${b.cheap}`), small(`couverture : ${b.trade} — coût ${b.cost} pour un gain d'au moins 1`)), h("span", { class: "chip warn" }, b.gap))))
      : empty("Aucune violation de monotonie ni de convexité : les carnets à seuil Polymarket sont cohérents entre eux."));
    z.oCrowd.replaceChildren(o.crowd.length ? h("div", { class: "feed" }, o.crowd.map((c) => h("div", { class: "orow" }, h("div", {}, h("b", {}, c.asset), small(`${c.posts} posts en 2 h · HHI ${c.hhi} la normale · LZW ${c.lzw} · ${c.top}`)), h("span", { class: "chip " + c.tone }, c.state))))
      : empty("Pas assez de posts X récents pour mesurer l'entropie lexicale."));
    z.oAcoustic.replaceChildren(o.acoustic.length ? h("div", { class: "feed" }, o.acoustic.map((a) => h("div", { class: "orow" }, h("div", {}, h("b", {}, a.coin), small(`pureté spatiale (20 niveaux) ${a.spatial} · temporelle ${a.temporal}${a.period ? ` · période ${a.period}` : ""}`)), h("span", { class: "chip " + (a.mechanical ? "warn" : "neutral") }, a.mechanical ? "Algorithmique" : "Non algorithmique"))))
      : empty("Aucun carnet analysé ce cycle (les carnets ne sont chargés que pour les candidats Hyperliquid)."));
    z.note.textContent = m.dropped ? `${m.dropped} écart${m.dropped > 1 ? "s" : ""} du dernier relevé écarté${m.dropped > 1 ? "s" : ""} : contrat mal interprété (sens de la barrière, échéance ou sous-jacent).` : "";
    z.stats.replaceChildren(...(m.stats ? [kpi("Marchés lus", String(m.stats.parsed ?? "—")), kpi("Valorisés", String(m.stats.priced ?? "—")), kpi("Écarts signalés", String(m.stats.signals ?? "—")), kpi("Lead-lag", String(m.stats.leadLag ?? "—"))] : []));
  }
  return {
    title: () => ["Valeur relative ", h("em", {}, "entre plateformes")],
    sub: "Comparaison entre Polymarket et Hyperliquid : le prix d'un contrat à seuil (« BTC dip to $55k… ») comparée à la probabilité qu'en donne le perp (volatilité réalisée, barrière log-normale), et le régime de marché lu par une PCA glissante.",
    init(box) {
      z.state = h("div", { style: "margin-bottom:10px" }); z.note = h("p", { class: "muted", style: "font-size:.8rem;margin:8px 0" }); z.regime = h("div", {}); z.table = h("div", {}); z.leads = h("div", { class: "feed" }); z.weights = h("div", {}); z.stats = h("div", { class: "kpis" });
      z.dThermo = h("div", {}); z.dTraps = h("div", {}); z.dRed = h("div", {}); z.oBugs = h("div", {}); z.oCrowd = h("div", {}); z.oAcoustic = h("div", {});
      box.append(z.state, z.stats, z.note, h("div", { class: "grid g2" },
        panel("Absorption systémique λ₁ / Σλ", { sub: "PCA glissante 168 h", noteText: "Part de la variance des rendements horaires (BTC, ETH, SOL, HYPE, XRP, NVDA, SOXL, Brent) expliquée par le premier facteur latent. Au-delà de 72 % : herding systémique. Les puces donnent la charge de chaque actif sur le facteur de rotation tech / crypto." }, z.regime),
        panel("Poids bayésiens des modèles", { sub: "par régime spectral" }, z.weights)),
        panel("Principaux écarts Polymarket ↔ Hyperliquid", { sub: "ΔP = P Polymarket − P Hyperliquid", noteText: "P Hyperliquid : mouvement brownien géométrique, σ réalisée multi-échelle (4 h et 24 h), dérive = −funding annualisé ; barrière (premier passage) pour « dip / reach », terminal pour « above / below ». Z = ΔP / incertitude (erreur sur σ, écart entre échelles, 2 pts de bruit de cote). Signal : LONG Oui si Polymarket sous-estime, LONG Non sinon ; jamais de SHORT sur Polymarket." }, z.table),
        panel("Lead-lag · chocs d'information asymétriques", { sub: "2 heures" }, z.leads),
        h("div", { class: "sechead", style: "margin-top:22px" }, h("h2", {}, "Régime d'information et contrôle des ordres"), h("p", {}, "Le temps du marché mesuré en information plutôt qu'en heures, la mémoire des prix (exposant de Hurst), la fragilité de la liquidité (modèle proie-prédateur) et une revue contradictoire de chaque ordre avant exécution.")),
        h("div", { class: "grid g2" },
          panel("Temps d'information et exposant de Hurst", { sub: "par actif", noteText: "Température = information produite sur 6 h / moyenne sur 168 h (surprise log₂(1 + z²) des rendements, de l'open interest et des cotes Polymarket liées). τ 24 h = heures d'information réellement écoulées pendant les 24 dernières heures. Hurst par analyse R/S corrigée (Anis-Lloyd-Peters) : < 0,42 cristallin (retour à la moyenne), 0,42 – 0,58 bruit, > 0,62 balistique (tendance auto-renforcée)." }, z.dThermo),
          panel("Fragilité de la liquidité", { sub: "trap_score", noteText: "Pression : open interest, funding agressif, notionnel liquidable proche. Liquidité : profondeur du carnet disponible pour déboucler les positions dominantes. +1 : piège à vendeurs (short squeeze), −1 : piège à acheteurs (cascade de longs). Au-delà de 0,6 en lecture dynamique, tout ordre dans le sens de ces positions est refusé." }, z.dTraps)),
        h("div", { class: "sechead", style: "margin-top:22px" }, h("h2", {}, "Carnet, discours et cohérence des prix"), h("p", {}, "Trois indicateurs exploratoires : analyse spectrale du carnet L2, concentration du discours sur X et cohérence des prix entre contrats à seuil Polymarket.")),
        panel("Incohérences de prix entre contrats Polymarket", { sub: "monotonie inter-strikes et inter-échéances", noteText: "Contraintes de cohérence pure : un « dip » vers un seuil plus bas ne peut pas être plus probable qu'un dip vers un seuil plus haut (même échéance) ; à seuil égal, une barrière plus lointaine ne peut pas être moins probable. Une violation permet une couverture qui coûte moins de 1 et paie au moins 1. Cotes affichées (moyennes), à vérifier sur le carnet." }, z.oBugs),
        h("div", { class: "grid g2" },
          panel("Concentration du discours (HHI / LZW)", { sub: "posts X, 2 h contre 24 h", noteText: "Indice de Herfindahl des mots et taux de compression LZW du discours récent, comparés à des tranches de 24 h de même taille. CROWD_HYPNOSIS : HHI au moins 2 × la normale et compressibilité en hausse d'au moins 15 % sur 20 posts ou plus. La revue contradictoire pénalise alors les trades qui suivent ce discours." }, z.oCrowd),
          panel("Analyse spectrale du carnet L2 (DFT)", { sub: "pureté spectrale", noteText: "Transformée de Fourier discrète (fenêtre de Hann) des tailles des 20 premiers niveaux du carnet et des variations horaires du déséquilibre bid / ask. Pureté = énergie du pic dominant / énergie totale ; au-delà de 3 × le niveau d'un bruit blanc (et de 35 %), l'exécution est jugée mécanique (TWAP, iceberg, échelle d'ordres régulière)." }, z.oAcoustic)),
        panel("Revue contradictoire · journal des refus", { sub: "6 contrôles déterministes", noteText: "Contrôles : entropique (marche aléatoire dans un marché froid), piège à liquidité, longshot / illiquidité Polymarket, retard d'information (range épuisé + funding saturé), corrélation fantôme (même facteur spectral déjà porté), concentration du discours. 2 failles ou plus sans contre-signal cross-venue : veto ; une faille critique : taille ÷ 2." }, z.dRed));
      render(); load(true).then(render);
    },
    update() { load(false).then(render); },
  };
})();
