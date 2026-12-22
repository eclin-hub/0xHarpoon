"use strict";
/* Shadow-Opt vs Classique (lecture seule). Modèle : ShadowCore (shadow_core.js). Fichier : paper/shadow_opt.json, écrit à
   chaque cycle horaire par scripts/paper.mjs. Une carte par paire : paramètres modifiés, jumeau vs challenger côte à côte,
   différentiel live depuis t₀ (Δ PF, Δ rendement, Δ drawdown max, trades, corrélation), courbes d'équité superposées. */
App.views.shadowopt = (() => {
  const z = {}, D = { data: null, at: 0, err: null };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  async function load(force) {
    if (!force && Date.now() - D.at < 60e3) return;
    D.at = Date.now();
    const b = base();
    if (!b) { D.err = "Version instantanée : les fichiers de l'agent ne sont pas disponibles ici."; return; }
    try { const r = await fetch(b + "shadow_opt.json?t=" + Date.now(), { cache: "no-store" }); D.data = r.ok ? await r.json() : null; D.err = r.ok ? null : `HTTP ${r.status}`; }
    catch (e) { D.err = String(e.message || e); }
  }
  const small = (t) => h("div", { class: "muted", style: "font-size:.74rem;margin-top:2px" }, t);
  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  function curves(c) {
    const w = 320, ht = 70, all = [...c.base, ...c.opt];
    if (all.length < 2) return h("div", { class: "muted", style: "font-size:.76rem;height:70px;display:flex;align-items:center" }, "Courbes d'équité : au moins deux heures de cycle.");
    const t0 = Math.min(...all.map((p) => p[0])), t1 = Math.max(...all.map((p) => p[0])), lo = Math.min(...all.map((p) => p[1])), hi = Math.max(...all.map((p) => p[1]));
    const X = (t) => 2 + ((t - t0) / (t1 - t0 || 1)) * (w - 4), Y = (v) => ht - 3 - ((v - lo) / (hi - lo || 1)) * (ht - 6);
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${ht}`, width: "100%", height: ht, role: "img", "aria-label": "Équité du jumeau (gris) et du challenger (cyan)", class: "chart" });
    if (lo < 10000 && hi > 10000) svg.append(svgEl("line", { x1: 0, x2: w, y1: Y(10000), y2: Y(10000), stroke: "color-mix(in srgb, var(--fg) 18%, transparent)", "stroke-dasharray": "3 4" }));
    for (const [pts, col] of [[c.base, "var(--muted)"], [c.opt, "var(--cyan)"]]) if (pts.length > 1)
      svg.append(svgEl("path", { d: pts.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" "), fill: "none", stroke: col, "stroke-width": 1.8, "stroke-linejoin": "round" }));
    return svg;
  }
  function card(r) {
    const row = (label, b, o, d, tone, title) => h("tr", {}, h("th", { scope: "row" }, label), h("td", { class: "r mono" }, b), h("td", { class: "r mono" }, o), h("td", { class: "r mono " + (tone || ""), title: title || "" }, d));
    return h("div", { class: "panel shadow-pair" + (r.live ? "" : " frozen") },
      h("div", { class: "shadow-head" }, h("div", {}, h("b", {}, r.parent), small(`${r.division} · t₀ ${r.t0}${r.hours != null ? ` · ${r.hours} h de live` : ""} · ${r.status}`)),
        h("div", { class: "chips" }, h("span", { class: "chip " + r.sourceTone }, r.source), h("span", { class: "chip " + r.verdict.tone }, r.verdict.text))),
      h("div", { class: "chips", style: "margin:8px 0" }, r.diff.length ? r.diff.map((d) => h("span", { class: "chip neutral mono", title: d.block ? `bloc ${d.block}` : "" }, d.text)) : h("span", { class: "muted", style: "font-size:.78rem" }, "Paramètres identiques au parent : témoin de l'écart dû au seul hasard d'exécution.")),
      h("div", { class: "grid g2", style: "align-items:start" },
        h("table", { class: "lab-qs shadow-tbl" }, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, ""), h("th", { scope: "col", class: "r" }, "Jumeau"), h("th", { scope: "col", class: "r" }, "Challenger"), h("th", { scope: "col", class: "r" }, "Δ"))),
          h("tbody", {},
            row("Profit factor", r.base.pf, r.opt.pf, r.delta.pf, r.delta.pfTone),
            row("Rendement", r.base.ret, r.opt.ret, r.delta.ret, r.delta.retTone),
            row("Drawdown max", r.base.dd, r.opt.dd, r.delta.dd, r.delta.ddTone, "négatif = drawdown plus faible côté challenger"),
            row("Trades", String(r.base.trades), String(r.opt.trades), "", ""),
            row("Réussite", r.base.win, r.opt.win, "", ""),
            row("Corrélation", "", "", r.delta.corr, "", r.delta.corrTitle))),
        h("div", {}, curves(r.curves), small("gris : jumeau (paramètres du parent) · cyan : challenger · pointillé : 10 000 $"), small(r.selection))));
  }
  function render() {
    const m = ShadowCore.pairsModel(D.data);
    const when = m.at ? new Date(m.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
    z.state.replaceChildren(D.err && !D.data ? empty(`shadow_opt.json indisponible (${D.err}) : la ligue démarre au prochain cycle horaire.`)
      : h("span", { class: "muted" }, `${when ? `Mis à jour le ${when} · ` : ""}${m.stats.pairs} paire(s) en cours · ${m.stats.challengers} challenger(s) · ${m.stats.ahead} devant · ${m.stats.behind} derrière${m.queue.length ? ` · ${m.queue.length} parent(s) en file (une grille par cycle)` : ""}`));
    if (typeof LeagueView !== "undefined") z.state.append(" ", LeagueView.omegas("shadow", "corr"));
    z.pairs.replaceChildren(...(m.rows.length ? m.rows.map(card) : [empty("Aucune paire pour l'instant.")]));
    z.log.replaceChildren(m.log.length ? h("div", { class: "feed" }, m.log.map((x) => h("div", { class: "orow" }, h("div", {}, h("b", {}, x.text), small(x.at))))) : empty("Journal vide."));
  }
  return {
    title: () => ["Shadow-Opt ", h("em", {}, "vs Classique")],
    sub: "Champion vs Challenger : chaque stratégie D2 / D3 et son clone optimisé, deux carnets neufs de 10 000 $ au même t₀, mêmes marchés, mêmes garde-fous. Rien ici ne touche aux classements ni aux promotions.",
    init(box) {
      z.state = h("div", { style: "margin-bottom:10px" }); z.pairs = h("div", { class: "shadow-list" }); z.log = h("div", {});
      box.append(z.state, z.pairs, panel("Méthode et journal", { sub: "plateau robuste, jamais un pic isolé", noteText: "Grille autour des paramètres du parent (criblage un à un à ±40 % sur le Labo, puis 5 niveaux × 3 axes les plus sensibles au protocole 35 graines). Cellule valide : protocole réussi, ≥ 30 trades hors Labo, PF hors Labo ≥ 1,10 × base. Challenger = centroïde du plus grand plateau d'au moins 4 cellules voisines ; sinon clone témoin aux paramètres du parent. Une seule grille par cycle horaire. Jumeau et challenger démarrent à 10 000 $ au même t₀, sans historique rétroactif." }, z.log));
      render(); load(true).then(render);
    },
    update() { load(false).then(render); },
  };
})();
