"use strict";
/* Ligues D1 → D3 · fiches α (intention) et β (paramètres en langage courant), plus la ligne de synthèse de l'onglet.
   β est traduit du Blueprint lui-même (blocs, entrée, sortie, univers) selon la sémantique de lib/paper/blueprint_eval.mjs :
   score = moyenne pondérée des signaux (−1 à +1), les portes multiplient ; entrée si |score| > score_above ; sortie au stop,
   à l'objectif, à la durée maximale ou sur signal contraire. Pur et sans état : testé dans test/paper/terminal_front.test.mjs. */
const LeagueText = (() => {
  const n2 = (x, d = 2) => (x == null || !Number.isFinite(+x) ? "?" : (+x).toLocaleString("fr-FR", { maximumFractionDigits: d }));
  const pc = (x, d = 1) => n2(x * 100, d) + " %";
  const pts = (x) => n2(x * 100, 1) + " point" + (Math.abs(x * 100) >= 2 ? "s" : "");

  /* ---------- α : fiches dédiées aux stratégies passées par la D2 ---------- */
  const ALPHA = {
    "bp-gh:Deegan4/alphapolybot": ["Les cotes Polymarket des marchés de seuil BTC / ETH (« le bitcoin dépassera-t-il X ? ») surréagissent aux à-coups du spot, puis reviennent vers leur probabilité de fond.",
      "La stratégie achète l'issue dont la cote vient de bouger trop vite et va contre l'élan récent de la probabilité, seulement quand la cote n'est pas trop agitée.",
      "C'est un pari de retour à la moyenne sur des contrats bornés entre 0 et 1 : de petits gains fréquents, avec un risque de cote qui ne revient pas avant l'échéance.",
      "Relégation anticipée décidée après l'audit du coût Polymarket v3 : une fois le spread payé à l'entrée et à la sortie, l'avantage net disparaît."],
    "bp-ghi:6715307407": ["L'idée d'origine est l'arbitrage pur : acheter OUI et NON d'un même marché quand la somme des deux meilleurs prix passe sous 1 $, ce qui garantit 1 $ à la résolution.",
      "Le moteur de ligue ne sait pas acheter les deux issues d'un coup : la stratégie y suit les mouvements de cote d'au moins 2 points en 2 h, dans tout le catalogue Polymarket.",
      "Son résultat mesure donc la vitesse de réaction aux nouvelles plus que l'arbitrage annoncé. Le coût de spread décide de sa rentabilité."],
    "bp-ghi:6775465902": ["Même intuition que l'arbitrage binaire : la somme des probabilités OUI + NON descend parfois sous 1, brièvement.",
      "La stratégie ne prend que les écarts suffisants (mouvement d'au moins 4 points), sur des cotes entre 5 % et 95 %, et sort vite (12 h au plus, objectif court).",
      "Elle s'abstient quand le carnet de l'actif lié est dans une configuration de piège prédateur-proie, où les cotes deviennent erratiques."],
    "vault-h3-crowding-calibre": ["Vendre les cryptos où la foule est trop acheteuse : un funding élevé, un élan haussier fatigué et une volatilité qui monte signalent un positionnement encombré.",
      "Un score linéaire combine ces trois variables ; la stratégie ne prend que des positions vendeuses, et seulement quand la volatilité reste contenue.",
      "Elle joue le rôle de couverture du portefeuille : elle gagne quand les longs à levier se font liquider. Stops larges et objectif lointain : peu de trades, mais de grande taille relative."],
    "vault-h3-pm-mean-reversion": ["Spécialiste Polymarket : effacer les surréactions de cote sur 2 à 24 h.",
      "Elle achète quand la cote est tombée loin sous sa moyenne (Bollinger, RSI) et va contre les sauts de plus de 10 points, uniquement entre 15 % et 85 % de probabilité et hors volatilité extrême.",
      "Sortie rapide au retour à la moyenne (6 h au plus). Relégation anticipée décidée après l'audit du coût Polymarket v3 : le spread payé à chaque aller-retour efface l'avantage mesuré avant."],
    "vault-h3-funding-compression": ["Sur les cryptos Hyperliquid, lire les extrêmes de funding avec la structure de volatilité : une compression suivie d'une expansion de l'ATR annonce souvent le dénouement d'un positionnement tendu.",
      "Le score linéaire va contre le funding et l'élan, et la cassure de volatilité donne le sens.",
      "Stops serrés relativement à l'objectif, durée courte (36 h au plus) : la stratégie cherche à borner son drawdown plutôt qu'à capter de longues tendances."],
    "vault-chimera-crossvenue-spectral": ["Quand la cote Polymarket liée à un actif bouge avant le perp Hyperliquid, la stratégie suit la cote et prend position sur le perp avant qu'il ne rattrape.",
      "Elle se méfie d'un élan déjà engagé (coefficient négatif sur le momentum) et ne trade pas quand l'absorption systémique est extrême, c'est-à-dire quand tous les actifs bougent ensemble et que le décalage n'a plus de sens.",
      "Sa taille baisse quand cette absorption monte. C'est la stratégie la plus « cross-venue » du système : son avantage dépend de la qualité du lien entre une cote et son actif."],
    "vault-dionysos-phase-fade": ["Retour à la moyenne réservé aux moments où le marché « oublie » : exposant de Hurst bas (mouvements anti-persistants) et poussée d'information (température élevée).",
      "Dans ces conditions, une transition de phase brutale a tendance à s'inverser : la stratégie vend les excès de hausse et achète les excès de baisse (Bollinger, RSI) et va contre l'élan court.",
      "Hors de ce régime, elle ne fait rien : ses portes de Hurst et d'entropie la tiennent à l'écart la plupart du temps."],
    "gen2-ession-4209v1-tpgbm0": ["Hybride génétique : le z-score de Bollinger exploite les désalignements qui reviennent à la moyenne sur les cryptos liquides.",
      "Le funding et la compression de volatilité filtrent les entrées ; un momentum court évite d'entrer contre un départ franc.",
      "La stratégie trade dans les deux sens, avec un objectif plus lointain que son stop : elle cherche peu de trades mais un ratio gain / perte favorable."],
  };
  function alphaFor(e) {
    if (!e) return null;
    const body = ALPHA[e.id] || [e.blueprint?.thesis, typeof GreekText !== "undefined" && GreekText.alpha[e.family] ? GreekText.alpha[e.family].body[0] : null].filter(Boolean);
    return body.length ? { title: e.name, body } : null;
  }

  /* ---------- β : traduction des blocs ---------- */
  const FEAT = { funding: "le funding", momentum: "l'élan sur 20 h", atr_pct: "la volatilité (ATR)", zscore: "l'écart à la moyenne sur 20 h", rsi: "le RSI 14",
    pm_move: "le mouvement de la cote Polymarket liée", x_bias: "le biais du récit sur X", x_velocity: "la vélocité des mentions sur X" };
  const UNIV = { ALL_PM: "tous les marchés Polymarket du catalogue", HL_CRYPTO: "les cryptos liquides d'Hyperliquid", ALL_HL: "tous les perps Hyperliquid (dex HIP-3 compris)" };
  const inv = (w) => (w < 0 ? " (poids négatif : la stratégie prend le contre-pied)" : "");
  function block(b, share) {
    const p = b.params || {}, w = b.weight ?? 0, part = share != null ? ` · pèse ${pc(share, 0)}` : "";
    switch (b.type) {
      case "momentum": return `Élan sur ${p.lookback ?? 20} h : ${w >= 0 ? "suit" : "va contre"} la tendance des ${p.lookback ?? 20} dernières heures${part}.`;
      case "rsi": return `RSI ${p.period ?? 14} : signal d'achat sous ${p.low ?? 30}, de vente au-dessus de ${p.high ?? 70} (retour à la moyenne)${inv(w)}${part}.`;
      case "bollinger_zscore": return `Bollinger ${p.period ?? 20} h : achète quand le prix passe ${n2(p.z ?? 2)} écarts-types sous sa moyenne, vend au-dessus${inv(w)}${part}.`;
      case "atr_breakout": return `Cassure : mouvement des ${p.period ?? 14} dernières heures rapporté à ${n2(p.mult ?? 1.5)} × l'ATR ; ${w >= 0 ? "suit" : "efface"} les mouvements qui sortent du bruit${part}.`;
      case "volatility_regime": return `Porte de volatilité : n'entre que si l'ATR horaire reste sous ${pc(p.max_atr_pct ?? 0.05)} du prix (en points de probabilité pour une cote).`;
      case "hurst_gate": return `Porte de mémoire : exposant de Hurst (128 h) entre ${n2(p.min ?? 0)} et ${n2(p.max ?? 1)} ; sous 0,5, les mouvements ont tendance à s'inverser.`;
      case "entropy_gate": return `Porte d'information : température entre ${n2(p.min_temp ?? 0)} et ${n2(p.max_temp ?? 10)} (flux de nouvelles inhabituel, sans emballement).`;
      case "trap_veto": return `Veto prédateur-proie : aucune entrée quand le piège de liquidation du carnet dépasse ${n2(p.threshold ?? 0.6)} en valeur absolue.`;
      case "spectral_gate": return `Porte spectrale : aucune entrée quand l'absorption systémique dépasse ${pc(p.max_absorption ?? 0.72, 0)} (tous les actifs bougent ensemble).`;
      case "odds_band": return `Porte de cote : Polymarket seulement entre ${pc(p.min ?? 0.15, 0)} et ${pc(p.max ?? 0.85, 0)} de probabilité ; sans effet sur un perp.`;
      case "levy_leadlag": return `Lead-lag de Lévy : suit le flux de l'actif meneur sur ${p.lookback ?? 72} h, si le score de meneur dépasse ${n2(p.min_score ?? 0.1)}${part}.`;
      case "micro_price": return `Micro-prix du carnet : ${w >= 0 ? "suit" : "va contre"} le déséquilibre acheteurs / vendeurs lissé sur ${p.smooth ?? 3} h${part}.`;
      case "kalman_regime": return `Filtre de Kalman : suit la tendance si sa vitesse dépasse ${n2(p.trend_z ?? 1.5)} écarts-types, sinon parie sur le retour vers le niveau filtré${part}.`;
      case "x_velocity_bias": return `Récit sur X : suit le biais quand les mentions s'accélèrent (× ${n2(p.min_velocity ?? 2)}) et que le biais dépasse ${pc(p.min_bias ?? 0.2, 0)}${part}.`;
      case "polymarket_edge": return `Mouvement de cote : réagit quand la cote (ou la cote liée, pour un perp) a bougé d'au moins ${pts(p.min_move ?? 0.1)} en 2 h ; ${w >= 0 ? "suit" : "efface"} ce mouvement${part}.`;
      case "linear_ml_score": {
        const terms = (p.features || []).map((f, k) => { const c = (p.coefs?.[k] ?? 0) * Math.sign(w || 1); return `${FEAT[f] || f} ${c >= 0 ? "pousse à l'achat" : "pousse à la vente"} (${n2(Math.abs(p.coefs?.[k] ?? 0))})`; });
        return `Score linéaire : ${terms.join(", ")}${p.intercept ? `, biais de départ ${n2(p.intercept)}` : ""}${part}.`;
      }
      default: return `Bloc ${b.type}${part}.`;
    }
  }
  function universe(u) {
    const list = Array.isArray(u) ? u : [];
    const pm = list.filter((k) => /^PM:/.test(k)).length, named = list.filter((k) => !/^PM:/.test(k) && !UNIV[k]), groups = list.filter((k) => UNIV[k]).map((k) => UNIV[k]);
    return [named.length ? named.slice(0, 12).join(", ") + (named.length > 12 ? ` et ${named.length - 12} autres` : "") : null, pm ? `${pm} issue(s) Polymarket choisie(s)` : null, ...groups].filter(Boolean).join(" ; ") || "—";
  }
  function beta(e) {
    const bp = e?.blueprint; if (!bp) return null;
    const blocks = bp.blocks || [], sig = blocks.filter((b) => !["volatility_regime", "hurst_gate", "entropy_gate", "trap_veto", "spectral_gate", "odds_band"].includes(b.type));
    const tot = sig.reduce((a, b) => a + Math.abs(b.weight || 0), 0) || 1, x = bp.exit || {};
    const isPm = (bp.universe || []).some((k) => k === "ALL_PM" || /^PM:/.test(k));
    const side = bp.side === "long" ? "achats seulement" : bp.side === "short" ? "ventes seulement" : "dans les deux sens";
    const li = (t) => h("li", {}, t);
    return { title: e.name, body: () => [
      `Univers : ${universe(bp.universe)}. Sens : ${side}. Le score combine les signaux ci-dessous de −1 à +1 ; la stratégie entre quand il dépasse ${n2(bp.entry?.score_above)} en valeur absolue.`,
      h("ul", {}, ...blocks.map((b) => li(block(b, sig.includes(b) ? Math.abs(b.weight || 0) / tot : null)))),
      `Sortie : stop à ${n2(x.stop_atr)} × l'ATR, objectif à ${n2(x.take_profit_atr)} × l'ATR, au plus ${x.max_hold_hours ?? "?"} h, ou plus tôt si le score se retourne. Chaque trade risque 1 % de l'équité au stop.`
        + (isPm ? " Polymarket : jamais de vente à découvert d'une issue (achat de l'issue opposée), demi-spread payé à l'entrée et à la sortie, ouverture refusée au-delà de 4 points de spread." : ""),
    ] };
  }
  return { alphaFor, beta, block, universe, ALPHA };
})();

// Ligne de synthèse de l'onglet Ligues (au-dessus du bandeau de régime) : places occupées par division, avec la fiche Ω
const LeagueView = {
  top(D) {
    const E = D?.lg?.entries || [], n = (d) => E.filter((e) => e.division === d).length;
    if (!E.length) return [];
    const q = D.lg.d1Queue;
    return [h("div", { class: "kpis" },
      kpi(["D3 · ensemble actif", Greek.omega("divisions")], `${n("D3")} / 3`, `${D.lg.meta?.d3 != null ? Math.round(D.lg.meta.d3 * 100) + " % du poids des décisions" : "champions"}`, n("D3") ? "up" : ""),
      kpi("D2 · ligue live", `${n("D2")} / 6`, "paramètres gelés, vrais prix"),
      kpi("D1 · labo", String(n("D1Q")), `qualifiée(s) en attente${q ? ` · ${q.admitted24h ?? 0} admise(s) sur 24 h` : ""}`),
      kpi("Éliminées", String(n("OUT")), "depuis le début (registre complet : ledger)"))];
  },
  // badges α / β d'une ligne de stratégie
  badges(e) { return [Greek.alpha(LeagueText.alphaFor(e) || "", {}), Greek.beta(LeagueText.beta(e) || "")].filter(Boolean); },
  // rappel des fiches Ω des colonnes d'un tableau de division
  omegas(...keys) { const L = { pf: "PF", psr: "PSR", maxdd: "Drawdown", stress: "Survie", pmcost: "Coût PM", winrate: "Réussite", shadow: "Shadow-Opt", corr: "Corrélation", zephyr: "Edge météo" };
    return h("span", { class: "greek-row" }, ...keys.flatMap((k) => [h("span", { class: "muted" }, L[k] || k), Greek.omega(k)])); },
};
