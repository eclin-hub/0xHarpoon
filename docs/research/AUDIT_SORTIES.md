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
