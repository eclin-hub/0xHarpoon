"use strict";
/* Navigation commune à toutes les pages (terminal, laboratoire, registre, studio, prop firms, essais).
   Une seule liste, rangée par familles. Ordinateur : colonne latérale. Écran étroit : barre basse et menu.
   Toute page est à deux interactions au plus : famille puis page, ou menu puis page. */
const Shell = (() => {
  const APP = "index.html";
  // u : adresse relative au site ; « #… » désigne une vue du terminal. retired : gardée, mais hors du parcours principal.
  const FAMILIES = [
    { id: "cockpit", t: "Vue d'ensemble", short: "Accueil", k: "1", ic: "M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z", pages: [
      { u: "#cockpit", t: "Synthèse" }, { u: "#dirs", t: "Signaux par actif" }, { u: "#sent", t: "Positionnement" }] },
    { id: "agents", t: "Labo agents", short: "Agents", k: "2", ic: "M12 3v3M7 6h10a2 2 0 012 2v8a2 2 0 01-2 2H7a2 2 0 01-2-2V8a2 2 0 012-2zM9 11v2M15 11v2M9 21h6", pages: [
      { u: "agentic-trading.html", t: "Comparaison" }, { u: "agentic-trading.html#decisions", t: "Décisions" }, { u: "agentic-trading.html#sources", t: "Sources" }, { u: "agentic-trading.html#comparatif", t: "Influences et frais" }, { u: "agentic-essais.html", t: "Essais fictifs" }] },
    { id: "ligues", t: "Ligues", short: "Ligues", k: "3", ic: "M4 20V10M10 20V4M16 20v-7M21 20H3", pages: [
      { u: "#ligues", t: "Suivi des stratégies" }, { u: "#ligues-d3", t: "D3 · Sélection" }, { u: "#ligues-d2", t: "D2 · Simulation" }, { u: "#ligues-d1", t: "D1 · Labo synthétique" },
      { u: "#ligues-match", t: "Match 6 × 6", retired: true }, { u: "#zephyr", t: "Zéphyr, météo", retired: true }] },
    { id: "recherche", t: "Recherche", short: "Recherche", k: "4", ic: "M10.5 4a6.5 6.5 0 110 13 6.5 6.5 0 010-13zM15.5 15.5L21 21", pages: [
      { u: "#juge", t: "Validation statistique" }, { u: "ledger.html", t: "Registre des essais" }, { u: "#fonds", t: "Fonds Alpha" }, { u: "#shadowopt", t: "Sensibilité, Shadow-Opt" }, { u: "studio.html", t: "Studio" }, { u: "prop-lab.html", t: "Prop firms" },
      { u: "#vault", t: "Quant Vault" }, { u: "#chimera", t: "Écarts, Chimera" }, { u: "#labo", t: "Microstructure" }, { u: "#xalpha", t: "Veille, X Alpha" }] },
    { id: "macro", t: "Marchés", short: "Marchés", k: "5", ic: "M3 18h18M4 15l5-5 4 3 6-7M15 6h4v4", pages: [
      { u: "#xasset", t: "Prix et funding" }, { u: "#macro", t: "Liquidité et taux" }, { u: "#cal", t: "Calendrier" }, { u: "#globe", t: "Géopolitique" }] },
    { id: "baleines", t: "Flux", short: "Flux", k: "6", ic: "M3 12h4l3-8 4 16 3-8h4", pages: [
      { u: "#baleines", t: "Grands comptes" }, { u: "#flux", t: "Journal des flux" }, { u: "#hl", t: "Hyperliquid" }, { u: "#pm", t: "Polymarket" }] },
    { id: "portefeuille", t: "Portefeuille", short: "Portef.", k: "7", ic: "M4 7h16v13H4zM8 7V4h8v3M4 12h16M10 12v3h4v-3", pages: [
      { u: "#alloc", t: "Allocation D3" }, { u: "#manuel", t: "Mon portefeuille" }] },
  ];
  const DOCK = ["cockpit", "agents", "ligues", "macro"];
  const all = () => FAMILIES.flatMap((f) => f.pages.map((p) => ({ ...p, fam: f })));
  // page exacte, sinon même fichier (ancre inconnue), sinon rien
  const find = (u) => all().find((p) => p.u === u) || (u.startsWith("#") ? null : all().find((p) => p.u === u.split("#")[0])) || null;
  const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // chaque mot saisi doit se trouver dans la famille ou la page
  const search = (q) => { const W = plain(q).split(/\s+/).filter(Boolean); return all().filter((p) => { const s = plain(`${p.fam.t} ${p.t} ${p.u}`); return W.every((w) => s.includes(w)); }); };
  if (typeof document === "undefined") return { FAMILIES, DOCK, find, search };

  const NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, ...kids) {
    const svg = tag === "svg" || tag === "path" || tag === "circle", e = svg ? document.createElementNS(NS, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) k.startsWith("on") ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v === true ? "" : v);
    e.append(...kids.flat().filter((x) => x != null)); return e;
  }
  const icon = (d) => el("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", class: "ico" }, el("path", { d }));
  const mark = () => el("svg", { viewBox: "0 0 36 36", "aria-hidden": "true", class: "mark" }, el("path", { d:"M5 31 27 9M12 24l-5-1 6-6 7 0M19 17l-1-7 6-6 1 5 7-5-5 7 5 1-6 6-7-1", fill:"none", stroke:"currentColor", "stroke-width":2.2, "stroke-linecap":"square", "stroke-linejoin":"miter" }), el("path", {d:"M2 32h6M4 28v8",stroke:"currentColor","stroke-width":1}));
  let app = false, cur = null, dialog, opener;
  const href = (u) => (u.startsWith("#") && !app ? APP + u : u);
  const link = (p, extra) => el("a", { href: href(p.u), "data-u": p.u, class: p.retired ? "retired" : null, ...extra }, p.t, p.u === "#flux" ? el("span", { class: "nav-badge", "data-badge": "flux", hidden: true }) : null);

  function paint() {
    const p = cur && find(cur);
    for (const a of document.querySelectorAll("a[data-u]")) a.dataset.u === p?.u ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    for (const a of document.querySelectorAll("[data-fam]")) a.dataset.fam === p?.fam.id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
    for (const u of document.querySelectorAll("[data-pages]")) u.hidden = u.dataset.pages !== p?.fam.id;
  }
  function filter(q) {
    const ok = new Set(search(q).map((p) => p.u)); let n = 0;
    for (const s of dialog.querySelectorAll(".menu-fam")) { let k = 0; for (const a of s.querySelectorAll("a[data-u]")) { a.hidden = !ok.has(a.dataset.u); k += !a.hidden; } s.hidden = !k; n += k; }
    dialog.querySelector(".menu-none").hidden = n > 0;
  }
  function open(focusSearch) {
    if (dialog.open) return; opener = document.activeElement; const q = dialog.querySelector("input"); q.value = ""; filter("");
    dialog.showModal(); document.documentElement.classList.add("menu-open");
    if (focusSearch) q.focus(); else (dialog.querySelector("a[aria-current]") || dialog.querySelector("a[data-u]")).focus({ preventScroll: true });
    if (typeof Motion !== "undefined") Motion.sheet(dialog.firstElementChild);
  }
  function buildMenu() {
    const q = el("input", { type: "search", placeholder: "Aller à une page", "aria-label": "Filtrer les pages", autocomplete: "off", oninput: () => filter(q.value),
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); [...dialog.querySelectorAll("a[data-u]")].find((a) => !a.hidden)?.click(); } } });
    dialog = el("dialog", { id: "pageMenu", class: "menu", "aria-label": "Toutes les pages" }, el("div", { class: "menu-in" },
      el("div", { class: "menu-top" }, q, el("button", { type: "button", class: "menu-close", onclick: () => dialog.close() }, "Fermer")),
      el("div", { class: "menu-list" }, ...FAMILIES.map((f) => el("div", { class: "menu-fam" }, el("h2", {}, f.t), el("div", {}, ...f.pages.map((p) => link(p))))), el("p", { class: "menu-none", hidden: true }, "Aucune page ne correspond.")), el("p", { class: "menu-foot" }, el("a", { href: "vitrine.html" }, "Voir la présentation de 0xHarpoon"))));
    dialog.addEventListener("click", (e) => { if (e.target === dialog || e.target.closest("a")) dialog.close(); });
    dialog.addEventListener("close", () => { document.documentElement.classList.remove("menu-open"); if (opener?.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true }); });
    document.body.append(dialog);
  }
  function keys(e) {
    if (dialog.open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return open(true); }
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable || document.documentElement.classList.contains("vault-open")) return;
    const f = FAMILIES.find((x) => x.k === e.key); if (f) { e.preventDefault(); location.href = href(f.pages[0].u); }
  }
  // opts.app : page du terminal (ancres locales) ; opts.current : adresse de la page affichée ; opts.main : cible du lien d'évitement
  function mount(opts = {}) {
    app = !!opts.app;
    const paper = () => el("span", { class: "paper", title: "Argent fictif : aucun ordre réel n'est transmis" }, "PAPER");
    const fam = (f, name) => el("a", { href: href(f.pages[0].u), "data-fam": f.id, title: `Touche ${f.k}` }, icon(f.ic), el("span", {}, name));
    const side = el("div", { class: "side" }, el("a", { class: "logo", href: href("#cockpit") }, mark(), el("b", {}, el("span", { class:"word-hex" }, "0x"), "HARPOON")),
      el("div", { class:"nav-caption" }, "INSTRUMENT / RECHERCHE"), el("button", { type: "button", class: "side-find", onclick: () => open(true) }, el("span", {}, "Aller à…"), el("kbd", {}, "Ctrl K")),
      el("nav", { "aria-label": "Familles de pages" }, el("ul", {}, ...FAMILIES.map((f) => el("li", {}, fam(f, f.t), el("ul", { "data-pages": f.id, hidden: true }, ...f.pages.map((p) => el("li", {}, link(p)))))))),
      el("p", { class: "side-foot" }, paper(), " Capital fictif, aucun ordre réel. ", el("a", { href: "vitrine.html" }, "Présentation")));
    const rail = document.getElementById("rail");
    rail.className = "rail"; rail.replaceChildren(el("a", { class: "logo", href: href("#cockpit"), "aria-label": "0xHarpoon, accueil" }, mark(), el("b", {}, el("span", { class:"word-hex" }, "0x"), "HARPOON")), el("div", { class: "rail-mid" }), el("div", { class: "rail-end" }, paper()));
    const dock = el("nav", { class: "dock", "aria-label": "Navigation rapide" }, ...DOCK.map((id) => { const f = FAMILIES.find((x) => x.id === id); return fam(f, f.short); }),
      el("button", { type: "button", "aria-haspopup": "dialog", onclick: () => open(false) }, icon("M4 7h16M4 12h16M4 17h16"), el("span", {}, "Menu")));
    const skip = el("a", { class: "skip", href: "#", onclick: (e) => { e.preventDefault(); const m = document.querySelector(opts.main || "main"); m.tabIndex = -1; m.focus(); } }, "Aller au contenu");
    document.body.prepend(skip, side); document.body.append(dock); buildMenu(); document.addEventListener("keydown", keys);
    current(opts.current);
  }
  function current(u) { cur = u; paint(); }
  return { FAMILIES, DOCK, find, search, mount, current, open };
})();
globalThis.Shell = Shell;
// Pages autonomes : <header id="rail" data-shell="ledger.html"> suffit.
if (typeof document !== "undefined") { const r = document.querySelector("#rail[data-shell]"); if (r) { const u = () => r.dataset.shell + location.hash; Shell.mount({ current: u() }); window.addEventListener("hashchange", () => Shell.current(u())); } }
