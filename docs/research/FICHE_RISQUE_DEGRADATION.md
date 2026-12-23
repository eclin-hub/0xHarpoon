# Fiche technique : taille, risque et dégradation après déploiement (23/12/2026)

But : dire ce qui est déjà contrôlé, ce qui manque et comment le mesurer. Aucune stratégie, aucune règle changée, aucun ordre réel.
Rien ici n'est encore codé, sauf ce qui porte un nom de fichier.

## 1. Taille : ce qui existe

Ligues et cohorte séparée (`lib/paper/blueprint_eval.mjs`, `SIM`), sur 10 000 $ virtuels :

| Contrôle | Valeur |
|---|---|
| Risque au stop | 1 % de l'équité, divisé par la distance au stop |
| Plafond par position | 15 % du capital ; 10 % pour Polymarket |
| Plafond par thème (BTC, Fed, pétrole…) | 25 % |
| Exposition brute | 60 % |
| Positions ouvertes | 4 au plus, 3 du même sens par classe |
| Spread Polymarket | ouverture refusée au-delà de 4 points |

La force du signal ne change pas la taille : elle décide seulement d'entrer. Deux choses la changent encore : la distance au stop, fixée par la stratégie, et la porte spectrale (× 0,3 à × 1).

## 2. Taille : ce qui manque

| Manque | Conséquence | Contrôle proposé |
|---|---|---|
| Aucune limite liée au volume ou à la profondeur dans les ligues | 1 500 $ sont supposés exécutables partout | Refuser au-delà de 0,2 % du volume quotidien, seuil déjà utilisé par `capacity_scan.mjs` ; carnet observé pour Polymarket |
| Glissement perp fixe, 3 points de base par côté | Coût sous-estimé sur les actifs minces | Prix d'impact déjà collecté dans `perp_micro_tape.json` |

**Isoler l'effet de la taille.** Garder les mêmes entrées et sorties et recalculer avec 1 000 $ par trade : `Σ pnl_i × 1000 / (qty_i × entrée_i)`. Calculé dans `cohort_scores.json` (`fixedSize`) pour la cohorte séparée, qui journalise `qty` ; descriptif, sans effet sur les verdicts. Si le résultat n'est positif qu'avec la taille d'origine, le gain vient de la taille, pas du signal.

## 3. Témoin simple

Chaque compte se compare à deux témoins, fixés avant la première observation :

1. **Ne rien faire** : 0 $, coûts nuls.
2. **Mêmes entrées, décalées toutes ensemble dans le temps** (`lib/paper/timing_witness.mjs`), avec le même stop, le même objectif et la même durée maximale rejoués. Tous les décalages horaires d'au moins 48 h sont essayés. Des entrées tirées une par une auraient effacé les corrélations entre actifs.

Un gain qui ne dépasse pas 95 % des décalages n'est pas attribué au signal, même s'il est positif. Ce seuil s'ajoute aux critères actuels, il n'en remplace aucun. Il faut 30 trades et 200 décalages, soit environ 12 jours.

Calibrage sur des mondes synthétiques, 1 500 par ligne, seuil de 5 %, graines jamais utilisées pour la mise au point :

| Monde | Part déclarée significative |
|---|---|
| Sans signal, actifs corrélés à 0,8 | 3,9 % |
| Sans signal, actifs indépendants | 4,2 % |
| Sans signal, tendance commune | 4,1 % |
| Sans signal, stop serré et objectif large | 4,0 % |
| Sans signal, stop large et objectif serré | 4,5 % |
| Signal de 0,1 écart-type par heure | 78,7 % |

Erreur type sans signal : 0,6 point. Deux versions ont été rejetées avant : l'une ne détectait presque rien sur une période courte, l'autre donnait 6,4 % pour 4 % annoncés. Reproduire : `node scripts/research_witness_calibration.mjs 1500`. Le témoin juge le moment d'entrée seulement, pas les sorties au signal contraire.

## 4. Dégradation après publication

Date de publication : ouverture de la cohorte, inscrite dans la ligne `cohort` du journal avec l'empreinte des règles. Une règle modifiée ouvre une nouvelle cohorte.

| Mesure | Calcul | Lecture |
|---|---|---|
| Niveau | gain net moyen par trade et intervalle valable à tout instant (`verdict.mjs`) | seul test de décision |
| Coûts doublés | même calcul, frais et exécution × 2 (`cohort_ledger.mjs`) | doit rester positif |
| Pente | moyenne des 30 derniers trades moins moyenne des précédents | descriptif, aucune action |
| Coût réalisé | coût aux spreads observés moins coût supposé (`spread.gapUsd`) | alerte si l'écart dure 30 trades |
| Couverture | relevés frais / cycles | sous 80 %, performance non interprétable |

Les seuils de 30 trades et 80 % sont des propositions, à figer avant tout calcul. Le labo D1 est synthétique : un écart D1 → D2 mélange dégradation et défaut du simulateur, il ne mesure donc pas la dégradation à lui seul.

**Ce que l'on peut détecter.** Demi-largeur de l'intervalle à tout instant, en points de base par trade :

| Écart-type par trade | α | 30 trades | 100 | 300 | 1 000 |
|---|---|---|---|---|---|
| 100 | 0,05 | 71 | 35 | 20 | 11 |
| 100 | 0,05 / 12 | 102 | 43 | 24 | 14 |
| 250 | 0,05 | 177 | 87 | 51 | 29 |
| 250 | 0,05 / 12 | 256 | 109 | 61 | 34 |

Avec 12 comptes et un écart-type de 100, un gain de 20 points de base demande donc plus de 300 trades. Une baisse de performance sur 30 trades ne prouve presque jamais une dégradation.

## 5. Flux d'ordres et options : conditions d'entrée

Une donnée n'entre dans un test que si elle porte trois heures : événement, publication par la source, réception ici. Une donnée relue plus tard garde sa première réception. Une révision s'ajoute, elle n'écrase pas. Sans historique daté de cette façon, la collecte est prospective et aucun backtest n'est fait.

## 6. Ordre de travail

1. Fait : `qty` et résultat à taille constante. Fait aussi : demi-spreads observés à l'entrée et à la sortie, et écart avec le coût supposé (`spread` dans `cohort_scores.json`). Non observé : `null`, compté dans `unknown`.
2. Fait : témoin temporel calibré, branché au bilan de la cohorte (`timing`, avec `pAdj` corrigé du nombre de comptes). Descriptif. Les séries gardent 30 jours environ : les trades plus anciens sont comptés dans `skipped`.
3. Couverture et pente dans `cohort_scores.json`, sans effet sur les ligues.

Inspiration : la page publique whop.com/theinstitutionalprotocol cite dimensionnement, robustesse, déploiement, flux d'ordres et options. Aucun contenu repris, aucun achat. Le site theinstitutionalprotocol.com n'a livré que son titre.
