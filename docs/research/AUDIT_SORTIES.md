# Le prix de sortie des stops et objectifs officiels était-il négociable ? (23/12/2026)

Lecture seule : carnets publiés des ligues (relevé du 23/12, 18 h 10 UTC) contre bougies publiques Hyperliquid. Aucune règle,
aucun carnet ni aucun journal modifié. Perps seulement ; Polymarket n'est pas couvert.

Le moteur officiel voit un stop franchi à l'heure du cycle, puis inscrit le niveau du stop. L'audit compare ce niveau au premier
prix négociable après la détection (ouverture de la bougie suivante, 5 min au plus).

| 17 jours, bougies de 5 min | Stops | Objectifs |
|---|---|---|
| Sorties contrôlées (événements distincts) | 92 (88) | 70 (67) |
| Écart moyen, intervalle à 95 % par jours entiers | **+43 pb** [+26 ; +60] | **−25 pb** [−33 ; −16] |
| Médiane | +20 pb | −19 pb |
| Pire cas | +388 pb | +52 pb |
| Effet sur le PnL inscrit | trop favorable de 574 $ | trop défavorable de 240 $ |
| PnL inscrit de ces sorties | −2 501 $ | +2 630 $ |
| Niveau réellement touché pendant la détention | 85 prouvés, 3 inconnus | 66 prouvés, 1 inconnu |

Un écart positif veut dire que le prix inscrit est meilleur que le marché. Sur 3,4 jours en bougies d'une minute, même sens :
+33 pb [+9 ; +42] pour 33 stops, −22 pb [−39 ; −18] pour 24 objectifs.

Chiffres refaits après la contre-expertise de f46ad73 : une bougie à cheval sur l'entrée ou sur la détection ne prouve plus un
contact, et les trades d'un même événement sont moyennés au lieu de garder la dernière ligne lue. Les conclusions tiennent.

## Lecture

- Sans ordre déposé sur la bourse, les sorties officielles sont trop favorables d'environ **334 $ net** sur 162 sorties. C'est le
  défaut « stop après un gap », mesuré sur des trades réels du simulateur et non plus sur une fixture.
- Avec un ordre stop déposé dès l'entrée, le niveau devient défendable : aucun cas « jamais touché », premier contact prouvé 20 min avant la
  détection en médiane. Le vrai remède est là, ou dans une détection plus fréquente.
- La cohorte v2 sort les stops au prix observé et les objectifs au niveau : prudente des deux côtés.

## Limites

- Sorties de plus de 17 jours non contrôlées en 5 min.
- Glissement supposé identique dans les deux cas (3 pb) ; profondeur du carnet non prise en compte.
- Les trades se ressemblent d'une stratégie à l'autre : l'intervalle rééchantillonne des jours, il n'y en a que 17.
- Ne dit rien d'un avantage de marché ; ne justifie ni promotion ni relégation.

```sh
node scripts/research_stop_fill.mjs --leagues=<copie de leagues.json>   # environ 20 s, sans clé ; la fenêtre glisse avec la date
node --test test/stop_fill.test.mjs
```

## Relever plus souvent suffirait-il ? (`review/stop-cadence`)

Mêmes sorties, rejouées sur les bougies de 5 min à d'autres minutes de l'heure : exécution au premier relevé où le prix a franchi le
niveau. Cadences fixées avant de lire les résultats. « Actuelle » = cycle à :10, ticks à :35, :45 et :55. Comparaison appariée :
79 stops sur 17 jours et 62 objectifs sur 16 jours, exécutés sous toutes les cadences ; 9 et 5 événements exclus.

| Cadence | Perte au-delà du stop | Écart à l'actuelle, 95 % | Gain au-delà de l'objectif | Net sur la période |
|---|---|---|---|---|
| 60 min | 88 pb | +36 [−12 ; +71] | 62 pb | −423 $ |
| 30 min | 75 pb | +23 [+6 ; +40] | 48 pb | −338 $ |
| 15 min | 57 pb | +5 [−14 ; +20] | 30 pb | −338 $ |
| **Actuelle** | 52 pb | référence | 39 pb | −212 $ |
| 10 min | 39 pb | −13 [−41 ; +5] | 33 pb | −172 $ |
| 5 min | 31 pb | −21 [−43 ; −6] | 28 pb | −123 $ |
| **Ordre déposé** | 0,3 pb | −52 [−77 ; −36] | 0 pb | −2 $ |

- Relever toutes les 5 min réduit la perte sur stop de 40 %, mais réduit aussi le gain sur objectif : 89 $ de mieux en 17 jours.
- Un ordre déposé sur la bourse supprime presque tout l'écart. Le prix inscrit par les ligues est donc juste **si** l'on simule un
  ordre déposé, et trop favorable **si** l'on simule un ordre au marché envoyé par le cycle. C'est une convention à déclarer.
- **Décision du 23/12** : la cohorte v2 garde l'ordre au marché simulé, le cas prudent. Rien n'y est changé.

Limites : six comparaisons par type de sortie, sans correction, à lire comme descriptif ; seules les sorties déjà constatées sont
rejouées, donc pas les stops touchés puis oubliés entre deux relevés (les ligues n'enregistrent pas le niveau du stop, la cohorte
v2 oui) ; profondeur du carnet et délai d'envoi ignorés.
