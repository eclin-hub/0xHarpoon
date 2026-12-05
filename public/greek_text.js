"use strict";
/* Textes des tiroirs grecs (lus par greek.js). Ω : deux paragraphes, la définition puis la lecture. α : l'intention d'une
   stratégie en trois ou quatre phrases (par famille, puis fiches dédiées aux stratégies en D2 / D3). β n'a pas de texte
   figé : il est traduit du Blueprint par LeagueText.beta (ligues.js). Aucun chiffre de marché ici : seulement du sens. */
const GreekText = {
  omega: {
    /* ---------- Cockpit ---------- */
    gindex: { title: "Boussole des baleines", body: [
      "Score de −1 à +1 qui agrège, actif par actif, le sens des positions des comptes Hyperliquid les plus rentables et des gros parieurs Polymarket. Chaque actif pèse selon le nombre de baleines qui s'y exposent (plein poids à partir de dix).",
      "Au-dessus de +0,25, l'argent informé est majoritairement acheteur ; sous −0,25, vendeur. C'est un indicateur de positionnement, pas de timing : un score extrême et stable signale un consensus, qui peut aussi devenir un piège si le funding est tendu." ] },
    regime: { title: "Régime de marché", body: [
      "Étiquette posée chaque heure par l'agent de régime à partir de la tendance, de la volatilité, du funding, de la liquidité macro et du calendrier : tendance haussière, squeeze encombré, stress macro, compression de range ou krach.",
      "Le régime ne prédit pas, il trie : il dit quelles familles de stratégies ont le droit d'ouvrir des positions et avec quelle taille. En RISK_OFF_CRASH, les ouvertures sont réduites et les stratégies de tendance haussière coupées." ] },
    phase: { title: "Phase prédateur-proie (Dionysos)", body: [
      "Modèle de Lotka-Volterra appliqué au carnet d'ordres : les « prédateurs » sont l'open interest, le funding et les liquidations proches ; les « proies » la profondeur du carnet qui permettrait au troupeau de sortir. La phase dit lequel des deux croît.",
      "PREDATOR_BLOOM (l'open interest gonfle pendant que la liquidité fond) est la phase dangereuse : le troupeau ne peut plus déboucler sans cascade. PREY_RECOVERY signale au contraire un marché qui se regarnit. L'intensité, de 0 à 1, mesure la tension." ] },
    d3perf: { title: "Performance D3", body: [
      "Moyenne des rendements des livres virtuels des stratégies en division D3, les seules qui pèsent sur l'agent. Chaque livre démarre à 10 000 $ virtuels et trade sur les vrais prix horaires, frais et spread compris.",
      "Une performance D3 positive valide le filtre des ligues ; une performance qui se dégrade sur plusieurs jours alors que le régime n'a pas changé indique une stratégie à surveiller, voire à reléguer." ] },
    chart: { title: "Graphique à calques", body: [
      "Cours horaire de l'actif choisi (Hyperliquid), sur lequel se superposent trois calques : les entrées et sorties des stratégies D3, le régime et les baleines (positionnement CFTC daté, murs de liquidation, gros mouvements), et les événements macro du calendrier.",
      "Les calques sont là pour lire une coïncidence, pas une causalité : un trade D3 perdant juste avant une publication majeure, ou un mur de liquidation qui attire le prix, se voient d'un coup d'œil. Seules les dates réellement connues sont tracées." ] },
    dirs: { title: "Directions", body: [
      "Pour chaque actif, une direction consolidée (achat, vente ou neutre) qui combine le positionnement des baleines, le funding, les flux récents et la tendance. La conviction dit combien de ces sources sont d'accord.",
      "Une direction à forte conviction avec un funding qui va dans l'autre sens est plus solide qu'une direction portée par la foule. Une conviction faible veut dire : pas de signal, pas d'action." ] },
    edge: { title: "Signaux d'edge", body: [
      "Écarts mesurables (prix entre plateformes, funding extrême, positionnement déséquilibré) qui, dans l'historique, ont précédé un mouvement dans un sens donné.",
      "Un edge n'est pas une certitude : c'est une asymétrie statistique. Il se lit avec son historique de réussite et disparaît souvent dès qu'il est connu de tous." ] },

    /* ---------- Ligues & Labo ---------- */
    divisions: { title: "Divisions D1 → D3", body: [
      "D1 est un labo synthétique : chaque stratégie est jouée sur cinq marchés simulés de 500 heures (sauts, changements de régime, crise imposée). D2 est une ligue live aux paramètres gelés sur les vrais prix. D3 rassemble les champions, mêlés au vote des modèles de langage de l'agent.",
      "Monter exige de battre des seuils (profit factor, drawdown, survie aux crises) ; une stratégie qui se dégrade redescend. Seule la D3 influence les décisions : D1 et D2 sont des salles d'examen." ] },
    pf: { title: "Profit factor (PF)", body: [
      "Somme des gains divisée par la somme des pertes sur les trades clos. Un PF de 1 veut dire que l'on rend exactement ce que l'on gagne ; il est calculé net de frais et de spread.",
      "Au-dessus de 1,3 sur un nombre suffisant de trades, la stratégie a un avantage plausible. Un PF élevé sur une dizaine de trades est du bruit : il se lit toujours avec le nombre de trades." ] },
    maxdd: { title: "Drawdown maximal", body: [
      "Plus forte baisse de l'équité depuis un sommet, en pourcentage. C'est la pire perte qu'un investisseur entré au plus mauvais moment aurait encaissée.",
      "C'est la mesure de douleur : une stratégie au rendement correct mais au drawdown de 30 % est difficile à tenir. Il sert aussi au dimensionnement : la poche d'allocation baisse quand il monte." ] },
    stress: { title: "Survie au stress", body: [
      "Part des cinq marchés synthétiques du labo D1 (volatilité GJR-GARCH, sauts, changements de régime, crise imposée) au terme desquels la stratégie finit avec au moins 90 % de son capital sans jamais avoir perdu plus de 15 % depuis un sommet.",
      "Il faut survivre à au moins deux scénarios sur trois pour quitter le labo. Une stratégie excellente sur un seul type de marché mais qui casse dans les autres est jugée fragile." ] },
    psr: { title: "PSR (Probabilistic Sharpe Ratio)", body: [
      "Probabilité que le vrai ratio de Sharpe de la stratégie soit supérieur à zéro, compte tenu du nombre d'observations, de l'asymétrie et de l'épaisseur des queues des rendements (Bailey et López de Prado).",
      "Un PSR de 0,95 veut dire qu'on est confiant à 95 % que l'avantage n'est pas un hasard. Il pénalise les historiques courts et les rendements à queues épaisses, que le Sharpe brut flatte." ] },
    winrate: { title: "Taux de réussite", body: [
      "Part des trades clos en gain.",
      "Il ne dit rien seul : une stratégie de tendance gagne souvent moins d'une fois sur deux mais avec des gains bien plus grands que ses pertes ; un retour à la moyenne gagne souvent mais peut perdre gros. Il se lit avec le profit factor." ] },
    pmcost: { title: "Coût d'exécution Polymarket", body: [
      "Chaque pari paie la moitié du spread à l'entrée et à la sortie. Le spread vient du carnet L2 quand il est observé, sinon de l'estimateur de Roll (covariance des variations successives de la cote), avec un plancher d'un tick.",
      "Un contrat dont le spread dépasse 4 points de probabilité est refusé à l'ouverture : la stratégie y paierait plus en frictions qu'elle ne peut espérer gagner. Les sorties ne sont jamais bloquées." ] },
    shadow: { title: "Shadow-Opt", body: [
      "Pour chaque stratégie D2 / D3, un jumeau aux paramètres d'origine et un challenger aux paramètres optimisés tradent côte à côte sur les mêmes prix. Le challenger n'est retenu que s'il se trouve au milieu d'un plateau robuste (au moins quatre réglages voisins aussi bons).",
      "Un écart de PF qui tient après 30 trades hors labo et dépasse +10 % suggère que l'optimisation capte quelque chose ; un écart fragile ou un challenger sur un pic isolé est du surapprentissage." ] },
    corr: { title: "Corrélation jumeau / challenger", body: [
      "Corrélation des rendements horaires des deux livres d'une paire Shadow-Opt.",
      "Proche de 1, le challenger fait la même chose en plus fort ou plus faible : l'écart de performance vient du dosage. Plus basse, il a changé de comportement, et sa surperformance doit être jugée sur une plus longue période." ] },
    zephyr: { title: "Edge météo (Zéphyr)", body: [
      "Écart entre la probabilité qu'un ensemble de prévisions météo (plusieurs dizaines de scénarios) donne à un seuil de température et la cote du marché Polymarket correspondant.",
      "Un écart important n'est un edge que si l'ensemble est bien calibré pour cette ville et cet horizon, et si le spread du contrat n'absorbe pas l'écart. Les paris ont une échéance courte : le résultat se juge sur beaucoup de petits paris." ] },

    /* ---------- Baleines & Flux ---------- */
    hlsmart: { title: "Smart money Hyperliquid", body: [
      "Les comptes les plus rentables d'Hyperliquid sur le mois, suivis position par position : sens, taille, levier, prix de liquidation.",
      "Ce qui compte n'est pas une position isolée mais l'accord ou le désaccord entre les 20 meilleurs comptes et les autres : quand l'élite est vendeuse et la foule acheteuse, la foule a souvent tort." ] },
    pmsmart: { title: "Smart money Polymarket", body: [
      "Les parieurs Polymarket les mieux classés (profit sur le mois ou sur toute leur histoire), avec leurs positions ouvertes par marché.",
      "Un marché où plusieurs gros parieurs rentables sont du même côté mérite l'attention, surtout si la cote n'a pas encore bougé. Une position isolée, même énorme, peut être une couverture." ] },
    bias: { title: "Biais des baleines", body: [
      "Part de l'exposition des baleines qui est acheteuse, ramenée entre −100 % (toutes vendeuses) et +100 % (toutes acheteuses).",
      "Il se lit contre le funding : baleines acheteuses alors que le funding est négatif (la foule paie pour être vendeuse), c'est la configuration de squeeze haussier classique." ] },
    journal: { title: "Journal des flux", body: [
      "Toutes les ouvertures, augmentations, réductions et clôtures de positions détectées chez les baleines suivies, plus les grosses transactions et les alertes, dans l'ordre chronologique. L'heure affichée est celle à laquelle la collecte a vu le changement.",
      "Le journal n'est pas une file à la milliseconde : entre deux collectes, plusieurs mouvements d'un même compte peuvent être regroupés. Les montants sont en notionnel (taille × prix), pas en marge engagée." ] },

    /* ---------- Macro & Marchés ---------- */
    netliq: { title: "Liquidité nette", body: [
      "Bilan de la Réserve fédérale moins le compte du Trésor (TGA) moins le reverse repo (RRP) : la part de la création monétaire de la Fed qui circule réellement dans le système financier.",
      "Sa tendance sur trois mois accompagne souvent celle des actifs risqués, crypto en tête. Une baisse rapide (le Trésor remplit son compte, la Fed réduit son bilan) est un vent contraire, même sans changement de taux." ] },
    walcl: { title: "Bilan de la Fed", body: [
      "Total des actifs détenus par la Réserve fédérale (série WALCL, hebdomadaire), essentiellement des bons du Trésor et des titres hypothécaires.",
      "Il monte quand la Fed injecte (assouplissement quantitatif) et baisse quand elle laisse ses titres arriver à échéance (resserrement). C'est le moteur de long terme de la liquidité nette." ] },
    tga: { title: "Compte du Trésor (TGA)", body: [
      "Solde du compte que le Trésor américain détient à la Fed. Quand le Trésor émet de la dette ou encaisse des impôts, l'argent quitte les banques pour ce compte.",
      "Une TGA qui monte retire de la liquidité au marché ; une TGA qui se vide (plafond de la dette, dépenses) en remet. Les variations de plusieurs centaines de milliards se voient sur les actifs risqués." ] },
    rrp: { title: "Reverse repo (RRP)", body: [
      "Montant que les fonds monétaires placent chaque nuit auprès de la Fed, contre des titres. C'est de la liquidité garée, qui ne travaille pas ailleurs.",
      "Quand le RRP se vide, cet argent part vers les bons du Trésor ou le marché : il a amorti le resserrement de 2023-2024. Proche de zéro, ce coussin n'existe plus." ] },
    dgs10: { title: "Taux à 10 ans américain", body: [
      "Rendement des obligations du Trésor américain à dix ans, taux de référence mondial pour l'actualisation des flux futurs.",
      "Une hausse rapide pèse sur les actifs de duration longue (technologie, crypto) ; une baisse franche accompagne souvent une fuite vers la sécurité. Le niveau compte moins que la vitesse." ] },
    dff: { title: "Taux directeur (Fed funds)", body: [
      "Taux effectif auquel les banques américaines se prêtent leurs réserves au jour le jour, piloté par la Fed.",
      "Le marché anticipe ses mouvements des mois à l'avance : c'est l'écart entre la décision et ce qui était attendu (calendrier, probabilités) qui fait bouger les prix, pas la décision elle-même." ] },
    cot: { title: "Positionnement CFTC (COT)", body: [
      "Rapport hebdomadaire de la Commodity Futures Trading Commission : positions nettes des fonds spéculatifs, des commerciaux et des petits porteurs sur les futures réglementés (CME). Arrêté au mardi, publié le vendredi.",
      "Un positionnement spéculatif extrême (au plus haut ou au plus bas de son historique) signale un marché encombré, propice aux retournements. Donnée lente : elle situe le contexte, elle ne donne jamais le moment." ] },
    funding: { title: "Funding", body: [
      "Paiement périodique entre acheteurs et vendeurs de contrats perpétuels qui tient le prix du perp proche de celui du sous-jacent. Positif, les acheteurs paient les vendeurs ; il est affiché en taux annualisé.",
      "Un funding très positif dit que la foule est acheteuse à crédit, et donc vulnérable à une cascade de liquidations à la baisse ; très négatif, l'inverse. Il coûte aussi cher à qui tient la position dans le mauvais sens." ] },
    oi: { title: "Open interest", body: [
      "Valeur totale des contrats perpétuels ouverts sur un actif.",
      "Un prix qui monte avec l'open interest est une tendance nourrie par de nouvelles positions ; un prix qui monte pendant que l'open interest baisse est un rachat de vendeurs (short squeeze), souvent moins durable." ] },
    liqwall: { title: "Murs de liquidation", body: [
      "Prix auxquels une quantité importante de positions à effet de levier des baleines suivies serait liquidée de force.",
      "Le prix est souvent attiré vers ces zones : leur déclenchement crée des ordres au marché qui accélèrent le mouvement. Ils ne couvrent que les comptes suivis, pas tout le marché." ] },
    maxpain: { title: "Max pain", body: [
      "Prix d'exercice auquel la valeur totale des options qui expirent serait la plus faible pour leurs acheteurs, calculé sur l'échéance principale de Deribit.",
      "Il est parfois cité comme un aimant à l'approche de l'échéance ; l'effet est faible et n'existe que sur les échéances de grande taille. À lire comme un repère, pas comme une cible." ] },
    pcr: { title: "Ratio put / call", body: [
      "Open interest des options de vente divisé par celui des options d'achat.",
      "Au-dessus de 1, le marché paie davantage pour se protéger contre une baisse ; un ratio extrême marque souvent la peur maximale, donc un point bas plus qu'un début de chute." ] },
    dvol: { title: "DVOL (volatilité implicite)", body: [
      "Indice de volatilité implicite à 30 jours calculé par Deribit à partir des prix des options BTC ou ETH, en pourcentage annualisé.",
      "Une DVOL basse et qui se comprime annonce souvent un mouvement violent ; une DVOL qui explose accompagne la panique. Elle dit combien le marché paie pour l'incertitude, pas dans quel sens." ] },
    gex: { title: "GEX (exposition gamma des teneurs de marché)", body: [
      "Somme, sur tous les prix d'exercice, du gamma des options multiplié par l'open interest, signée selon que les teneurs de marché sont acheteurs ou vendeurs. Elle dit comment leur couverture réagit à un mouvement de prix.",
      "GEX positif : les teneurs vendent dans la hausse et achètent dans la baisse, le marché est amorti. GEX négatif : ils amplifient le mouvement. Cette page ne publie pas de GEX : il faudrait le carnet d'options complet par prix d'exercice, que la collecte ne relève pas." ] },
    calendar: { title: "Calendrier macro", body: [
      "Publications économiques et décisions de banques centrales de la semaine, avec leur importance (faible, moyenne, forte) et, quand elles sont connues, la prévision et la valeur précédente.",
      "Les événements à fort impact (emploi américain, inflation, décisions de taux) concentrent la volatilité : les stratégies du régime MACRO_EVENT_STRESS réduisent leur taille dans la fenêtre qui les entoure." ] },
    odds: { title: "Probabilités des marchés prédictifs", body: [
      "Cotes des marchés de prédiction sur les événements qui comptent pour les marchés (décisions de taux, élections, géopolitique), converties en probabilités.",
      "Ce sont des prix, donc des consensus qui peuvent se tromper ; leur intérêt est la vitesse : une cote qui bouge de dix points en une heure dit qu'une information nouvelle circule." ] },
    globe: { title: "Géopolitique", body: [
      "Carte des séismes, des foyers de tension et des liens d'alliance ou de rivalité entre pays, avec les marchés prédictifs qui les concernent.",
      "La géopolitique se transmet aux marchés par l'énergie, les devises refuges et l'or. Elle se lit en contexte : la plupart des alertes n'ont aucun effet de prix." ] },

    /* ---------- Portefeuille & Allocation ---------- */
    allocinv: { title: "Allocation inverse-volatilité / inverse-drawdown", body: [
      "Chaque poche D3 reçoit un poids proportionnel à la moyenne de deux scores : l'inverse de sa volatilité et l'inverse de son drawdown maximal, chacun normalisé pour sommer à un. 10 % du capital restent en réserve et aucune poche ne dépasse 40 %.",
      "L'idée est d'égaliser la contribution au risque : une stratégie calme et peu creusée reçoit plus d'euros qu'une stratégie nerveuse, pour que chacune pèse à peu près autant dans les pertes possibles. Ce n'est pas un classement par rendement." ] },
    drift: { title: "Dérive et rééquilibrage", body: [
      "Écart relatif entre le montant détenu sur une poche et son montant cible, la cible étant recalculée sur la valeur totale saisie (poches + réserve).",
      "Au-delà de ±10 % (par exemple moins de 1 350 € ou plus de 1 650 € pour une cible de 1 500 €), la poche est signalée à rééquilibrer : alléger ce qui a trop monté, renforcer ce qui a baissé. Dans la bande, les frais d'un ajustement coûtent plus que la dérive." ] },
    reserve: { title: "Réserve", body: [
      "Part du capital laissée hors stratégies (10 % par défaut).",
      "Elle permet de rééquilibrer sans vendre, d'absorber un appel de marge et de renforcer une poche après un drawdown. Elle n'est pas investie, donc ne rapporte rien : c'est le prix de la souplesse." ] },
  },

  /* ---------- α : intention, par famille de stratégie ---------- */
  alpha: {
    trend_breakout: { title: "Famille · Tendance et cassure", body: [
      "Acheter ce qui monte et vendre ce qui baisse, une fois que le mouvement est confirmé par une cassure de range ou une moyenne. La stratégie accepte de perdre souvent de petites sommes pour attraper quelques longues tendances.",
      "Elle souffre dans les marchés sans direction et vit des régimes TREND_RISK_ON." ] },
    mean_reversion: { title: "Famille · Retour à la moyenne", body: [
      "Parier qu'un écart excessif par rapport à une moyenne se résorbe : vendre un excès de hausse, acheter un excès de baisse. Elle gagne souvent, peu à chaque fois.",
      "Son risque est la tendance qui ne revient pas : un stop strict est indispensable. Elle aime les régimes de range." ] },
    stat_arb_leadlag: { title: "Famille · Arbitrage et lead-lag", body: [
      "Exploiter un décalage entre deux prix qui devraient bouger ensemble : un marché qui réagit avant l'autre, ou deux cotes incompatibles entre elles. L'avantage vient de la structure, pas d'une prévision de direction.",
      "Les écarts sont petits : le coût d'exécution (spread, frais) décide à lui seul de la rentabilité." ] },
    volatility_squeeze: { title: "Famille · Squeeze de volatilité", body: [
      "Repérer une compression de volatilité (bandes qui se resserrent, range qui se rétrécit) et se placer dans le sens de la détente qui suit.",
      "Les faux départs sont fréquents : la stratégie mise sur la taille du mouvement final, pas sur sa fréquence." ] },
    defensive_hedge: { title: "Famille · Couverture défensive", body: [
      "Prendre le contre-pied d'un positionnement encombré ou se protéger d'un stress de marché. Ces stratégies gagnent quand les autres perdent.",
      "Elles coûtent un peu en temps calme : leur rôle est de réduire le drawdown de l'ensemble, pas de maximiser le rendement." ] },
  },
};
