"use strict";
/* Labo & Infra Alpha · terminal quant haute densité (lecture seule). Modèle : LaboCore (labo_core.js).
   Quatre blocs, raccourcis clavier 1 / 2 / 3 / 4 : matrice lead-lag (aire de Lévy), métriques QuantStats D2 / D3 et progression
   vers D3, expériences et pipeline de recherche (local → D1Q → D2 → D3), microstructure L2 (depth map temps × actif et
   micro-prix, d'après lse-terminal) ; touche D : profondeur ↔ déséquilibre. Fichiers : cross_venue_signals.json, leagues.json,
   x_alpha.json (écrits à chaque cycle horaire par scripts/paper.mjs). */
App.views.labo = (() => {
  const z = {}, D = { cv: null, lg: null, x: null, at: 0, err: null, mode: "depth" };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  async function load(force) {
    if (!force && Date.now() - D.at < 60e3) return;
    D.at = Date.now();
    const b = base();
    if (!b) { D.err = "Version instantanée : les fichiers de l'agent ne sont pas disponibles ici."; return; }
    const get = async (f) => { try { const r = await fetch(b + f + "?t=" + Date.now(), { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
    [D.cv, D.lg, D.x] = await Promise.all([get("cross_venue_signals.json"), get("leagues.json"), get("x_alpha.json")]);
    D.err = D.cv || D.lg ? null : "aucun fichier de l'agent lisible pour l'instant";
  }
  const small = (t) => h("div", { class: "muted", style: "font-size:.74rem;margin-top:2px" }, t);
  const meter = (x, label, tone) => h("div", { class: "lab-meter", title: label, role: "img", "aria-label": label },
    h("div", { class: "lab-meter-fill " + (x >= 1 ? "ok" : tone || ""), style: `width:${Math.round(Math.max(0, Math.min(1, x)) * 100)}%` }), h("span", { class: "mono" }, label));

  function heatmap(m) {
    if (!m.keys.length) return empty("Matrice pas encore calculée : il faut au moins 16 barres horaires communes aux majeurs.");
    return h("div", { class: "scroll" }, h("table", { class: "lab-heat" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col", title: "ligne = meneur potentiel, colonne = suiveur" }, "mène ↓ / suit →"), m.keys.map((k) => h("th", { scope: "col", class: "r" }, k)))),
      h("tbody", {}, m.keys.map((k, i) => h("tr", {}, h("th", { scope: "row" }, k), m.cells[i].map((c) => h("td", { class: "r mono lab-cell " + c.tone, title: c.title,
        style: c.tone === "up" || c.tone === "down" ? `--a:${(0.12 + 0.6 * c.alpha).toFixed(2)}` : "" }, c.txt)))))));
  }

  function depthMap(m) {
    if (!m.rows.length) return empty("Depth map en constitution : un relevé L2 par heure et par actif (ecology_state.json).");
    const head = h("div", { class: "lab-depth-row lab-depth-axis" }, h("span", { class: "lab-depth-coin" }, ""), h("span", { class: "muted mono" }, m.from), h("span", { class: "muted mono", style: "margin-left:auto" }, m.to), h("span", { class: "lab-depth-last" }, ""));
    return h("div", { class: "lab-depth", role: "img", "aria-label": `Depth map : ${m.rows.length} carnets sur ${m.hours} heures` }, head,
      m.rows.map((r) => h("div", { class: "lab-depth-row" }, h("span", { class: "lab-depth-coin mono" }, r.coin),
        h("div", { class: "lab-depth-cells", style: `grid-template-columns:repeat(${r.cells.length},1fr)` }, r.cells.map((c) => h("i", { class: c.unknown ? "unk" : "", style: c.bg ? `background:${c.bg}` : "", title: c.title }))),
        h("span", { class: "lab-depth-last mono" }, r.lastTxt))));
  }

  function render() {
    const lv = LaboCore.levyModel(D.cv?.levy), rows = LaboCore.quantRows(D.lg), lab = LaboCore.labModel({ leagues: D.lg, xAlpha: D.x, crossVenue: D.cv });
    const when = lab.at ? new Date(lab.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
    z.state.replaceChildren(D.err && !D.cv && !D.lg ? empty(`Données du labo indisponibles (${D.err}).`) : h("span", { class: "muted" }, `${when ? `Mis à jour le ${when} · ` : ""}raccourcis : 1 lead-lag · 2 QuantStats · 3 labo · 4 carnet L2 · D profondeur / déséquilibre`));
    // 1. lead-lag
    z.heat.replaceChildren(heatmap(lv));
    z.pairs.replaceChildren(lv.pairs.length ? h("div", { class: "feed" }, lv.pairs.map((p) => h("div", { class: "orow" }, h("b", {}, p.text), h("span", { class: "chip " + (p.strong ? "up" : "neutral") }, p.score))))
      : empty("Aucun couple meneur / suiveur net pour l'instant."),
      lv.leaders.length ? h("div", { class: "chips", style: "margin-top:10px" }, lv.leaders.map((l) => h("span", { class: "chip " + l.tone, title: "moyenne de la ligne : > 0 = meneur net du panier" }, `${l.asset} ${l.score}`))) : null);
    z.cross.replaceChildren(
      lv.books.length ? h("div", { class: "feed" }, lv.books.map((b) => h("div", { class: "orow" }, h("div", {}, h("b", {}, b.text), small(`${b.n} heures de carnet`)), h("span", { class: "chip " + b.tone }, b.score))))
        : empty("Flux L2 → prix : historique du carnet en constitution (12 heures au moins par actif)."),
      lv.pmHl.length ? h("div", { class: "feed", style: "margin-top:10px" }, lv.pmHl.map((x) => h("div", { class: "orow" }, h("div", {}, h("b", {}, x.text), small(x.q)), h("span", { class: "chip " + x.tone }, x.score))))
        : h("div", { class: "muted", style: "font-size:.8rem;margin-top:10px" }, "Polymarket ↔ perp : aucun marché à seuil avec 16 heures de cotes communes."));
    // 2. QuantStats
    z.quant.replaceChildren(rows.length ? h("div", { class: "scroll" }, h("table", { class: "lab-qs" },
      h("thead", {}, h("tr", {}, ["Stratégie", "Trades", "Réussite", "PF", "Sortino", "Calmar / RF", "PSR", "Espérance / trade", "Max DD", "Rendement", "Trades / 15", "PSR / 0,75", "PF / 1,30", "Statut"]
        .map((t, i) => h("th", { scope: "col", class: i ? "r" : "" }, t)))),
      h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, h("b", {}, r.name), h("span", { class: "sub2" }, `${r.division}${r.family ? " · " + r.family : ""}`)),
        h("td", { class: "r mono" }, r.trades), h("td", { class: "r mono" }, r.winRate), h("td", { class: "r mono" }, r.pf), h("td", { class: "r mono" }, r.sortino), h("td", { class: "r mono", title: r.calmarTitle }, r.calmar),
        h("td", { class: "r mono" }, r.psr), h("td", { class: "r mono", title: r.expectancyPct ? `${r.expectancyPct} de l'équité par trade` : "" }, r.expectancy), h("td", { class: "r mono" }, r.maxDD),
        h("td", { class: "r mono " + r.retTone }, r.ret), h("td", { class: "r" }, meter(r.prog.trades, r.progLabel.trades)), h("td", { class: "r" }, meter(r.prog.psr, r.progLabel.psr)),
        h("td", { class: "r" }, meter(r.prog.pf, r.progLabel.pf)), h("td", { class: "r" }, h("span", { class: "chip " + r.statusTone }, r.status)))))))
      : empty("Aucune stratégie en D2 / D3 pour l'instant."));
    // 3. labo
    z.pipe.replaceChildren(h("div", { class: "lab-pipe" }, lab.pipeline.map((p, i) => [i ? h("span", { class: "lab-arrow", "aria-hidden": "true" }, "→") : null,
      h("div", { class: "lab-step" }, h("div", { class: "v mono" }, p.n == null ? "∞" : String(p.n)), h("b", {}, p.label), small(p.sub))])));
    const L = lab.levy;
    z.exp.replaceChildren(h("div", { class: "feed" },
      h("div", { class: "orow" }, h("div", {}, h("b", {}, "LevyPathLeadLag · aire de Lévy L2"), L.lab ? small(L.lab) : null, L.p35 ? small(L.p35) : null, L.live ? small(L.live) : null, L.reason ? small(L.reason) : null), h("span", { class: "chip " + L.tone }, L.division)),
      h("div", { class: "orow" }, h("div", {}, h("b", {}, "Chimera · signature de chemin"), small(`${lab.stats.pairs} couple(s) d'actifs · ${lab.stats.pmHl} marché(s) PM ↔ HL · ${lab.stats.books} carnet(s) L2 analysés`)), h("span", { class: "chip cyan" }, "actif")),
      lab.rejected.map((r) => h("div", { class: "orow" }, h("div", {}, h("b", {}, r.name), small(r.text), small(r.why)), h("span", { class: "chip down" }, "non admise"))),
      h("div", { class: "orow" }, h("div", {}, h("b", {}, "Collecte X (Twitter)"), small(lab.x.text), lab.x.free ? small(`Sources gratuites du dernier cycle : ${lab.x.free}`) : null), h("span", { class: "chip " + lab.x.tone }, lab.x.label))));
  }

  function renderMicro() {
    const mm = LaboCore.microModel(D.cv?.micro, D.mode);
    z.mode.replaceChildren(...[["depth", "Profondeur"], ["imb", "Déséquilibre"]].map(([k, t]) => h("button", { class: "btn" + (D.mode === k ? " on" : ""), "aria-pressed": String(D.mode === k), onclick: () => { D.mode = k; renderMicro(); } }, t)));
    z.depth.replaceChildren(depthMap(mm));
    z.micro.replaceChildren(mm.books.length ? h("div", { class: "scroll" }, h("table", { class: "lab-qs" },
      h("thead", {}, h("tr", {}, ["Actif", "Micro − mid", "Écart", "Niveau 1", "5 niveaux (1/k)", "Pente de liquidité", "MPS", "Lecture"].map((t, i) => h("th", { scope: "col", class: i ? "r" : "" }, t)))),
      h("tbody", {}, mm.books.map((b) => h("tr", {}, h("td", {}, h("b", {}, b.coin)), h("td", { class: "r mono" }, b.gap), h("td", { class: "r mono" }, b.spread), h("td", { class: "r mono" }, b.l1),
        h("td", { class: "r mono" }, b.imbW), h("td", { class: "r mono" }, b.slope), h("td", { class: "r" }, h("span", { class: "chip " + b.tone }, b.mps)), h("td", { class: "r muted" }, b.read))))))
      : empty("Aucun carnet L2 chargé à ce cycle."));
  }

  // raccourcis clavier (hors champs de saisie), seulement sur cet onglet
  let keysOn = false;
  function keys() {
    if (keysOn) return; keysOn = true;
    document.addEventListener("keydown", (e) => {
      if (App.cur !== "labo" || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable) return;
      if (e.key === "d" || e.key === "D") { D.mode = D.mode === "depth" ? "imb" : "depth"; renderMicro(); return; }
      const t = { 1: z.s1, 2: z.s2, 3: z.s3, 4: z.s4 }[e.key];
      if (t) { e.preventDefault(); t.scrollIntoView({ behavior: "smooth", block: "start" }); t.focus({ preventScroll: true }); }
    });
  }

  return {
    title: () => ["Labo & ", h("em", {}, "Infra Alpha")],
    sub: "Terminal de recherche : qui mène qui (signature de chemin, aire de Lévy), métriques institutionnelles des stratégies live et pipeline de qualification local → D1Q → D2 → D3.",
    init(box) {
      z.state = h("div", { style: "margin-bottom:10px" });
      z.heat = h("div", {}); z.pairs = h("div", {}); z.cross = h("div", {}); z.quant = h("div", {}); z.pipe = h("div", {}); z.exp = h("div", {});
      z.mode = h("div", { class: "chips", style: "margin-bottom:8px" }); z.depth = h("div", {}); z.micro = h("div", {});
      const sec = (title, p) => h("div", { class: "sechead", tabIndex: -1, style: "margin-top:18px" }, h("h2", {}, title), h("p", {}, p));
      z.s1 = sec("1 · Matrice live lead-lag", "Aire signée de Lévy (partie antisymétrique de la signature d'ordre 2) sur les rendements horaires des 7 derniers jours, par fenêtres de 4 h.");
      z.s2 = sec("2 · QuantStats par stratégie", "D2 et D3, vrais prix horaires, 10 000 $ virtuels par stratégie.");
      z.s3 = sec("3 · Labo & Infra Alpha", "Expériences en cours et pipeline de recherche.");
      z.s4 = sec("4 · Microstructure L2", "Depth map temps × actif (72 h) et micro-prix multi-niveaux des carnets Hyperliquid, d'après lse-terminal.");
      box.append(z.state, z.s1, h("div", { class: "grid g2" },
        panel("Matrice antisymétrique des majeurs", { sub: "ligne → colonne", noteText: "Cellule = aire de Lévy normalisée entre les rendements de la ligne et ceux de la colonne (≈ corrélation retardée). Vert : la ligne mène la colonne ; rouge : elle la suit. A(X, Y) = −A(Y, X) : la matrice est antisymétrique. Estimée par fenêtres glissantes de 4 h (un seul long chemin est trop bruité)." }, z.heat),
        panel("Couples meneur → suiveur", { sub: "|score| décroissant · leadership moyen" }, z.pairs)),
        panel("Carnet L2 → prix · Polymarket ↔ perp", { sub: "flux qui précèdent le prix", noteText: "Carnet : déséquilibre (bids − asks) / total des 10 premiers niveaux, relevé chaque heure (ecology_state.json), contre le rendement du perp. Polymarket : cote du Oui orientée dans le sens du sous-jacent, contre le log-prix du perp, 48 h. Score ≥ 0,15 : le flux mène, et le lead-lag ponctuel de Chimera voit sa confiance relevée ; ≤ −0,15 : il suit, confiance × 0,6." }, z.cross),
        z.s2,
        panel("Métriques institutionnelles & progression vers D3", { sub: "Sortino, Calmar, PF, PSR, réussite, espérance", noteText: "Sortino : rendement moyen / semi-écart des barres négatives, annualisé (8 760 h). Calmar : rendement annualisé / drawdown maximal, à partir de 30 jours ; avant, RF = rendement total / drawdown maximal (facteur de récupération). PSR : probabilité que le vrai Sharpe soit > 0 (Bailey & López de Prado). Montée en D3 : ≥ 15 trades, PSR ≥ 0,75, PF ≥ 1,30 et corrélation < 0,60 avec les champions." }, z.quant),
        z.s3,
        h("div", { class: "grid g2" }, panel("Pipeline de recherche", { sub: "local → D1Q → D2 → D3", noteText: "La recherche lourde tourne hors GitHub Actions (ThinkPad 32 Go, Google Colab) sur le protocole 35 graines ; seuls les champions validés entrent dans 0xHarpoon comme équipes Quant Vault. Méthode : docs/ALPHA_RESEARCH_BLUEPRINT.md." }, z.pipe),
          panel("Expériences en cours", { sub: "statut en direct" }, z.exp)),
        z.s4,
        panel("Depth map · temps × actif", { sub: "profondeur des 10 premiers niveaux, une colonne par heure", noteText: "Couleur : profondeur bids + asks des 10 premiers niveaux, échelle racine carrée contre le 99,5ᵉ centile de la ligne (bleu nuit = mince, jaune = épais). Gris : heure sans relevé, jamais confondue avec un carnet vide. Mode Déséquilibre : vert si les bids dominent, rouge si les asks dominent. Règles de rendu reprises de la depth map de lse-terminal (London Strategic Edge, MIT) ; sans historique prix × niveau, l'axe vertical est l'actif." }, z.mode, z.depth),
        panel("Micro-prix multi-niveaux", { sub: "Stoikov, 5 niveaux pondérés 1/k · pente de liquidité", noteText: "Micro − mid : écart du micro-prix pondéré par la profondeur des 5 premiers niveaux, en points de base. Pente de liquidité : densité de profondeur côté bids contre côté asks (taille cumulée / distance au mid) ; > 0 = vide côté vendeurs. MPS = ½ déséquilibre pondéré + ½ pente. Le gène MicroPriceSlope (score MPS) n'a pas passé le protocole 35 graines : panneau d'observation, pas de signal de trading." }, z.micro));
      keys();
      render(); renderMicro(); load(true).then(() => { render(); renderMicro(); });
    },
    update() { load(false).then(() => { render(); renderMicro(); }); },
  };
})();
