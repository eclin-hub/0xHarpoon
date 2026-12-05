"use strict";
/* Tiroirs grecs : Ω (indicateur : mécanisme, lecture chiffrée, piège), α (intention d'une stratégie : logique, quand elle gagne,
   faux signal), β (paramètres en langage courant).
   Un badge cliquable ouvre une bulle sous lui ; une seule bulle à la fois. Elle se referme au second clic sur le badge, au clic
   ailleurs, à Échap et à chaque changement d'onglet (route() appelle Greek.close()). Rien n'est mémorisé : toutes les bulles sont
   fermées à l'ouverture de la page. Textes Ω et α : greek_text.js (GreekText) ; β est construit par la vue à partir du Blueprint. */
const Greek = (() => {
  const SYM = { omega: "Ω", alpha: "α", beta: "β" }, KIND = { omega: "Indicateur", alpha: "Intention", beta: "Paramètres" };
  let pop = null, owner = null;
  function close() { if (!pop) return; pop.remove(); pop = null; if (owner) { owner.setAttribute("aria-expanded", "false"); owner.classList.remove("on"); } owner = null; }
  function place(btn) {
    const r = btn.getBoundingClientRect(), W = Math.min(420, document.documentElement.clientWidth - 16);
    pop.style.width = W + "px";
    const left = Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - W - 8));
    pop.style.left = left + "px"; pop.style.top = r.bottom + window.scrollY + 6 + "px";
  }
  // fiche en trois parties (mech / read / trap), précédée d'un chapeau (lead) et suivie d'une note (note) facultatifs
  const LBL = { omega: ["Mécanisme", "Lecture et seuils", "Piège classique"], alpha: ["Logique", "Quand elle gagne", "Faux signal"] };
  const sections = (kind, d) => [d.lead ? h("p", { class: "lead" }, d.lead) : null,
    ...["mech", "read", "trap"].map((k, i) => d[k] ? h("div", { class: "gsec " + k }, h("div", { class: "gl" }, (LBL[kind] || LBL.omega)[i]), h("p", {}, d[k])) : null),
    d.note ? h("p", { class: "gnote" }, d.note) : null].filter(Boolean);
  // body : liste de nœuds ou de chaînes (une chaîne = un paragraphe)
  function open(btn, kind, title, body) {
    close();
    const paras = (Array.isArray(body) ? body : [body]).filter(Boolean).map((p) => (typeof p === "string" ? h("p", {}, p) : p));
    pop = h("div", { class: "greek-pop " + kind, role: "dialog", "aria-label": `${KIND[kind]} : ${title}` },
      h("div", { class: "gh" }, h("span", { class: "gs" }, SYM[kind]), h("b", {}, title), h("span", { class: "gk" }, KIND[kind])), ...paras);
    document.body.append(pop); place(btn);
    owner = btn; btn.setAttribute("aria-expanded", "true"); btn.classList.add("on");
  }
  /* badge(kind, key | {title, body}) → bouton. key : clé de GreekText.omega / GreekText.alpha ; un objet donne le contenu
     directement (β, ou α d'une stratégie sans fiche dédiée). body peut être une fonction (calculée à l'ouverture). */
  function badge(kind, src, { label } = {}) {
    const get = () => (typeof src === "string" ? (typeof GreekText !== "undefined" ? GreekText[kind]?.[src] : null) : src);
    const d0 = get(); if (!d0) return null;
    const b = h("button", { type: "button", class: "greek " + kind, "aria-expanded": "false", "aria-haspopup": "dialog", title: `${KIND[kind]} : ${d0.title}` }, label ? [SYM[kind], " ", label] : SYM[kind]);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (owner === b) return close();
      const d = get(); open(b, kind, d.title, d.mech ? sections(kind, d) : typeof d.body === "function" ? d.body() : d.body);
    });
    return b;
  }
  document.addEventListener("click", (e) => { if (pop && !pop.contains(e.target)) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop) { const o = owner; close(); o?.focus(); } });
  window.addEventListener("resize", () => { if (pop && owner?.isConnected) place(owner); else close(); });
  // rangée « libellé Ω » : rappelle les fiches des colonnes ou des séries d'un panneau. pairs = [[libellé, clé Ω], …]
  const row = (...pairs) => h("span", { class: "greek-row" }, ...pairs.flatMap(([l, k]) => [h("span", { class: "muted" }, l), badge("omega", k)]));
  return { badge, close, row, omega: (k) => badge("omega", k), alpha: (k, o) => badge("alpha", k, o), beta: (d, o) => badge("beta", d, o) };
})();
