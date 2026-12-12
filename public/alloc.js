"use strict";
/* Portefeuille & Allocation · Allocation D3. Lecture seule de paper/leagues.json (poches = champions D3) ; modèle : AllocCore.
   Le capital, les poids saisis à la main et les montants détenus sont gardés dans ce navigateur (localStorage « 0xh.alloc.v1 ») :
   rien n'est envoyé nulle part. Les bulles Ω / α / β, elles, ne sont jamais mémorisées. */
App.views.alloc = (() => {
  const z = {}, D = { lg: null, at: 0, err: null }, KEY = "0xh.alloc.v1";
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  let st = { capital: AllocCore.DEF.capital, overrides: null, held: {}, edit: false };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY) || "{}"), edit: false }; } catch {}
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ capital: st.capital, overrides: st.overrides, held: st.held })); } catch {} };
  const eur = (x) => (x == null || !Number.isFinite(x) ? "—" : Math.round(x).toLocaleString("fr-FR") + " €");
  const pc = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : (x * 100).toFixed(d).replace(".", ",") + " %");
  const spc = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d).replace(".", ",") + " %");

  async function load() {
    const b = base(); if (!b) return render();
    try { const r = await fetch(b + "leagues.json" + (App.PAGES ? "?t=" + Date.now() : ""), { cache: "no-store" }); D.lg = r.ok ? await r.json() : null; D.err = r.ok ? null : "HTTP " + r.status; }
    catch (e) { D.err = e.message; }
    D.at = Date.now(); render();
  }
  const num = (v) => { const x = Number(String(v).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(x) ? x : null; };
  const input = (val, on, { w = 96, step = 1, label } = {}) => h("input", { type: "number", class: "search", inputmode: "decimal", step, value: val ?? "", "aria-label": label || null, style: `width:${w}px;text-align:right`,
    onchange: (e) => { on(num(e.target.value)); persist(); render(); } });

  function targetPanel(T) {
    const o = T.opt;
    const tools = h("div", { class: "toolbar" }, h("label", { class: "muted", style: "font-size:.78rem" }, "Capital "), input(st.capital, (v) => { if (v > 0) st.capital = v; }, { w: 100, step: 100, label: "Capital en euros" }),
      h("button", { type: "button", class: "btn" + (st.edit ? " on" : ""), onclick: () => { st.edit = !st.edit; if (st.edit && !st.overrides) st.overrides = Object.fromEntries(T.rows.map((r) => [r.id, +r.w.toFixed(4)])); render(); } }, st.edit ? "Terminer" : "Modifier à la main"),
      st.overrides ? h("button", { type: "button", class: "btn", onclick: () => { st.overrides = null; st.edit = false; persist(); render(); } }, "Revenir au calcul") : null);
    const head = ["Poche D3", "Volatilité / cycle", "Drawdown max", "Score 1/σ", "Score 1/DD", "Poids cible", "Montant"];
    const rows = T.rows.map((r) => h("tr", {},
      h("td", {}, h("b", {}, r.name), ...(typeof LeagueView !== "undefined" ? LeagueView.badges(r.entry) : []), h("span", { class: "sub2" }, `${r.n} rendements · PF ${r.pf != null ? r.pf.toFixed(2) : "—"} · rendement ${spc(r.ret)}`)),
      h("td", { class: "num" }, pc(r.sigma, 2)), h("td", { class: "num" }, pc(r.maxDD)), h("td", { class: "num" }, pc(r.a, 0)), h("td", { class: "num" }, pc(r.b, 0)),
      h("td", { class: "num" }, st.edit ? input(+(r.w * 100).toFixed(1), (v) => { if (v != null && v >= 0) st.overrides = { ...(st.overrides || {}), [r.id]: v / 100 }; }, { w: 76, step: 0.5, label: "Poids de " + r.name + " en %" })
        : h("span", {}, pc(r.w), r.capped ? h("span", { class: "chip warn", style: "margin-left:6px", title: `plafond de ${pc(o.cap, 0)} du capital atteint : l'excédent est redistribué` }, "plafond") : null)),
      h("td", { class: "num" }, eur(r.eur))));
    rows.push(h("tr", { class: "muted" }, h("td", {}, h("b", {}, "Réserve"), Greek.omega("reserve"), h("span", { class: "sub2" }, `${pc(o.reserve, 0)} par défaut${T.reserve > o.reserve + 1e-6 ? " + surplus non placé" : ""}`)),
      h("td", {}), h("td", {}), h("td", {}), h("td", {}), h("td", { class: "num" }, pc(T.reserve)), h("td", { class: "num" }, eur(T.reserveEur))));
    return panel(["Allocation cible", Greek.omega("allocinv")], { sub: T.manual ? "poids saisis à la main" : `inverse-volatilité / inverse-drawdown · réserve ${pc(o.reserve, 0)} · plafond ${pc(o.cap, 0)} par poche`, tools,
      noteText: "Volatilité : écart-type des rendements par cycle du livre D2 de la stratégie (environ un cycle par heure). Drawdown : plus forte baisse de ce livre depuis un sommet. Planchers de 0,1 % et 1 % pour qu'un historique sans perte n'absorbe pas tout le capital. Les poches changent quand la composition de la D3 change : une stratégie reléguée sort de la cible." },
      T.over ? h("p", { class: "warn", style: "margin:0 0 8px;font-size:.8rem" }, "Les poids saisis dépassent 100 % du capital : réduisez-les.") : null,
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, head.map((t, i) => h("th", { scope: "col", class: i ? "num" : null }, t)))), h("tbody", {}, rows))));
  }

  function driftPanel(T) {
    const Dr = AllocCore.drift(T, st.held);
    const byId = Object.fromEntries(Dr.rows.map((r) => [r.id, r]));
    const setHeld = (id) => (v) => { st.held = { ...st.held }; if (v == null) delete st.held[id]; else st.held[id] = v; };
    const rows = T.rows.map((r) => { const d = byId[r.id];
      return h("tr", {}, h("td", {}, h("b", {}, r.name)), h("td", { class: "num" }, input(st.held[r.id], setHeld(r.id), { w: 100, step: 10, label: "Montant détenu sur " + r.name })),
        h("td", { class: "num" }, eur(d.tgtEur ?? r.eur)), h("td", { class: "num " + (d.out ? "warn" : "") }, spc(d.d)),
        h("td", {}, d.held == null ? h("span", { class: "muted" }, "à saisir") : d.out ? h("span", { class: "chip warn" }, d.action > 0 ? `renforcer de ${eur(d.action)}` : `alléger de ${eur(-d.action)}`) : h("span", { class: "chip up" }, "dans la bande"))); });
    rows.push(h("tr", { class: "muted" }, h("td", {}, h("b", {}, "Réserve")), h("td", { class: "num" }, input(st.held.reserve, setHeld("reserve"), { w: 100, step: 10, label: "Réserve détenue" })),
      h("td", { class: "num" }, eur(Dr.total > 0 ? T.reserve * Dr.total : T.reserveEur)), h("td", {}), h("td", {})));
    for (const o of Dr.orphans) rows.push(h("tr", {}, h("td", {}, h("b", {}, o.id), h("span", { class: "sub2" }, "n'est plus en D3")), h("td", { class: "num" }, eur(o.held)), h("td", { class: "num" }, "0 €"), h("td", {}),
      h("td", {}, h("span", { class: "chip warn" }, "à solder vers la réserve"), " ", h("button", { type: "button", class: "btn", onclick: () => { st.held = { ...st.held }; delete st.held[o.id]; persist(); render(); } }, "Retirer"))));
    const msg = Dr.total > 0 ? (Dr.nOut ? `${Dr.nOut} poche(s) hors de la bande de ±${pc(Dr.band, 0)} : rééquilibrage conseillé.` : `Toutes les poches saisies sont dans la bande de ±${pc(Dr.band, 0)}.`) : "Saisissez ce que vous détenez réellement sur chaque poche pour suivre la dérive.";
    return panel(["Suivi et rééquilibrage", Greek.omega("drift")], { sub: Dr.total > 0 ? `valeur totale saisie ${eur(Dr.total)} · cibles recalculées sur ce total` : "montants gardés dans ce navigateur uniquement" },
      h("p", { class: Dr.nOut ? "warn" : "muted", style: "margin:0 0 10px;font-size:.82rem" }, msg),
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Poche", "Détenu", "Cible", "Dérive", "Action"].map((t, i) => h("th", { scope: "col", class: i && i < 4 ? "num" : null }, t)))), h("tbody", {}, rows))));
  }

  // Corrélation glissante des rendements journaliers entre poches D3 (au moins deux poches)
  function corrPanel(P) {
    if (P.length < 2) return null;
    const C = AllocCore.correlation(P), rho = (r) => (r == null ? "—" : (r < 0 ? "−" : "") + Math.abs(r).toFixed(2).replace(".", ","));
    return panel("Corrélation des poches", { sub: `fenêtre glissante de ${C.window} jours communs`,
      noteText: `Rendements journaliers (jour UTC) du livre de chaque champion, coefficient de Pearson sur les ${C.window} derniers jours que les deux livres ont en commun ; aucun chiffre en dessous de ${C.min} jours communs. Au-delà de 0,6, deux poches portent en grande partie le même risque.` },
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Paire de poches", "Jours communs", "Corrélation"].map((t, i) => h("th", { scope: "col", class: i ? "num" : null }, t)))),
        h("tbody", {}, C.pairs.map((p) => h("tr", {}, h("td", {}, h("b", {}, p.an), " × ", h("b", {}, p.bn), p.enough ? h("span", { class: "sub2" }, `${p.n} derniers jours communs, du ${p.from} au ${p.to}`) : null),
          h("td", { class: "num" }, String(p.common)),
          h("td", { class: "num" + (p.rho != null && p.rho > 0.6 ? " warn" : "") }, p.enough ? rho(p.rho) : h("span", { class: "muted", title: `il faut au moins ${C.min} jours communs` }, `échantillon insuffisant (${p.n} j < ${C.min})`))))))));
  }

  // Une ligne par poche, une question : gagne-t-elle après coûts ? Tout vient de entry.verdict, calculé côté serveur à
  // chaque cycle des ligues (lib/paper/verdict.mjs) ; la page n'effectue aucun calcul statistique.
  function verdictPanel(entries, title) {
    const usd = (x) => (Number.isFinite(x) ? (x < 0 ? "−" : "") + Math.abs(x).toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " $" : "—");
    const bp = (x) => (Number.isFinite(x) ? (x < 0 ? "−" : "+") + Math.abs(x).toFixed(1).replace(".", ",") + " pb" : "—");
    const rows = entries.sort((a, b) => (b.verdict?.meanNetBp ?? -1e9) - (a.verdict?.meanNetBp ?? -1e9)).map((e) => { const v = e.verdict;
      if (!v) return h("tr", {}, h("td", {}, h("b", {}, e.name)), h("td", { class: "num muted" }, "—"), h("td", { class: "num muted" }, "—"), h("td", { class: "muted", style: "white-space:normal" }, "verdict au prochain cycle des ligues"));
      const costs = Number.isFinite(v.feesUsd) && Number.isFinite(v.execUsd) ? h("td", { class: "num", title: `frais ${usd(v.feesUsd)} + spread / glissement ${usd(v.execUsd)}` }, usd(v.feesUsd + v.execUsd)) : h("td", { class: "num muted", title: "coût déjà compris dans le prix payé" }, "—");
      return h("tr", {}, h("td", {}, h("b", {}, e.name), h("span", { class: "sub2" }, `${v.n} / ${v.trades} trades avec coûts`)),
        h("td", { class: "num", title: `net total ${usd(v.netUsd)} · IC à tout instant [${bp(v.csLowBp)} ; ${bp(v.csHighBp)}] par trade` }, bp(v.meanNetBp)), costs,
        h("td", { class: v.tone, style: "white-space:normal" }, v.text)); });
    if (!rows.length) return null;
    return panel([title, " ", Greek.omega("sequential_gate")], { sub: "gain net moyen par trade (frais et glissement déduits, en pb du capital) et verdict valable à tout instant",
      noteText: "« Prouvé » : on se tromperait au plus 5 fois sur 100, même en regardant après chaque trade. La montée en D3 exige un gain prouvé sur au moins 30 trades avec coûts ; une perte prouvée renvoie en D2. Le délai suppose que la moyenne et la dispersion actuelles se maintiennent, au rythme de trades observé." },
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Poche", "Gain net", "Coûts", "Verdict"].map((t, i) => h("th", { scope: "col", class: i === 1 || i === 2 ? "num" : null }, t)))), h("tbody", {}, rows))));
  }

  function render() {
    if (!z.box) return;
    if (!base()) return z.box.replaceChildren(empty("Instantané : l'allocation lit les ligues publiées, visibles sur le site en ligne ou dans la version locale."));
    if (!D.lg) return z.box.replaceChildren(empty(D.err ? `leagues.json indisponible (${D.err}).` : "Chargement des champions D3…"));
    const P = AllocCore.pockets(D.lg);
    if (!P.length) return z.box.replaceChildren(empty("Aucun champion en D3 : rien à allouer pour l'instant, tout reste en réserve."),
      verdictPanel((D.lg.entries || []).filter((e) => e.division === "D2"), "Candidates D2 · gagnent-elles après coûts ?"));
    const T = AllocCore.target(P, { capital: st.capital, overrides: st.overrides });
    z.box.replaceChildren(targetPanel(T), driftPanel(T), verdictPanel(P.map((p) => p.entry), "Champions D3 · gagnent-ils après coûts ?"), corrPanel(P),
      h("p", { class: "disclaimer" }, "Outil d'aide au dimensionnement à partir de livres virtuels : ce n'est pas un conseil en investissement. Les performances passées des stratégies ne préjugent pas de leurs performances futures."));
  }
  return {
    title: () => ["Allocation ", h("em", {}, "D3")],
    sub: "Répartir un capital (5 000 € par défaut) entre les champions D3 pour que chacun pèse à peu près autant dans le risque, garder une réserve, et suivre quand rééquilibrer.",
    init(box) { z.box = h("div", { style: "display:flex;flex-direction:column;gap:var(--gap)" }); box.append(z.box); render(); load(); },
    update() { if (Date.now() - D.at > 5 * 60e3) load(); },
  };
})();
