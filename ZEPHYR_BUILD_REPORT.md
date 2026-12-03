# Project Zephyr : arbitrage météo d'ensemble (ECMWF / GFS) et dimensionnement micro-bankroll

*Bilan de construction du 03/12/2026.*

Zephyr est une couche 100 % algorithmique, décorrélée de la finance. Elle vise les marchés Polymarket quotidiens « Highest temperature in [City] on [Date] ».

- Elle ne dépend de rien d'externe : JS pur, `fetch` natif et API Open-Meteo gratuite, sans clé.
- Elle ne fait aucun appel LLM.
- Elle ne touche pas au carnet principal : stratégies existantes, vote du panel et 6 places de D2 sont intacts.

## Résultat en bref

| Contrôle | Résultat |
|---|---|
| `node --check` (tout le dépôt) | ✅ |
| `node --test` | ✅ **273 / 273**, dont 18 nouveaux tests dans `test/paper/zephyr.test.mjs` |
| Dry-run `--no-net --no-llm --no-x` sur une copie fraîche de la branche `state` | ✅ sans erreur ; ligue Zephyr admise (2 stratégies en D2) ; carnet principal inchangé (équité 9 783,89 $) |
| Cycle de bout en bout, vraies prévisions Open-Meteo du 03/12 | ✅ Londres, 04/12 : ensemble de 122 membres, μ 10,9 °C ± 1,1 ; normale saisonnière 8,6 °C |
| Panneau web (aperçu local) | ✅ onglet « Zephyr (météo) », sélecteur 1 000 $ Réel / 10 000 $ Paper |

Détail de l'essai de bout en bout : les membres se répartissent ainsi :

- ECMWF : 51 membres, 11,2 °C ;
- GFS : 31 membres, 10,4 °C ;
- ICON : 40 membres, 10,8 °C.

Sur un carnet fictif, il produit un signal Zephyr-1 : NON « 10 °C » à 0,61 pour une probabilité de 0,75 (edge **+13,9 pts**). Le ticket vaut **15 $** à 1 000 $ et 54,90 $ à 10 000 $ (plafond de profondeur).

## Brique 1 · Collecteur et calibrateur (`lib/paper/weather_oracle.mjs`)

### Détection des marchés

- **Sources :**
  - événements Gamma des tags `weather` et `temperature`, lus par le runner GitHub Actions car Polymarket est bloqué depuis la France ;
  - catalogue relayé `pm_catalog.json` en complément. Au 03/12, ce catalogue (top 200 par volume) ne contient aucun marché météo.
- **Regroupement :** un groupe par (ville, date locale).
- **Tranches lues :**
  - `9°C or below` ;
  - `10°C` ;
  - `11-12°C` ;
  - `48-49°F` ;
  - `between 48-49°F` ;
  - `60°F or higher` ;
  - `≤ 10°C` et `≥ 13°C` ;
  - les températures négatives.
- **Libellé :** il vient de `groupItemTitle`, ou à défaut de la question.
- **Interprétation :** une tranche [lo, hi] porte sur la lecture entière de la station. Elle couvre donc [lo − 0,5 ; hi + 0,5[ dans l'unité du marché.
- **Jetons Oui / Non :** lus depuis `clobTokenIds`. Le meilleur ask Gamma sert de pré-filtre, puis le carnet CLOB est chargé (16 carnets au plus par cycle, plus les positions ouvertes).
- **Liquidité, catégorie météo seulement :**
  - plancher de **150 $** de profondeur à l'ask, comptée sur 10 points ;
  - ordre **≤ 10 %** du notionnel au meilleur prix.

### Stations

20 stations de résolution sont cartographiées :

- London City (EGLC) ;
- New York LaGuardia (KLGA, en °F) ;
- Paris-CDG (LFPG) ;
- Séoul-Incheon (RKSI) ;
- Chicago O'Hare (KORD) ;
- Miami (KMIA) ;
- Dallas Love Field (KDAL) ;
- Atlanta, Seattle, Los Angeles, Toronto, Buenos Aires, São Paulo, Ankara, Wellington, Tokyo, Hong Kong, Singapour, Munich et Madrid.

### Consensus multi-modèles

- **Ensemble (`ensemble-api.open-meteo.com`) :**
  - modèles : ECMWF IFS 0,25° (51 membres), NCEP GEFS 0,25° (31) et DWD ICON EPS (40) ;
  - T max de chaque membre sur la journée locale (`timezone=auto`) ;
  - poids : ECMWF 0,45, ICON 0,30, GFS 0,25.
- **Mélange de gaussiennes :**
  - noyau σk = √(0,7² + (0,35 × échéance)²) °C ;
  - P(tranche) est calculée exactement, avec conversion °C → °F ;
  - en test, la même tranche exprimée en °C et en °F donne la même probabilité.
- **Déterministe (`api.open-meteo.com/v1/forecast`) :**
  - affiche le consensus ECMWF + GFS ;
  - sert de distribution de secours si l'ensemble manque.
- **Normales saisonnières (`archive-api.open-meteo.com`) :**
  - 10 ans de T max, fenêtre de ± 7 jours ;
  - gardées 30 jours dans l'état.
- **Calibration par station (ajoutée pendant la validation) :**
  - **biais** : moyenne mobile de « observé − moyenne de l'ensemble à J−1 », rétrécie par n / (n + 3) ;
  - **dispersion** : si z² > 1, la distribution est élargie jusqu'à 2 ×.
  - Rodage : **aucun pari avant 3 observations**, taille ÷ 2 jusqu'à 10.
  - En live, l'observation est la T max relevée par Open-Meteo en `past_days`, faute de relevé de station gratuit.
- **Fenêtre de lecture :** jusqu'à 4 jours d'échéance. Le jour même, plus de lecture après 14 h locales.

## Brique 2 · Stratégies (`lib/paper/weather_strategies.mjs`)

| | Zephyr-1 · Ensemble Forecast Arbitrage | Zephyr-2 · Thermal Anomaly Mean-Reversion |
|---|---|---|
| Déclencheur | edge net = P météo − meilleur ask − frais **≥ 0,12**, cote dans **[0,08 ; 0,88]** ; côtés Oui et Non ; 2 paris par événement au plus | cotes à **\|z\| > 2,2** de la normale, ensemble revenu d'au moins 0,5 σ vers la normale, queue extrême sur-cotée d'au moins 5 pts → achat de la tranche centrale (mode de l'ensemble) sous-cotée d'au moins 6 pts |
| Taille | **¼ Kelly**, f* = (p − a) / (1 − a) | idem |

### Plafonds communs

- **10 % du meilleur niveau du carnet**, ce qui garantit zéro impact.
- Plafond par ticket : 4 % à 10 000 $, **1,5 % à 1 000 $**.
- Exposition totale : 20 % à 10 000 $, 8 % à 1 000 $.
- Par événement : 4 % à 10 000 $, 3 % à 1 000 $.
- Minimum : 5 $ et 5 parts, ou le `min_order_size` du carnet.

### Garde-fous

- **Anti-slippage :** le prix moyen d'exécution, calculé en remontant le carnet, ne doit pas dépasser le meilleur ask de plus de 0,5 point.
- **Disjoncteur :**
  - taille ÷ 2 dès 4 % de drawdown ;
  - pause de 3 jours à 6 % ;
  - puis taille ÷ 4 tant que le drawdown ne repasse pas sous 4 %.

### Ligue Zephyr

Elle est parallèle aux 6 places de D2, qu'elle n'occupe pas.

- **D1 :**
  - labo Monte Carlo, jugé par le verdict officiel `league_engine.d1Verdict` ;
  - puis un **protocole 35 graines météo** : mêmes jeux et mêmes seuils que `synthetic_market.PROTOCOL_35`, que je n'ai pas modifié.
- **D2 :**
  - deux carnets virtuels par stratégie, **10 000 $** (Paper) et **1 000 $** (échelle réelle) ;
  - paris tenus jusqu'à la résolution, réglés par le CLOB, ou après 72 h par la lecture Open-Meteo ;
  - promotion et relégation aux seuils officiels `LEAGUE.d2` (drawdown au profil Polymarket, 20 %).
- **D3 :** champion météo, avec le coupe-circuit `LEAGUE.d3`.

### Le labo Monte Carlo

- **Vérité :** normale saisonnière plus une anomalie AR(1), avec des épisodes de blocage de ± 2,5 σ.
- **Erreurs des modèles :**
  - ECMWF 1,2 °C, ICON 1,5, GFS 1,7 ;
  - **corrélées** (ρ 0,6) ;
  - membres sous-dispersés (0,6 × l'erreur).
- **Foule simulée :**
  - centrée sur ECMWF + GFS déterministes ;
  - σ 1,15 °C ;
  - biais de persistance de 8 % à 45 % pendant les épisodes ;
  - bruit de cote 1,5 pt, spread de 1 à 4 pts ;
  - profondeur de 150 à 2 500 $.
- **5 scénarios :** base, biais chaud des modèles (+1,5 °C), sous-dispersion sévère, foule efficiente, carnets minces.
- Le labo appelle les **mêmes fonctions** que le live : signal, taille, calibration, règlement.

| Échelle 10 000 $ | Labo D1 (5 graines × 5 scénarios) | Protocole 35 (PF poolé hors Labo · DD max · survie) | Verdict |
|---|---|---|---|
| Zephyr-1 | 11 095 trades · PF 2,65 · DD médian 2,7 % · survie 100 % | **2,50 · 9,1 % · 100 %** (66 736 trades) | ✅ D2 |
| Zephyr-2 | 43 trades · PF 11,3 · survie 100 % | **4,37 · 2,9 % · 100 %** (255 trades) | ✅ D2 |

**Échelle 1 000 $** (10 graines neuves × 5 scénarios, pire drawdown) :

- Zephyr-1 : 10,2 % ;
- Zephyr-2 : 6,2 %.

### Étapes de la validation

Le labo a fait évoluer la conception, et le rapport doit le dire honnêtement.

1. Avec une foule naïve, Zephyr-1 gagnait +82 % en 150 jours, ce qui n'était pas crédible. J'ai rendu la foule plus réaliste.
2. Le scénario « biais chaud » perdait jusqu'à 16–20 % : un vrai risque de modèle. J'ai ajouté la calibration du biais. J'avais d'abord une erreur de signe, corrigée et couverte par un test.
3. Avec des erreurs de modèles indépendantes, la moyenne d'ensemble paraissait trop fiable. Je les ai corrélées.
4. Le disjoncteur réduisait la fraction de Kelly alors que c'est la profondeur qui fixait la taille. Il est sans effet tant qu'il ne s'applique pas à la taille finale. Corrigé.
5. À 1 000 $, des tickets de 40 $ (4 %) donnaient des drawdowns de 35 à 48 %. D'où le plafond de **1,5 % par ticket**, soit environ 15 $.

## Brique 3 · Micro-bankroll et panneau UI

### Onglet « Zephyr (météo) »

Fichiers : `public/zephyr_core.js` (modèle pur, testé sous Node) et `public/zephyr.js`.

- **Sélecteur d'échelle :** 1 000 $ Réel ou 10 000 $ Paper.
- **Tableau des signaux :** pari, stratégie, P météo, ask, **edge (+pts)**, profondeur, **ticket à l'échelle choisie** et plafond déterminant.
- **Marchés détectés :** station, échéance, ensemble μ ± σ par modèle, **consensus ECMWF + GFS**, normale, z des cotes et de l'ensemble. Pour chaque tranche : cote, P météo, edge et profondeur.
- **Ligue Zephyr :** équité, trades, PF, drawdown et positions à l'échelle choisie ; résumé du labo et du protocole 35.

### Intégration

- `scripts/paper.mjs` : bloc Zephyr dans le cycle horaire, jamais bloquant. Il écrit :
  - `zephyr.json`, publié et ajouté à `PUBLIC_PAPER_FILES` ;
  - `zephyr_state.json`, non publié : carnets, normales, calibration.
- Le résumé du cycle gagne une section `zephyr`.
- `public/core.js`, `index.html` et `scripts/snapshot.mjs` enregistrent l'onglet.

## Points d'attention

1. **Les PF du labo sont optimistes.**
   - Dans le labo, la foule n'apprend jamais (scénario « biais chaud » : +2 480 % à 1 000 $). Les chiffres ci-dessus sont des bornes hautes conditionnelles au modèle de foule.
   - Le vrai juge est la D2 live : promotion à 15 trades clos, PSR ≥ 0,75 et PF ≥ 1,30.
2. **Rodage :** aucune station ne pariera pendant environ 3 jours après le déploiement (3 observations de calibration). Taille ÷ 2 jusqu'au 10ᵉ jour.
3. **Observation de calibration :** c'est la T max Open-Meteo (moyenne des modèles en `past_days`), pas le relevé Wunderground de la station de résolution. Le biais maille / station n'est donc pas entièrement capté.
4. **Tags Gamma `weather` et `temperature` :** je n'ai pas pu les vérifier depuis la France. Si le premier cycle du runner remonte `groups: 0` dans la section `zephyr` du résumé, il faudra ajuster `WEATHER_TAGS`.
5. **Frais :** `feeRate` vaut 0, en supposant les marchés météo sans frais taker. Le paramètre est prêt si Polymarket en introduit.
6. **Premier cycle :** l'admission D1 lance le labo complet, soit environ 20 s une seule fois. L'état est ensuite persisté.
7. **Choix volontaire :** les signaux Zephyr n'entrent **pas** dans le dossier soumis au vote LLM du carnet principal. Ils sont exécutés de façon déterministe dans leurs propres carnets, ce qui respecte « zéro appel LLM » et « aucune modification destructive ».
