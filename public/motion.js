"use strict";
/* Trois mouvements seulement, tous courts, et aucun si le système demande moins d'animations ou si GSAP manque.
   Le contenu est complet et lisible avant, pendant et après : rien n'attend une animation pour s'afficher. */
const Motion = (() => {
  const quiet = () => typeof gsap === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
  return {
    // menu : le panneau monte de quelques pixels
    sheet(el) { if (!quiet()) gsap.fromTo(el, { y: 14 }, { y: 0, duration: 0.18, ease: "power2.out", clearProps: "transform", overwrite: true }); },
    // changement de page : l'œil voit que le contenu a changé
    view(el) { if (!quiet()) gsap.fromTo(el, { opacity: 0.35 }, { opacity: 1, duration: 0.2, ease: "none", clearProps: "opacity", overwrite: true }); },
    // comparaison : chaque compte part du taux sans risque et va jusqu'à son résultat net ; la distance parcourue est l'écart
    fromCash(marks) { if (!quiet() && marks.length) gsap.fromTo(marks, { x: (_, e) => Number(e.dataset.from) }, { x: 0, duration: 0.5, ease: "power2.out", stagger: 0.03, clearProps: "transform", overwrite: true }); },
  };
})();
globalThis.Motion = Motion;
