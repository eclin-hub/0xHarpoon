"use strict";
/* Project Chimera · panneau « Chimera · Cross-Venue & Régime spectral ». Lecture seule de paper/cross_venue_signals.json
   (écrit à chaque cycle horaire par l'agent : scripts/paper.mjs). Modèle de présentation : ChimeraCore (chimera_core.js). */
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
    z.stats.replaceChildren(...(m.stats ? [kpi("Marchés lus", String(m.stats.parsed ?? "—")), kpi("Valorisés", String(m.stats.priced ?? "—")), kpi("Inefficiences", String(m.stats.signals ?? "—")), kpi("Lead-lag", String(m.stats.leadLag ?? "—"))] : []));
  }
  return {
    title: () => ["Chimera · ", h("em", {}, "Cross-Venue & Régime spectral")],
    sub: "Pont mathématique entre Polymarket et Hyperliquid : la cote d'un marché à seuil (« BTC dip to $55k… ») comparée à la probabilité qu'en donne le perp (volatilité réalisée, barrière log-normale), et le régime de marché lu par une PCA glissante.",
    init(box) {
      z.state = h("div", { style: "margin-bottom:10px" }); z.regime = h("div", {}); z.table = h("div", {}); z.leads = h("div", { class: "feed" }); z.weights = h("div", {}); z.stats = h("div", { class: "kpis" });
      box.append(z.state, z.stats, h("div", { class: "grid g2" },
        panel("Absorption systémique λ₁ / Σλ", { sub: "PCA glissante 168 h", noteText: "Part de la variance des rendements horaires (BTC, ETH, SOL, HYPE, XRP, NVDA, SOXL, Brent) expliquée par le premier facteur latent. Au-delà de 72 % : herding systémique. Les puces donnent la charge de chaque actif sur le facteur de rotation tech / crypto." }, z.regime),
        panel("Poids bayésiens des modèles", { sub: "par régime spectral" }, z.weights)),
        panel("Top inefficiences Polymarket ↔ Hyperliquid", { sub: "ΔP = P Polymarket − P Hyperliquid", noteText: "P Hyperliquid : mouvement brownien géométrique, σ réalisée multi-échelle (4 h et 24 h), dérive = −funding annualisé ; barrière (premier passage) pour « dip / reach », terminal pour « above / below ». Z = ΔP / incertitude (erreur sur σ, écart entre échelles, 2 pts de bruit de cote). Signal : LONG Oui si Polymarket sous-estime, LONG Non sinon ; jamais de SHORT sur Polymarket." }, z.table),
        panel("Lead-lag · chocs d'information asymétriques", { sub: "2 heures" }, z.leads));
      render(); load(true).then(render);
    },
    update() { load(false).then(render); },
  };
})();
