# B3 : cryptos moins échangées, avec le positionnement

Question : avec des données de positionnement, un agent Claude classe-t-il des cryptos moins échangées mieux qu'une simple hausse de 7 jours ?

**Réponse : non. Les quatre comptes d'agent sont rejetés sur la période de développement. La période réservée n'a été ni téléchargée ni lue.**

Protocole : `backtest_b3.json`, poussé (`8c6f7ca`) avant le calcul des comptes et avant le premier appel.

## Pourquoi pas les semi-conducteurs

Il fallait la composition historique du secteur, les sociétés sorties, les dividendes et le coût d'emprunt des titres. Sondages du 24/12/2026, sans rien contourner :

| Source | Résultat |
|---|---|
| Stooq | vérification par navigateur exigée |
| Yahoo | robots interdits (`robots.txt`) |
| SEC | réponse 403 |
| iShares (SOXX) | page web au lieu des compositions datées |
| VanEck (SMH) | redirection, pas de fichier |
| Nasdaq | pas de réponse |
| FINRA | positions vendeuses disponibles, pas le coût d'emprunt |

Conclusion : irréalisable aujourd'hui avec des sources gratuites et autorisées. Rien n'a été estimé à la place.

## Données retenues

Archive publique Binance. Chaque semaine, les contrats classés 41 à 60 par volume, retirés compris, sans aucun contrat de la cohorte de B2 : 162 contrats différents, 86 semaines (02/2023 → 10/2024). Positionnement et carnet présents pour les 1 720 couples contrat-semaine. Profondeur médiane à 1 % du prix : 290 000 $. Demi-écart mesuré sur 24 relevés : 2,3 pb en moyenne ; 3 pb retenus, plus 5 pb de frais et la part de carnet consommée.

## Résultats, développement

10 000 $ par compte, 60 % engagés, douze positions de 5 % pour les classements. Net, écart et perte maximale en % ou points, frais en $.

| Compte | Net | Écart liquidités | Perte max | Frais | Financement | Échanges (x capital) | Bêta réalisé | Contre hausse 7 j | p hasard | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| Liquidités | 9,24 | 0 | 0 | 0 | 0 | 0 | | | | repère |
| BTC 60 % | 82,94 | 73,71 | 16,72 | 20 | 1 456 | 2 | 0,60 | | | repère |
| Panier 60 % des vingt | 5,48 | -3,76 | 45,27 | 283 | 1 234 | 33 | 0,68 | | | repère |
| Hausse 7 j, dollar | -11,17 | -20,41 | 22,61 | 671 | -363 | 84 | -0,11 | | | repère |
| Hausse 7 j, bêta | -10,74 | -19,97 | 22,36 | 670 | -366 | 84 | -0,11 | | | repère |
| Sonnet 5.6, dollar | -10,33 | -19,56 | 17,17 | 630 | -327 | 78 | -0,09 | 0,84 | 0,66 | **rejeté** |
| Sonnet 5.6, bêta | -10,58 | -19,81 | 17,27 | 624 | -314 | 78 | -0,09 | 0,16 | 0,66 | **rejeté** |
| Haiku 5.5, dollar | -22,25 | -31,49 | 26,34 | 613 | 202 | 83 | -0,07 | -11,08 | 0,89 | **rejeté** |
| Haiku 5.5, bêta | -21,34 | -30,58 | 25,69 | 613 | 195 | 83 | -0,05 | -10,61 | 0,88 | **rejeté** |

## Causes

1. **Aucune prévision.** Brier 0,2525 (Sonnet) et 0,2509 (Haiku) pour 0,25 sans avis. Sens juste : 50,1 % et 49,9 %. Une fois retirée la hausse de 7 jours, la corrélation est nulle (0,0003 et -0,0013).
2. **Sonnet suit encore la hausse récente** (lien de 0,59 avec la hausse de 7 jours), et elle a perdu sur cette période : corrélation de -0,052, t = -1,95. Les colonnes de positionnement ont compté dans ses avis (lien de -0,50 avec le rapport des comptes acheteurs) sans les améliorer.
3. **D'où viennent les 20 points de retard de Sonnet**, en gros : 8 de mauvais choix de contrats, 6 de frais, 5 à 6 d'intérêts non touchés sur les 60 % engagés ; le financement en rend 3. Le reste vient de la composition des gains et pertes.
4. **La neutralité au marché change très peu** (0,2 à 0,9 point). Les bêtas estimés à l'avance étaient déjà proches ; le bêta réalisé reste légèrement négatif, donc la neutralité est approchée.

## Limites

- Seul un avantage d'environ 50 points serait visible huit fois sur dix.
- Le modèle a pu voir ces années à l'entraînement. Cela l'aurait aidé, et il échoue.
- Une seule consigne essayée. La changer maintenant et recommencer sur ces mêmes semaines serait un réglage après coup.
- Marge et liquidation non simulées. X et actualités absents : non mesurés, pas neutres.

## Suite

La période 10/2024 → 05/2026 de cet univers reste intacte pour une autre hypothèse, sous un nouvel identifiant. Bilan des trois essais B1, B2 et B3 : demander à un modèle de prévoir à partir de tableaux de prix résumés n'a rien donné de prouvé, quels que soient l'actif, l'horizon, la taille ou la consigne essayés.

## Refaire le calcul

`node scripts/research_b3_data.mjs dev`, puis `node scripts/research_b3.mjs`. 30 appels réels, 321 140 jetons. Preuves dans `backtest_b3_result.json`.
