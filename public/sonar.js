"use strict";
/* SONAR v2 · bloc compact « Audit d'échelles » (intégré à Ligues & Labo par main.js, sous la page des ligues). Lecture seule de
   paper/sonar.json ; modèle : SonarCore (sonar_core.js). Seules les familles multi-barrières actives (barreaux cotés avec un
   spread ≤ 0,04) sont listées : courbe H(x) = −ln q des barreaux face à l'enveloppe de Kou-Wang, paires dominées de niveau 1,
   lecture du barreau externe. Aucun ordre, aucune persistance. */
App.views.sonar = (() => {
  const z = {}, D = { data: null, at: 0, err: null };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  async function load(force) {
    if (!force && Date.now() - D.at < 60e3) return;
    D.at = Date.now();
    const b = base();
    if (!b) { D.err = "Version instantanée : le fichier de l'agent n'est pas disponible ici."; return; }
    try { const r = await fetch(b + "sonar.json?t=" + Date.now(), { cache: "no-store" }); D.data = r.ok ? await r.json() : null; D.err = r.ok || r.status === 404 ? null : "HTTP " + r.status; }
    catch (e) { D.data = null; D.err = String(e.message || e); }
  }
  const fr = (x, d = 3) => (x == null ? "—" : x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pc = (x, d = 1) => (x == null ? "—" : (x * 100).toLocaleString("fr-FR", { maximumFractionDigits: d }) + " %");

  // H(x) des barreaux (point au milieu, barre bid / ask) et enveloppe de Kou-Wang (bande min / max, trait au meilleur ajustement)
  function plot(L) {
    const el = Ch.el, W = 320, HH = 150, m = { l: 34, r: 8, t: 8, b: 26 }, { xMax, yMax } = L.plot;
    const X = (d) => m.l + (d / (xMax * 1.04)) * (W - m.l - m.r), Y = (v) => m.t + (1 - Math.min(v, yMax * 1.05) / (yMax * 1.05)) * (HH - m.t - m.b);
    const svg = el("svg", { class: "chart sonar-plot", viewBox: `0 0 ${W} ${HH}`, role: "img", "aria-label": `Potentiel H = −ln q de ${L.rungs.length} barreaux ${L.assetLabel} face à l'enveloppe de Kou-Wang` });
    const g = el("g", { class: "grid" });
    for (let i = 0; i <= 3; i++) { const v = (yMax * 1.05 * i) / 3; g.append(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), el("text", { x: m.l - 4, y: Y(v) + 3, "text-anchor": "end" }, fr(v, 1))); }
    for (let i = 0; i <= 3; i++) { const d = (xMax * i) / 3; g.append(el("text", { x: X(d), y: HH - 8, "text-anchor": i === 0 ? "start" : i === 3 ? "end" : "middle" }, (i === 0 ? "" : L.side === "upper" ? "+" : "−") + pc(d, 0))); }
    svg.append(g);
    if (L.env.length > 1) {
      const top = L.env.map((e, i) => (i ? "L" : "M") + X(e.dist).toFixed(1) + "," + Y(e.Hlo).toFixed(1)).join(" ");
      const bot = [...L.env].reverse().map((e) => "L" + X(e.dist).toFixed(1) + "," + Y(e.Hhi).toFixed(1)).join(" ");
      svg.append(el("path", { d: top + " " + bot + " Z", fill: Ch.C.violet, opacity: 0.16 }),
        el("path", { d: L.env.map((e, i) => (i ? "L" : "M") + X(e.dist).toFixed(1) + "," + Y(e.H).toFixed(1)).join(" "), fill: "none", stroke: Ch.C.violet, "stroke-width": 1.4, "stroke-dasharray": "4 3" }));
    }
    for (const r of L.rungs) {
      const x = X(r.dist), node = el("g", { class: "sonar-rung", tabindex: "0", role: "img", "aria-label": `Seuil ${r.label} : bid ${fr(r.bid)}, ask ${fr(r.ask)}` },
        el("line", { x1: x, x2: x, y1: Y(r.Hlo), y2: Y(r.Hhi), stroke: Ch.C.cyan, "stroke-width": 2, opacity: 0.7 }), el("circle", { cx: x, cy: Y(r.H), r: 3.4, fill: Ch.C.cyan, stroke: "var(--panel)" }));
      const rows = () => [el("b", {}, `Seuil ${r.label}`), el("div", {}, `bid ${fr(r.bid)} · ask ${fr(r.ask)} · spread ${fr(r.spr)}`), el("div", {}, `H = −ln q ${fr(r.H, 2)} · distance ${pc(r.dist)}`), r.title ? el("div", { class: "muted" }, r.title) : null];
      node.addEventListener("pointerenter", (ev) => Ch.showTip(ev, rows())); node.addEventListener("pointermove", (ev) => Ch.showTip(ev, rows())); node.addEventListener("pointerleave", Ch.hideTip);
      svg.append(node);
    }
    return svg;
  }
  function card(L) {
    return h("div", { class: "sonar-card" },
      h("div", { class: "sonar-head" }, h("b", {}, `${L.assetLabel} · ${L.sideLabel}`), h("span", { class: "muted mono" }, `échéance ${L.end} · ${L.days == null ? "—" : fr(L.days, 1)} j · σ ${pc(L.sigma, 0)}`)),
      plot(L),
      h("div", { class: "sonar-legend muted" }, h("span", {}, h("i", { class: "ck-sw", style: `background:${Ch.C.cyan}` }), "barreaux (bid / ask)"), h("span", {}, h("i", { class: "ck-sw", style: `background:${Ch.C.violet}` }), "enveloppe Kou-Wang"), L.kou ? h("span", {}, L.kou) : null),
      L.pairs.length ? h("div", { class: "feed" }, L.pairs.map((p) => h("div", { class: "orow" }, h("span", {}, p.text), h("span", { class: "chip cyan" }, "niveau 1")))) : null,
      L.audit ? h("p", { class: "sonar-audit " + L.audit.tone }, L.audit.text) : null);
  }
  function render() {
    if (!z.box) return;
    z.drawn = D.at;
    const m = SonarCore.model(D.data);
    const when = m.at ? new Date(m.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
    // replaceChildren insère null comme texte « null » : on filtre les blocs absents
    z.box.replaceChildren(...[
      m.empty ? empty(D.err ? `Données SONAR indisponibles (${D.err}).` : "Aucune famille multi-barrières active pour l'instant (barreaux cotés avec un spread ≤ 0,04) : la liste se remplit au cycle horaire de l'agent.")
        : h("div", { class: "kpis" }, kpi("Échelles actives", String(m.stats.ladders), when ? `relevé du ${when}` : null), kpi("Barreaux", String(m.stats.rungs)),
          kpi("Paires dominées", String(m.stats.pairs), "niveau 1, nettes de spread", m.stats.pairs ? "up" : ""), kpi("Barreaux externes surcotés", String(m.stats.outer), "au-delà de l'enveloppe Kou-Wang", m.stats.outer ? "warn" : "")),
      m.empty ? null : h("div", { class: "sonar-grid" }, m.ladders.slice(0, 8).map(card))].filter(Boolean));
  }
  return {
    init(box) { z.box = h("div", { class: "sonar", style: "display:flex;flex-direction:column;gap:var(--gap)" }); box.append(z.box); render(); load(true).then(render); },
    // le direct rafraîchit les vues toutes les quelques secondes : on ne redessine que si le fichier a été relu (au plus chaque minute)
    update() { load().then(() => { if (z.drawn !== D.at) render(); }); },
  };
})();
