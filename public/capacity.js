"use strict";
/* Encart compact « Frontière de capacité (hors top 5) », intégré à Ligues & Labo par main.js. Lecture seule de
   paper/capacity.json ; modèle : CapacityCore (capacity_core.js). Seuls les perps crypto éligibles hors top 5 sont listés,
   triés par ratio net ajusté des sauts. Aucun ordre, aucune persistance. */
App.views.capacity = (() => {
  const z = {}, D = { data: null, at: 0, err: null };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  async function load(force) {
    if (!force && Date.now() - D.at < 60e3) return;
    D.at = Date.now();
    const b = base();
    if (!b) { D.err = "Version instantanée : le fichier de l'agent n'est pas disponible ici."; return; }
    try { const r = await fetch(b + "capacity.json?t=" + Date.now(), { cache: "no-store" }); D.data = r.ok ? await r.json() : null; D.err = r.ok || r.status === 404 ? null : "HTTP " + r.status; }
    catch (e) { D.data = null; D.err = String(e.message || e); }
  }
  const HEAD = [["Actif", "rang au volume 24 h"], ["Volume 24 h", null], ["Participation", "ticket / volume journalier"], ["Coût A/R", "frais + 2 demi-spreads + 2 impacts"], ["dont impact", "c·σ·√(Q/V), une jambe"], ["Saut p99", "|rendement horaire| du centile 99, 7 jours"], ["Ratio net / saut", "edge net / saut p99"], ["Saut ex-ante", "part de saut (RV − BV) / RV sur les 48 rendements horaires passés ; > 35 % : régime de saut, entrée bloquée"], ["Asym. signée", "(RS+ − RS−) / RV sur 48 h : > +0,25, la variance vient des hausses (pression de squeeze pour un short)"], ["Funding", "z du funding ou signal en cours"]];
  function render() {
    if (!z.box) return;
    z.drawn = D.at;
    const m = CapacityCore.model(D.data);
    const when = m.at ? new Date(m.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
    if (m.empty) { z.box.replaceChildren(empty(D.err ? `Frontière de capacité indisponible (${D.err}).` : "La frontière se remplit au cycle horaire de l'agent.")); return; }
    const rows = m.rows.map((r) => h("tr", {},
      h("th", { scope: "row" }, h("b", {}, r.symbol), h("span", { class: "muted" }, ` #${r.rank}`)),
      h("td", { class: "num" }, r.vol), h("td", { class: "num cap-opt" }, r.participation), h("td", { class: "num" }, r.cost), h("td", { class: "num muted cap-opt" }, r.impact),
      h("td", { class: "num" }, r.tail), h("td", { class: "num " + r.tone }, r.ratio), h("td", { class: "num" + (r.jumpHigh ? " warn" : " muted") }, r.jump), h("td", { class: "num" + (r.sjrHigh ? " warn" : " muted") }, r.sjr), h("td", { class: "num" + (r.signalOn ? " warn" : " muted") }, r.signal)));
    z.box.replaceChildren(...[
      h("p", { class: "muted cap-meta" }, [m.ticket, when ? `relevé du ${when}` : null].filter(Boolean).join(" · ")),
      m.audit ? h("p", { class: "cap-meta" }, h("span", { class: "muted" }, "Audit CGM "), h("b", { class: m.audit.tone }, m.audit.verdict), h("span", { class: "muted" }, " · " + [m.audit.headline, m.audit.neff, m.audit.cells, m.audit.neutral].filter(Boolean).join(" · "))) : null,
      m.regime ? h("p", { class: "cap-meta" }, h("span", { class: "muted" }, "P(désendettement) "), h("b", { class: m.regime.tone }, `${m.regime.p} · ${m.regime.label}`), h("span", { class: "muted" }, " · " + m.regime.note)) : null,
      m.tape ? h("p", { class: "cap-meta" }, h("b", { class: m.tape.ready ? "up" : "warn" }, m.tape.label), h("span", { class: "muted" }, " · " + [m.tape.size, m.tape.note].filter(Boolean).join(" · "))) : null,
      m.rows.length ? h("div", { class: "scroll" }, h("table", { class: "cap-table" },
        h("thead", {}, h("tr", {}, HEAD.map(([t, ti], i) => h("th", { scope: "col", class: (i ? "num" : "") + (i === 2 || i === 4 ? " cap-opt" : "") || null, title: ti }, t)))), h("tbody", {}, rows)))
        : empty("Aucun perp hors top 5 n'est éligible pour ce ticket en ce moment."),
      h("p", { class: "muted cap-meta" }, [m.edgeNote, m.top5 ? `top 5 exclu : ${m.top5}` : null, m.rejected || null].filter(Boolean).join(" · "))].filter(Boolean));
  }
  return {
    init(box) { z.box = h("div", { class: "capacity", style: "display:flex;flex-direction:column;gap:8px" }); box.append(z.box); render(); load(true).then(render); },
    update() { load().then(() => { if (z.drawn !== D.at) render(); }); },
  };
})();
