# Ce qu'un an de collecte peut prouver

**Seulement un avantage exceptionnel : un ratio de Sharpe annuel d'environ 5.** La limite vient de l'exigence du test, pas du choix de
l'actif ou du signal. Elle explique les trois études de puissance : consensus, financement, et paris croisés ci-dessous.

| Sharpe annuel net réel | 1 | 1,5 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Hypothèse n° 1 (alpha 2,5 %, lecture à tout instant), jours | 8 773 | 3 739 | 2 042 | 872 | 479 | 302 |
| Rang 2 (alpha 0,83 %, lecture à tout instant), jours | 9 786 | 4 193 | 2 300 | 989 | 546 | 346 |
| Une seule lecture, date fixée d'avance, une seule hypothèse, alpha 5 %, jours | 2 257 | 1 003 | 564 | 251 | — | — |

80 % de chances de conclure, jours indépendants, avantage constant. Un Sharpe net de 2 est déjà rare ; il demande plus de cinq ans avec la
règle actuelle, et un an et demi avec la règle la moins exigeante. **Une collecte courte peut réfuter ou écarter, pas certifier.**

## Paris indépendants des perps liquides

180 jours clos au 22/12/2026, bougies publiques, panier équipondéré des autres actifs retiré. Aucun signal ni rendement de stratégie calculé.

| Perps les plus échangés | 10 | 20 | 39 |
|---|---|---|---|
| Paris effectifs, marché compris | 2,7 | 3,4 | 3,9 |
| Paris effectifs, marché retiré | 5,9 | 11,7 | 25,1 |
| Première / seconde moitié de la période | 6,7 / 5,1 | 14,0 / 9,4 | 28,4 / 19,7 |
| Paris gagnants visibles en un an, coûts ×1 / ×2 | 57,2 / 57,7 % | 55,2 / 55,8 % | 53,8 / 54,5 % |

- Retirer le marché multiplie les paris par six. Ils ont baissé de 30 % dans la seconde moitié : le chiffre n'est pas stable.
- **Le seuil fixé d'avance était 30 ; la mesure donne 25. L'hypothèse transversale n'est pas ouverte.** Les 53,8 à 54,5 % semblent
  modestes, mais sur 25 paris par jour ils équivalent à un Sharpe de 4,8 : le même mur.

## Décision à prendre, avant tout résultat

1. **Garder la règle** et accepter que la collecte serve surtout à écarter des idées. C'est le choix en vigueur.
2. **Fixer une lecture unique** à une date écrite d'avance pour une future hypothèse : moins exigeant, toujours honnête, mais au moins un
   an et demi pour un Sharpe de 2. L'hypothèse n° 1 est scellée et ne changerait pas.

Baisser le seuil après avoir vu des résultats est exclu.

## Limites

Perps cotés aujourd'hui seulement (les disparus manquent) ; volume et demi-écart relevés une fois, le 23/12 ; rotation supposée de 50 % par
jour ; un historique incomplet écarté. Le nombre effectif de paris vaut N² divisé par la somme des corrélations au carré, corrigée du bruit.

```sh
node scripts/research_breadth.mjs   # quelques secondes, lecture seule, n'écrit rien
node --test test/breadth.test.mjs test/sharpe_visible.test.mjs
```
