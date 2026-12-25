# B4 : classement résiduel, règles fixes

Question : la hausse qu'un actif ne doit pas à son marché prévoit-elle mieux la semaine suivante que sa hausse brute ?

**Réponse : non prouvé.** Un seul des six signaux a passé la première étape, R28 en crypto. En confirmation il gagne 9,5 % par an après frais, mais p = 0,31 et sa corrélation de rang est négative. Sur les secteurs américains, aucun n'est admis et la confirmation est restée fermée. Aucun appel à un modèle, rien n'est promu.

Plan : `backtest_b4.json`, poussé (`628790b`) avant tout calcul. Choix de R28 figé (`549010d`) avant le téléchargement de C2.

Sources : [Blitz, Huij et Martens 2011](https://repub.eur.nl/pub/22252/), [Moskowitz et Grinblatt 1999](https://doi.org/10.1111/0022-1082.00146), Medhat et Schmeling 2022. L'article de Blitz et al. forme le signal sur 12 mois moins le dernier : 7 et 28 jours sont une hypothèse nouvelle, pas une réplication.

## Données jamais utilisées auparavant

| Panel | Actifs | Dates | Facteurs retirés, fenêtre passée |
|---|---|---|---|
| C1, première étape | 30 cryptos les plus échangées hors cohorte B2, retirées comprises | 03/2021 → 12/2022 | BTC et panier, 90 jours |
| C2, confirmation | 30 de la cohorte B2, sans BTC ni ETH | 10/2024 → 05/2026 | idem |
| E1, première étape | 49 secteurs américains (Kenneth French, CRSP) | 1970 → 2009 | marché, taille, valeur, 756 séances |
| E2, confirmation | idem | 2010 → 05/2026 | **jamais ouverte** |

Il n'existe pas d'étiquette de secteur datée pour les cryptos : le panier en tient lieu. Les réserves de B2, B3 et A1 n'ont pas été touchées.

## Résultats

60 % engagés, 6 achats et 6 ventes en crypto, 10 et 10 sur les secteurs. Gains annuels en %, après frais et financement, au-delà d'un placement sans risque. R : résiduel normalisé. L : résiduel, suivi si l'actif s'échange plus que d'habitude, inversé sinon. M : hausse brute. V : hausse brute rapportée à sa volatilité (la mesure « v7 » vue par les agents de B2 et B3).

| Panel | Signal | Net par an | Perte max | t | p | p corrigé | Corrélation de rang (t) | Écart au brut, même risque (t) | Frais doublés | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| C1 | R7 | 5,9 | 22,7 | 0,47 | 0,32 | 0,64 | -0,037 (-1,7) | 1,05 | 1,0 | non prouvé |
| C1 | **R28** | **32,5** | 14,6 | 2,03 | 0,021 | 0,086 | 0,023 (1,2) | 0,68 | 29,4 | **admis en confirmation** |
| C1 | L7 | -28,7 | 46,6 | -2,23 | 0,99 | 0,99 | -0,045 (-2,6) | -1,92 | -33,8 | rejeté |
| C1 | L28 | 24,9 | 12,3 | 1,77 | 0,039 | 0,12 | -0,004 (-0,2) | 0,33 | 20,9 | non prouvé |
| C1 | témoins M7, V7 | -3,8 et 7,0 | 31,9 et 22,1 | -0,29 et 0,51 | | | -0,043 et -0,038 | | | |
| C1 | témoins M28, V28 | 26,1 et 33,4 | 27,2 et 18,5 | 1,45 et 1,94 | | | -0,021 et -0,017 | | | |
| **C2** | **R28** | **9,5** | 17,7 | 0,51 | 0,31 | 0,31 | **-0,045 (-1,7)** | 0,49 | 6,4 | **non prouvé** |
| C2 | témoins M28, V28 | 5,3 et 2,3 | 20,7 et 23,6 | 0,27 et 0,12 | | | -0,033 et -0,047 | | | |
| E1 | R7 | -2,4 | 63,6 | -5,39 | 1 | 1 | 0,006 (1,4) | 0,15 | -4,8 | rejeté |
| E1 | R28 | 0,5 | 27,1 | 0,97 | 0,17 | 0,33 | 0,026 (5,4) | -1,98 | -0,7 | non prouvé |
| E1 | témoin M28 | 1,6 | 23,9 | 2,46 | | | 0,037 (6,8) | | 0,4 | |

**Témoin positif.** Sur les secteurs, le momentum de la littérature (12 mois moins le dernier) ressort bien avant frais : 3,0 % par an, t 3,8 en brut ; 1,7 %, t 3,2 en résiduel. Le calcul sait donc trouver un effet qui existe.

## Causes

1. **Retirer les facteurs n'ajoute rien de net.** À même risque, R28 ne se distingue pas du brut en crypto (t 0,7 puis 0,5) et fait moins bien sur les secteurs (t -2,0).
2. **R28 est surtout du momentum brut.** Son bêta au portefeuille de hausse brute est de 0,81 puis 0,76 (t 12 et 15). Ce qui reste n'est pas significatif : t 1,0 puis 0,7.
3. **Un gain sans classement.** En C2, R28 gagne alors que son classement va dans le mauvais sens : le gain vient de quelques positions extrêmes, pas d'une prévision générale.
4. **À 7 jours, rien.** Les frais dévorent le signal sur les secteurs, qui ne rapporte rien même avant frais.
5. **La condition de volume échoue** à 7 jours (-28,7 % par an) et n'apporte rien à 28.

L'exposition au marché est faible : bêta à BTC entre -0,07 et 0,08 pour les signaux résiduels.

## Limites

- C1 et C2 font 94 et 85 semaines : seul un avantage fort y serait visible.
- Univers de C1 et C2 différents : un signal peut vivre dans l'un et pas dans l'autre.
- Coût crypto de 10 pb par côté supposé. Secteurs : portefeuilles théoriques, 5 pb supposés, coût d'emprunt inconnu.
- M28 et V28 sont positifs en C1, mais ce sont des témoins : les retenir maintenant serait un choix après coup.

## Suite

Pas de variante de R28. Aucun appel au modèle sur ce signal, comme prévu au plan. Le travail agentique passe à une information vraiment nouvelle : B5, titres de presse horodatés.
