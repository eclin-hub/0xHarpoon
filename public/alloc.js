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

  // Bloc compact : corrélation glissante des rendements journaliers entre poches D3, et part des coûts dans le PnL
  function riskCostPanel(P, Tgt) {
    const C = AllocCore.correlation(P), K = AllocCore.costs(P), usd = (x) => (Number.isFinite(x) ? (x < 0 ? "−" : "") + Math.abs(x).toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " $" : "—");
    const rho = (r) => (r == null ? "—" : (r < 0 ? "−" : "") + Math.abs(r).toFixed(2).replace(".", ","));
    const corr = P.length < 2 ? h("p", { class: "muted", style: "margin:0;font-size:.8rem" }, "Une seule poche D3 : pas de corrélation à mesurer.")
      : h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Paire de poches", "Jours communs", "Corrélation"].map((t, i) => h("th", { scope: "col", class: i ? "num" : null }, t)))),
        h("tbody", {}, C.pairs.map((p) => h("tr", {}, h("td", {}, h("b", {}, p.an), " × ", h("b", {}, p.bn), p.enough ? h("span", { class: "sub2" }, `${p.n} derniers jours communs, du ${p.from} au ${p.to}`) : null),
          h("td", { class: "num" }, String(p.common)),
          h("td", { class: "num" + (p.rho != null && p.rho > 0.6 ? " warn" : "") }, p.enough ? rho(p.rho) : h("span", { class: "muted", title: `il faut au moins ${C.min} jours communs` }, `échantillon insuffisant (${p.n} j < ${C.min})`)))))));
    const T = K.total;
    // identifiabilité de la part des coûts : IC de Fieller à 95 %, non borné tant que le brut moyen n'est pas significatif
    const FI = AllocCore.fieller(P), pc0 = (x) => (x * 100).toFixed(0).replace("-", "−");
    const fiCell = (i) => { const f = FI?.rows[i]?.fieller, rd = FI?.rows[i]?.reading, tt = f?.grossTStat != null && Number.isFinite(f.grossTStat) ? f.grossTStat.toFixed(2).replace(".", ",").replace("-", "−") : "—";
      if (!f) return h("td", { class: "num muted" }, "—");
      if (rd === "BORNE") return h("td", { class: "num", title: `${f.n} trades · t du brut ${tt}` }, `[${pc0(f.ciLow)} ; ${pc0(f.ciHigh)} %]`);
      if (rd === "BRUT_NEGATIF") return h("td", { class: "num warn", title: `${f.n} trades · t du brut ${tt} : le brut est significativement négatif, la part des coûts n'a pas de sens` }, "brut < 0");
      if (rd === "NON_BORNE") return h("td", { class: "num muted", title: `${f.n} trades · t du brut ${tt} < 1,96 : la part des coûts n'est pas identifiable` }, "IC non borné");
      return h("td", { class: "num muted", title: `${f.n} trade(s) couvert(s) : il en faut au moins 5` }, "—"); };
    // porte séquentielle à tout instant sur le net par trade (pb du capital du livre)
    const SQ = AllocCore.sequential(P), bp = (x) => (Number.isFinite(x) ? (x < 0 ? "−" : "+") + Math.abs(x).toFixed(1).replace(".", ",") : x > 0 ? "+∞" : "−∞");
    const sqCell = (i) => { const r = SQ?.rows[i], s = r?.seq, k = r?.proj;
      if (!s || s.status === "PARAMETRES_INVALIDES") return h("td", { class: "num muted" }, "—");
      const tip = `${s.n} trades couverts · net moyen ${s.meanNet == null ? "—" : bp(s.meanNet)} pb du capital par trade · IC à tout instant [${bp(s.csLow)} ; ${bp(s.csHigh)}] pb · e-valeur contre un net nul ${s.eValueZero.toFixed(2).replace(".", ",")} · a priori ${r.priorStd} pb`;
      if (s.status === "CERTIFIE_POSITIF") return h("td", { class: "num", title: tip }, "certifié > 0");
      if (s.status === "CERTIFIE_NEGATIF") return h("td", { class: "num warn", title: tip }, "certifié < 0");
      if (s.status === "ECHANTILLON_INSUFFISANT") return h("td", { class: "num muted", title: tip }, "n < 5");
      if (k?.reachable && k.nRemaining > 0) return h("td", { class: "num muted", title: `${tip} · environ ${k.nRemaining} trades de plus pour certifier un net ${k.direction === "POSITIF" ? "positif" : "négatif"}, si moyenne et dispersion se maintiennent` }, `+${k.nRemaining.toLocaleString("fr-FR")} tr.`);
      return h("td", { class: "num muted", title: k?.reason === "AU_DELA_DU_PLAFOND" ? `${tip} · plus de ${SQ.opt.maxTotalTrades.toLocaleString("fr-FR")} trades nécessaires au rythme actuel` : tip }, "en cours"); };
    // frais et exécution fusionnés en une colonne « Coûts », décomposition exacte au survol
    const costCell = (covered, fees, exec) => (covered ? h("td", { class: "num", title: `frais ${usd(fees)} + spread / glissement ${usd(exec)}` }, usd(fees + exec)) : h("td", { class: "num muted" }, "—"));
    const costRows = K.rows.map((r, i) => h("tr", {}, h("td", {}, h("b", {}, r.name), h("span", { class: "sub2" }, r.covered ? `${r.covered}/${r.trades} trades couverts${r.estimated ? ` · ${r.estimated} estimé(s)` : ""}` : `${r.trades} trades, coûts non journalisés avant le 11/12/2026`)),
      h("td", { class: "num" }, usd(r.net)), costCell(r.covered, r.fees, r.exec),
      h("td", { class: "num" + (r.ofGross != null && r.ofGross > 0.5 ? " warn" : "") }, pc(r.ofGross, 0)), fiCell(i), h("td", { class: "num" }, pc(r.ofNet, 0)), sqCell(i)));
    return panel("Corrélation et coûts des poches", { sub: `fenêtre glissante de ${C.window} jours communs · coûts couverts sur ${T.covered}/${T.trades} trades`,
      noteText: `Corrélation : rendements journaliers (jour UTC) du livre D2 de chaque champion, coefficient de Pearson sur les ${C.window} derniers jours que les deux livres ont en commun ; aucun chiffre en dessous de ${C.min} jours communs. Au-delà de 0,6, deux poches portent en grande partie le même risque. « Coûts » : frais de la plateforme plus coût d'exécution (détail au survol) (demi-spread payé sur Polymarket, glissement sur les perps), à l'entrée et à la sortie. Ils sont journalisés sur chaque trade depuis le 11/12/2026 ; avant, ceux des perps sont estimés avec les paramètres du simulateur et ceux de Polymarket, dont le spread n'était pas conservé, restent hors couverture. « Part du brut » : coûts / (PnL net + coûts) ; « IC 95 % » : intervalle de Fieller de cette part, « IC non borné » tant que le brut moyen par trade n'est pas significatif ; « rapport au net » : coûts / |PnL net|, sur les trades couverts. « Seq. net » : porte séquentielle sur le net par trade couvert, en pb du capital du livre, valide quel que soit le nombre de consultations ; « certifié > 0 » ou « < 0 » quand l'intervalle à tout instant exclut zéro, sinon le nombre approximatif de trades encore nécessaires si moyenne et dispersion se maintiennent.` },
      h("h3", { class: "muted", style: "margin:0 0 6px;font-size:.8rem;font-weight:600" }, "Corrélation des rendements journaliers"), corr,
      h("h3", { class: "muted", style: "margin:12px 0 6px;font-size:.8rem;font-weight:600" }, "Frais et spreads dans le PnL"),
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Poche", "PnL net", "Coûts", "Part du brut", ["IC 95 % ", Greek.omega("fieller_friction")], "Rapport au net", ["Seq. net ", Greek.omega("sequential_gate")]].map((t, i) => h("th", { scope: "col", class: i ? "num" : null }, t)))),
        h("tbody", {}, costRows, K.rows.length > 1 ? h("tr", { class: "muted" }, h("td", {}, h("b", {}, "Ensemble"), h("span", { class: "sub2" }, `trades couverts : net ${usd(T.cNet)}, brut ${usd(T.gross)}`)),
          h("td", { class: "num" }, usd(T.net)), costCell(true, T.fees, T.exec), h("td", { class: "num" }, pc(T.ofGross, 0)), h("td", {}), h("td", { class: "num" }, pc(T.ofNet, 0)), h("td", {})) : null))),
      kellyBlock(P, Tgt));
  }

  // Repère diagnostique : poids Kelly rétréci plafonné face aux poids actifs (jamais appliqués)
  function kellyBlock(P, Tgt) {
    const Kl = AllocCore.kelly(P); if (!Kl) return null;
    const o = Kl.opt, act = Object.fromEntries((Tgt?.rows || []).map((r) => [r.id, r.w]));
    const tt = (x) => (x == null ? "—" : (x < 0 ? "−" : "") + Math.abs(x).toFixed(2).replace(".", ","));
    const rows = Kl.rows.map((r) => h("tr", {}, h("td", {}, h("b", {}, r.name), h("span", { class: "sub2" }, r.eligible ? `${r.days} jours · μ ${spc(r.mu, 2)} / jour · t ${tt(r.t)}` : `${r.days} jours < ${o.minDays} : hors repère`)),
      h("td", { class: "num" }, pc(act[r.id])), h("td", { class: "num" + (r.capped ? " warn" : "") }, r.eligible ? pc(r.w) : "—")));
    rows.push(h("tr", { class: "muted" }, h("td", {}, h("b", {}, "Réserve cash")), h("td", { class: "num" }, pc(Tgt?.reserve)), h("td", { class: "num" }, pc(Kl.cash))));
    return h("div", { class: "kelly-ref" },
      h("h3", { class: "muted", style: "margin:12px 0 6px;font-size:.8rem;font-weight:600" }, "Repère diagnostique · Kelly rétréci plafonné ", Greek.omega("kelly_shrunk")),
      h("p", { class: "muted", style: "margin:0 0 6px;font-size:.76rem" }, `κ = ${String(o.kellyFraction).replace(".", ",")} · δ = ${String(o.shrinkage).replace(".", ",")} · réserve ≥ ${pc(o.reserve, 0)} · plafond ${pc(o.maxWeight, 0)} par poche · distinct des poids actifs, jamais appliqué${Kl.noisy ? " · |t| < 2 : rendements moyens encore indiscernables du bruit, les plafonds décident plus que l'estimation" : ""}`),
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Poche", "Poids actif", "Kelly rétréci"].map((t, i) => h("th", { scope: "col", class: i ? "num" : null }, t)))), h("tbody", {}, rows))));
  }

  // Sans champion D3 : une ligne par candidate D2, une seule question — gagne-t-elle après coûts, et quand le saura-t-on ?
  function verdictPanel(lg) {
    const C = (lg?.entries || []).filter((e) => e.division === "D2").map((e) => ({ id: e.id, name: e.name, entry: e }));
    const Q = C.length ? AllocCore.sequential(C) : null; if (!Q) return null;
    const bp = (x) => (x == null ? "—" : (x < 0 ? "−" : "+") + Math.abs(x).toFixed(1).replace(".", ",") + " pb");
    const say = (r) => { const s = r.seq, k = r.proj;
      if (s.status === "CERTIFIE_POSITIF") return ["gagne après coûts (prouvé)", "up"];
      if (s.status === "CERTIFIE_NEGATIF") return ["perd après coûts (prouvé)", "down"];
      if (s.status === "ECHANTILLON_INSUFFISANT") return [`trop tôt : ${s.n} trade(s) avec coûts`, "muted"];
      if (!k?.reachable) return ["indiscernable de zéro, même à 20 000 trades", "muted"];
      const d = r.perDay > 0 ? Math.ceil(k.nRemaining / r.perDay) : null, sens = k.direction === "POSITIF" ? "le gain" : "la perte";
      return [`pas encore prouvé : ~${k.nRemaining.toLocaleString("fr-FR")} trades${d != null ? ` (≈ ${d > 365 ? "plus d'un an" : d + " j"})` : ""} pour confirmer ${sens}`, "muted"]; };
    const rows = Q.rows.sort((a, b) => (b.seq.meanNet ?? -1e9) - (a.seq.meanNet ?? -1e9)).map((r) => { const [txt, tone] = say(r);
      return h("tr", {}, h("td", {}, h("b", {}, r.name)), h("td", { class: "num", title: `${r.seq.n} trades avec coûts · IC à tout instant [${bp(Number.isFinite(r.seq.csLow) ? r.seq.csLow : null)} ; ${bp(Number.isFinite(r.seq.csHigh) ? r.seq.csHigh : null)}]` }, bp(r.seq.meanNet)), h("td", { class: tone }, txt)); });
    return panel("Candidates D2 · gagnent-elles après coûts ?", { sub: "gain net moyen par trade (frais et glissement déduits, en pb du capital) et verdict valable à tout instant",
      noteText: "Verdict de la porte séquentielle : « prouvé » signifie qu'on se tromperait au plus 5 fois sur 100, même en regardant après chaque trade. Le délai suppose que la moyenne et la dispersion actuelles se maintiennent, au rythme de trades observé." },
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Candidate", "Net / trade", "Verdict"].map((t, i) => h("th", { scope: "col", class: i === 1 ? "num" : null }, t)))), h("tbody", {}, rows))));
  }

  function render() {
    if (!z.box) return;
    if (!base()) return z.box.replaceChildren(empty("Instantané : l'allocation lit les ligues publiées, visibles sur le site en ligne ou dans la version locale."));
    if (!D.lg) return z.box.replaceChildren(empty(D.err ? `leagues.json indisponible (${D.err}).` : "Chargement des champions D3…"));
    const P = AllocCore.pockets(D.lg);
    if (!P.length) return z.box.replaceChildren(empty("Aucun champion en D3 : rien à allouer pour l'instant, tout reste en réserve."), verdictPanel(D.lg));
    const T = AllocCore.target(P, { capital: st.capital, overrides: st.overrides });
    z.box.replaceChildren(targetPanel(T), driftPanel(T), riskCostPanel(P, T),
      h("p", { class: "disclaimer" }, "Outil d'aide au dimensionnement à partir de livres virtuels : ce n'est pas un conseil en investissement. Les performances passées des stratégies ne préjugent pas de leurs performances futures."));
  }
  return {
    title: () => ["Allocation ", h("em", {}, "D3")],
    sub: "Répartir un capital (5 000 € par défaut) entre les champions D3 pour que chacun pèse à peu près autant dans le risque, garder une réserve, et suivre quand rééquilibrer.",
    init(box) { z.box = h("div", { style: "display:flex;flex-direction:column;gap:var(--gap)" }); box.append(z.box); render(); load(); },
    update() { if (Date.now() - D.at > 5 * 60e3) load(); },
  };
})();
