"use strict";
/* Ligues D1 → D3 · fiches α (intention) et β (paramètres en langage courant), plus la ligne de synthèse de l'onglet.
   β est traduit du Blueprint lui-même (blocs, entrée, sortie, univers) selon la sémantique de lib/paper/blueprint_eval.mjs :
   score = moyenne pondérée des signaux (−1 à +1), les portes multiplient ; entrée si |score| > score_above ; sortie au stop,
   à l'objectif, à la durée maximale ou sur signal contraire. Pur et sans état : testé dans test/paper/terminal_front.test.mjs. */
const LeagueText = (() => {
  const n2 = (x, d = 2) => (x == null || !Number.isFinite(+x) ? "?" : (+x).toLocaleString("fr-FR", { maximumFractionDigits: d }));
  const pc = (x, d = 1) => n2(x * 100, d) + " %";
  const pts = (x) => n2(x * 100, 1) + " point" + (Math.abs(x * 100) >= 2 ? "s" : "");

  /* ---------- α : fiches dédiées aux stratégies passées par la D2 (logique, quand elle gagne, faux signal ; note facultative) ---------- */
  const ALPHA = {
    "bp-gh:Deegan4/alphapolybot": {
      mech: "Les cotes Polymarket des marchés de seuil BTC / ETH (« le bitcoin dépassera-t-il X ? ») surréagissent aux à-coups du spot, puis reviennent vers leur probabilité de fond. La stratégie achète l'issue dont la cote vient de bouger trop vite, contre l'élan récent de la probabilité.",
      read: "Elle gagne quand la cote s'écarte de plus de 5 à 10 points de sa moyenne récente sans mouvement durable du spot, et seulement si la cote reste calme par ailleurs (volatilité de la cote contenue). Gains petits et fréquents, entre 15 % et 85 % de probabilité.",
      trap: "La surréaction qui n'en était pas une : si le spot continue dans le même sens, la cote ne revient pas avant l'échéance et la perte est bornée seulement par le prix payé. Et le spread payé deux fois peut dépasser l'écart exploité.",
      note: "Reléguée de façon anticipée après l'audit du coût Polymarket v3 : une fois le spread payé à l'entrée et à la sortie, l'avantage net disparaît." },
    "bp-ghi:6715307407": {
      mech: "L'idée d'origine est l'arbitrage pur : acheter OUI et NON d'un même marché quand la somme des deux meilleurs prix passe sous 1 $, ce qui garantit 1 $ à la résolution. Le moteur de ligue ne sait pas acheter les deux issues à la fois : la stratégie y suit les mouvements de cote d'au moins 2 points en 2 h, dans tout le catalogue Polymarket.",
      read: "Elle gagne quand une information nouvelle déplace une cote et que le mouvement continue après les 2 premiers points : son résultat mesure la vitesse de réaction aux nouvelles plus que l'arbitrage annoncé. Elle a besoin de spreads sous 2 points pour rester rentable.",
      trap: "Le mouvement de 2 points qui n'est que du bruit sur un marché peu liquide : une seule mise de quelques milliers de dollars suffit à le provoquer, puis la cote revient." },
    "bp-ghi:6775465902": {
      mech: "Même intuition que l'arbitrage binaire : la somme des probabilités OUI + NON descend parfois sous 1, brièvement. La stratégie ne prend que les écarts suffisants (mouvement d'au moins 4 points), sur des cotes entre 5 % et 95 %, et sort vite (12 h au plus, objectif court).",
      read: "Elle gagne sur les marchés liquides où une cote décroche de 4 points ou plus puis se recolle en quelques heures. Elle s'abstient quand le carnet de l'actif lié est en piège prédateur-proie (intensité élevée), où les cotes deviennent erratiques.",
      trap: "Un décrochage de 4 points peut être le début d'un vrai changement de probabilité (une nouvelle tombe) : la sortie à 12 h limite la perte, mais l'encaisse." },
    "vault-h3-crowding-calibre": {
      mech: "Vendre les cryptos où la foule est trop acheteuse : un funding élevé, un élan haussier fatigué et une volatilité qui monte signalent un positionnement encombré. Un score linéaire combine ces trois variables ; la stratégie ne prend que des positions vendeuses, et seulement quand la volatilité reste contenue.",
      read: "Elle gagne quand le funding dépasse nettement sa valeur neutre (au-delà de 30 % annualisé) et que le prix cesse de monter : les longs à levier se font liquider. Peu de trades, de grande taille relative, avec des stops larges et un objectif lointain. Elle joue le rôle de couverture du portefeuille.",
      trap: "La foule encombrée qui a raison : dans une tendance forte, le funding peut rester au-dessus de 30 % des semaines. Vendre trop tôt coûte cher ; la porte de volatilité évite seulement les marchés déjà en panique." },
    "vault-h3-pm-mean-reversion": {
      mech: "Spécialiste Polymarket : effacer les surréactions de cote sur 2 à 24 h. Elle achète quand la cote est tombée loin sous sa moyenne (Bollinger, RSI) et va contre les sauts de plus de 10 points.",
      read: "Elle ne trade qu'entre 15 % et 85 % de probabilité et hors volatilité extrême, et sort au retour à la moyenne (6 h au plus). Elle gagne quand le saut de 10 points vient d'une rumeur ou d'une grosse mise isolée, pas d'une information.",
      trap: "Le saut qui était une vraie nouvelle : la cote ne revient pas. Et sur Polymarket, le spread payé à chaque aller-retour (souvent 2 à 4 points) mange l'essentiel d'un retour de 10 points.",
      note: "Reléguée de façon anticipée après l'audit du coût Polymarket v3 : le spread payé à chaque aller-retour efface l'avantage mesuré avant." },
    "vault-h3-funding-compression": {
      mech: "Sur les cryptos Hyperliquid, lire les extrêmes de funding avec la structure de volatilité : une compression suivie d'une expansion de l'ATR annonce souvent le dénouement d'un positionnement tendu. Le score va contre le funding et l'élan ; la cassure de volatilité donne le sens.",
      read: "Elle gagne quand un funding extrême (au-delà de ±30 % annualisé) coïncide avec une ATR qui repart après une compression : le positionnement tendu se dénoue. Stops serrés relativement à l'objectif, durée courte (36 h au plus).",
      trap: "L'expansion de volatilité dans le sens de la foule : au lieu de se dénouer, le positionnement s'emballe (squeeze dans le sens du funding). Le stop serré borne la perte mais les faux signaux s'enchaînent en tendance." },
    "vault-chimera-crossvenue-spectral": {
      mech: "Quand la cote Polymarket liée à un actif bouge avant le perp Hyperliquid, la stratégie suit la cote et prend position sur le perp avant qu'il ne rattrape. Elle se méfie d'un élan déjà engagé (coefficient négatif sur le momentum).",
      read: "Elle gagne quand le lien entre la cote et l'actif est fort et que la cote bouge de plusieurs points sans que le perp ait encore réagi. Sa taille baisse quand l'absorption systémique monte, et elle ne trade pas quand elle est extrême (tous les actifs bougent ensemble).",
      trap: "Le lien fragile : une cote Polymarket peut bouger pour une raison propre au pari (règles de résolution, échéance) sans rien dire du prix de l'actif. Son avantage dépend entièrement de la qualité du lien entre cote et actif." },
    "vault-dionysos-phase-fade": {
      mech: "Retour à la moyenne réservé aux moments où le marché « oublie » : exposant de Hurst bas (mouvements anti-persistants) et poussée d'information (température élevée). Dans ces conditions, une transition de phase brutale tend à s'inverser : la stratégie vend les excès de hausse, achète les excès de baisse (Bollinger, RSI) et va contre l'élan court.",
      read: "Elle ne trade que si l'exposant de Hurst est sous 0,5 (anti-persistance) et l'entropie élevée ; hors de ce régime, ses portes la tiennent à l'écart la plupart du temps. Peu de trades, chacun sur un excès net (au-delà des bandes de Bollinger).",
      trap: "Un Hurst estimé sur une fenêtre courte est bruité : il peut paraître bas juste avant une tendance. La stratégie se retrouve alors à vendre le début d'un vrai mouvement." },
    "gen2-ession-4209v1-tpgbm0": {
      mech: "Hybride génétique : le z-score de Bollinger exploite les désalignements qui reviennent à la moyenne sur les cryptos liquides. Le funding et la compression de volatilité filtrent les entrées ; un momentum court évite d'entrer contre un départ franc.",
      read: "Elle trade dans les deux sens, avec un objectif plus lointain que son stop : elle cherche peu de trades mais un ratio gain / perte favorable (au-dessus de 1,5). Elle gagne en range avec des excès de z-score au-delà de ±2.",
      trap: "Issue d'une recherche génétique, elle peut avoir appris un hasard de l'historique : son comportement en D2 sur les vrais prix compte plus que son score de labo." },
  };
  function alphaFor(e) {
    if (!e) return null;
    // fiche dédiée, sinon thèse du Blueprint en chapeau + les trois parties de la famille
    if (ALPHA[e.id]) return { title: e.name, ...ALPHA[e.id] };
    const fam = typeof GreekText !== "undefined" ? GreekText.alpha[e.family] : null, thesis = e.blueprint?.thesis || null;
    if (!fam && !thesis) return null;
    return fam ? { title: e.name, lead: thesis, mech: fam.mech, read: fam.read, trap: fam.trap } : { title: e.name, body: [thesis] };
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
      kpi(["Championnes (D3)", Greek.omega("divisions")], `${n("D3")} / 3`, `stratégies retenues${D.lg.meta?.champions?.length ? " · poids relatifs PSR × régime" : ""}`, n("D3") ? "up" : ""),
      kpi("Sur vrais prix (D2)", `${n("D2")} / 6`, "réglages gelés, argent fictif"),
      kpi("Reçues au laboratoire (D1)", String(n("D1Q")), `en attente d'une place${q ? ` · ${q.admitted24h ?? 0} admise(s) sur 24 h` : ""}`),
      kpi("Éliminées", String(n("OUT")), "récemment ; le reste est au carnet complet"))];
  },
  // badges α / β d'une ligne de stratégie
  badges(e) { return [Greek.alpha(LeagueText.alphaFor(e) || "", {}), Greek.beta(LeagueText.beta(e) || "")].filter(Boolean); },
  // rappel des fiches Ω des colonnes d'un tableau de division
  omegas(...keys) { const L = { pf: "PF", psr: "PSR", maxdd: "Drawdown", stress: "Survie", pmcost: "Coût PM", winrate: "Réussite", shadow: "Shadow-Opt", corr: "Corrélation", zephyr: "Edge météo" };
    return Greek.row(...keys.map((k) => [L[k] || k, k])); },
};
