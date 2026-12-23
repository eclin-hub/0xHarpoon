# Le prix de sortie des stops et objectifs officiels était-il négociable ? (23/12/2026)

Lecture seule : carnets publiés des ligues (relevé du 23/12, 18 h 10 UTC) contre bougies publiques Hyperliquid. Aucune règle,
aucun carnet ni aucun journal modifié. Perps seulement ; Polymarket n'est pas couvert.

Le moteur officiel voit un stop franchi à l'heure du cycle, puis inscrit le niveau du stop. L'audit compare ce niveau au premier
prix négociable après la détection (ouverture de la bougie suivante, 5 min au plus).

| 17 jours, bougies de 5 min | Stops | Objectifs |
|---|---|---|
| Sorties contrôlées (événements distincts) | 89 (85) | 69 (66) |
| Écart moyen, intervalle à 95 % par jours entiers | **+45 pb** [+27 ; +62] | **−25 pb** [−33 ; −16] |
| Médiane | +20 pb | −18 pb |
| Pire cas | +388 pb | +52 pb |
| Effet sur le PnL inscrit | trop favorable de 566 $ | trop défavorable de 237 $ |
| PnL inscrit de ces sorties | −2 473 $ | +2 604 $ |
| Niveau réellement touché pendant la détention | 85 sur 85 | 66 sur 66 |

Un écart positif veut dire que le prix inscrit est meilleur que le marché. Sur 3,4 jours en bougies d'une minute, même sens :
+34 pb [+9 ; +44] pour 33 stops, −24 pb [−39 ; −19] pour 25 objectifs.

## Lecture

- Sans ordre déposé sur la bourse, les sorties officielles sont trop favorables d'environ **329 $ net** sur 158 sorties. C'est le
  défaut « stop après un gap », mesuré sur des trades réels du simulateur et non plus sur une fixture.
- Avec un ordre stop déposé dès l'entrée, le niveau devient défendable : il a toujours été touché, 16 min avant la détection en
  médiane. Le vrai remède est là, ou dans une détection plus fréquente.
- La cohorte v2 sort les stops au prix observé et les objectifs au niveau : prudente des deux côtés.

## Limites

- Quatre sorties sans bougie (`xyz:CL`) : inconnues, pas comptées à zéro. Sorties de plus de 17 jours non contrôlées en 5 min.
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
82 stops sur 17 jours et 63 objectifs sur 16 jours, exécutés sous toutes les cadences ; 6 et 4 événements exclus.

| Cadence | Perte au-delà du stop | Écart à l'actuelle, 95 % | Gain au-delà de l'objectif | Net sur la période |
|---|---|---|---|---|
| 60 min | 88 pb | +35 [−12 ; +69] | 62 pb | −428 $ |
| 30 min | 74 pb | +21 [+5 ; +39] | 48 pb | −365 $ |
| 15 min | 58 pb | +4 [−14 ; +19] | 33 pb | −326 $ |
| **Actuelle** | 53 pb | référence | 42 pb | −196 $ |
| 10 min | 40 pb | −13 [−40 ; +4] | 33 pb | −184 $ |
| 5 min | 32 pb | −21 [−42 ; −7] | 28 pb | −130 $ |
| **Ordre déposé** | 0,3 pb | −53 [−77 ; −36] | 0 pb | −2 $ |

- Relever toutes les 5 min réduit la perte sur stop de 40 %, mais réduit aussi le gain sur objectif : 66 $ de mieux en 17 jours.
- Un ordre déposé sur la bourse supprime presque tout l'écart. Le prix inscrit par les ligues est donc juste **si** l'on simule un
  ordre déposé, et trop favorable **si** l'on simule un ordre au marché envoyé par le cycle. C'est une convention à déclarer.
- La cohorte v2 simule le second cas. Elle reste prudente ; rien n'y est changé.

Limites : six comparaisons par type de sortie, sans correction, à lire comme descriptif ; seules les sorties déjà constatées sont
rejouées, donc pas les stops touchés puis oubliés entre deux relevés (les ligues n'enregistrent pas le niveau du stop, la cohorte
v2 oui) ; profondeur du carnet et délai d'envoi ignorés.
