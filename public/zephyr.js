"use strict";
/* Project Zephyr · onglet « Zephyr · Arbitrage météo d'ensemble ». Lecture seule de paper/zephyr.json (écrit à chaque
   cycle horaire par l'agent : scripts/paper.mjs). Modèle de présentation : ZephyrCore (zephyr_core.js). */
App.views.zephyr = (() => {
  const z = {}, D = { data: null, at: 0, err: null }, ui = { scale: "real" };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  async function load(force) {
    if (!force && Date.now() - D.at < 60e3) return;
    D.at = Date.now();
    const b = base();
    if (!b) { D.err = "Version instantanée : le fichier de l'agent n'est pas disponible ici."; return; }
    try { const r = await fetch(b + "zephyr.json?t=" + Date.now(), { cache: "no-store" }); D.data = r.ok ? await r.json() : null; D.err = r.ok ? null : r.status === 404 ? null : "HTTP " + r.status; }
    catch (e) { D.data = null; D.err = String(e.message || e); }
  }
  const small = (t) => h("div", { class: "muted", style: "font-size:.76rem;margin-top:2px" }, t);
  // télémétrie D2 : refus d'entrée cumulés par motif (dernier cycle en infobulle) et barre d'échantillon vers 30 trades live
  function telem(t) {
    const bar = h("div", { style: "height:4px;border-radius:2px;background:var(--line, #26303d);margin:4px 0 2px;max-width:220px", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(t.progress.target), "aria-valuenow": String(t.progress.n), "aria-label": "Échantillon live" },
      h("div", { style: `height:100%;width:${(t.progress.pct * 100).toFixed(1)}%;border-radius:2px;background:${t.progress.done ? "var(--up, #3ecf8e)" : "var(--cyan, #4cc9f0)"}` }));
    return h("div", { style: "margin-top:6px" },
      small(`Filtres d'entrée D2 · ${t.total} refus sur ${t.cycles} cycle(s) depuis le ${t.since}`),
      h("div", { style: "display:flex;flex-wrap:wrap;gap:4px 10px;font-size:.74rem;margin-top:2px" }, ...t.rows.map((r) => h("span", { class: "mono", title: `dernier cycle : ${r.last}` }, h("span", { class: "muted" }, r.label + " "), r.n, h("span", { class: "muted" }, ` (${r.share})`)))),
      bar, small(`Échantillon : ${t.progress.label}${t.progress.done ? " · atteint" : ""}`));
  }
  function render() {
    const m = ZephyrCore.model(D.data, ui.scale);
    const when = m.at ? new Date(m.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
    seg(z.scale, [["real", "1 000 $ Réel"], ["paper", "10 000 $ Paper"]], ui.scale, (k) => { ui.scale = k; render(); });
    z.state.replaceChildren(m.empty ? empty(D.err ? `Données Zephyr indisponibles (${D.err}).` : "Pas encore de données Zephyr : elles apparaîtront après le prochain cycle horaire de l'agent.") : h("span", { class: "muted" }, when ? `Calculé le ${when}` : ""));
    z.stats.replaceChildren(kpi("Marchés météo détectés", String(m.stats.markets)), kpi("Lisibles maintenant", String(m.stats.tradable)), kpi("Tranches à ±12 pts", String(m.stats.hot)), kpi("Signaux", String(m.stats.signals)));
    // signaux avec la taille d'ordre à l'échelle choisie
    z.signals.replaceChildren(m.signals.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Pari", "Stratégie", "P météo", "Ask", "Edge", "Profondeur", `Ticket (${m.scaleLabel})`].map((t, i) => h("th", { scope: "col", class: i ? "r" : "" }, t)))),
      h("tbody", {}, m.signals.map((s) => h("tr", {}, h("td", {}, h("b", {}, s.where), h("span", { class: "sub2" }, h("span", { class: "chip " + s.tone }, s.bet))), h("td", { class: "r" }, s.strategy),
        h("td", { class: "r mono" }, s.p), h("td", { class: "r mono" }, s.ask), h("td", { class: "r mono" }, s.edge), h("td", { class: "r mono" }, s.depth), h("td", { class: "r mono", title: s.why }, s.ticket, s.why ? h("span", { class: "sub2" }, s.why) : null))))))
      : empty("Aucun signal pour l'instant : il faut un edge net d'au moins 12 points sur le meilleur ask (Zephyr-1) ou une anomalie sur-cotée qui se résorbe (Zephyr-2)."));
    // marchés détectés
    z.markets.replaceChildren(...(m.markets.length ? m.markets.map((g) => h("div", { class: "panel", style: "margin-bottom:12px" },
      h("div", { style: "display:flex;align-items:baseline;gap:10px;flex-wrap:wrap" }, h("b", {}, `${g.city} · ${g.date}`), h("span", { class: "muted", style: "font-size:.78rem" }, g.station),
        h("span", { class: "chip " + (g.tradable ? "up" : "neutral") }, g.tradable ? `échéance ${g.lead}` : "hors fenêtre"),
        h("span", { class: "chip neutral", title: g.models }, `Ensemble ${g.ensemble} ${g.sigma}`), h("span", { class: "chip neutral" }, `Consensus ECMWF + GFS ${g.consensus}`), h("span", { class: "chip neutral" }, `Normale ${g.normal}`),
        g.zMkt != null ? h("span", { class: "chip " + (Math.abs(g.zMkt) > 2.2 ? "warn" : "neutral"), title: "anomalie implicite des cotes / de l'ensemble, en écarts-types de la normale" }, `z cotes ${g.zMkt.toFixed(1).replace(".", ",")} · z ensemble ${g.zEns.toFixed(1).replace(".", ",")}`) : null),
      small(g.models ? `${g.members} membres · ${g.models}` : "pas d'ensemble"),
      h("div", { class: "scroll", style: "margin-top:8px" }, h("table", {}, h("thead", {}, h("tr", {}, ["Tranche", "Cote (ask)", "P météo", "Edge", "Profondeur"].map((t, i) => h("th", { scope: "col", class: i ? "r" : "" }, t)))),
        h("tbody", {}, g.bins.map((b) => h("tr", {}, h("td", {}, b.hot ? h("b", {}, b.label) : b.label), h("td", { class: "r mono" }, b.price), h("td", { class: "r mono" }, b.pMeteo),
          h("td", { class: "r" }, h("span", { class: "chip " + b.edgeTone }, b.edge)), h("td", { class: "r mono" }, b.depth)))))))) : [empty("Aucun marché « Highest temperature in … » actif détecté.")]));
    // ligue Zephyr
    z.league.replaceChildren(m.league.length ? h("div", { class: "feed" }, m.league.map((e) => h("div", { class: "orow", style: "align-items:flex-start" },
      h("div", {}, h("b", {}, e.name), small(`${m.scaleLabel} : équité ${e.equity} (${e.ret}) · ${e.trades} trades · PF ${e.pf} · DD max ${e.dd} · ${e.open} ouverte(s), exposition ${e.exposure}`), small(e.lab),
        e.outReason ? small(e.outReason) : null, ...e.positions.map((p) => small("• " + p)), e.telemetry ? telem(e.telemetry) : null), h("span", { class: "chip " + e.tone }, e.division)))) : empty("Ligue Zephyr pas encore évaluée."));
  }
  return {
    title: () => ["Zephyr · ", h("em", {}, "Arbitrage météo d'ensemble")],
    sub: "Marchés Polymarket « Highest temperature in … » : la probabilité de chaque tranche selon l'ensemble ECMWF / GFS / ICON (Open-Meteo, station de résolution) comparée au meilleur ask du carnet. Tailles en ¼ Kelly, jamais plus de 10 % du meilleur niveau du carnet.",
    init(box) {
      z.scale = h("div", { class: "seg" }); z.state = h("div", { style: "margin-bottom:10px" }); z.stats = h("div", { class: "kpis" }); z.signals = h("div", {}); z.markets = h("div", {}); z.league = h("div", {});
      box.append(z.state, z.stats,
        panel(["Signaux et tailles d'ordre", Greek.omega("zephyr")], { sub: "échelle de capital", tools: z.scale, noteText: "Zephyr-1 : edge net = P météo − meilleur ask − frais ≥ 12 points, cote dans [0,08 ; 0,88]. Zephyr-2 : cotes à plus de 2,2 écarts-types de la normale alors que l'ensemble y revient déjà, tranche centrale sous-cotée d'au moins 6 points. Ticket = ¼ Kelly, plafonné par 10 % du notionnel au meilleur prix (zéro impact), par ticket (4 % à 10 000 $, 1,5 % à 1 000 $), par l'exposition totale et par événement ; rodage de la calibration de chaque station (3 observations) ; disjoncteur de drawdown." }, z.signals),
        h("div", { class: "grid g2" },
          panel("Ligue Zephyr", { sub: "D1 labo Monte Carlo + protocole 35 · D2 carnets live", noteText: "Télémétrie D2 : chaque refus d'entrée est compté par motif (edge insuffisant, spread trop large, profondeur L2, hors univers ; autres : déjà joué, rodage, disjoncteur, plafonds) sur le carnet 10 000 $, une fois par tranche évaluée et par cycle ; la barre suit l'échantillon vers 30 trades live clos. Labo : erreurs de prévision ECMWF / GFS / ICON simulées (corrélées, sous-dispersées), foule trop sûre d'elle avec un biais de persistance, 5 scénarios de stress (biais chaud des modèles, sous-dispersion, foule efficiente, carnets minces). Verdict D1 officiel puis protocole 35 graines (PF hors Labo > 1,2, DD < 10 %, survie 100 %). En D2, promotion et relégation aux seuils officiels des ligues." }, z.league),
          panel("Marchés météo détectés", { sub: "tranches, probabilité d'ensemble, edge" }, z.markets)));
      render(); load(true).then(render);
    },
    update() { load(false).then(render); },
  };
})();
