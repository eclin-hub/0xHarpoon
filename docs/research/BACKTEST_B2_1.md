# B2.1 : que change la construction du portefeuille ?

Diagnostic descriptif sur les réponses de B2, sans nouvel appel. Plan : `backtest_b2_1.json`, poussé (`97689a0`) avant le calcul, mais après lecture de B2.

**Réponse : aucune des 18 cases d'agent n'est significative après correction. Aucune construction n'est retenue.** La validation de B2 est consommée : choisir ici la meilleure case serait choisir après coup.

60 % du capital engagé partout, 30 % par côté, plafond de 18 % par actif. Écart aux liquidités en points, après coûts, financement et intérêts. « Témoin » : hausse des 7 derniers jours, même construction.

| Achats et ventes | Poids | Agent A, dév. | Agent B, dév. | Témoin, dév. | Agent B, valid. | Témoin, valid. | Agent B, valid., frais doublés | p hasard, valid. | p corrigé |
|---|---|---|---|---|---|---|---|---|---|
| 2 et 2 | égal | -26,0 | -10,7 | -51,4 | 25,6 | 3,0 | 17,5 | 0,025 | 0,40 |
| 2 et 2 | rang | -31,0 | -15,3 | -50,6 | 33,0 | 4,2 | 24,4 | 0,015 | 0,27 |
| 3 et 3 | égal | -3,7 | 9,5 | -40,4 | 12,4 | 8,4 | 5,8 | 0,065 | 0,91 |
| 3 et 3 | rang | -20,0 | -4,9 | -45,1 | 24,9 | 7,0 | 17,2 | 0,019 | 0,32 |
| 4 et 4 | égal | 2,6 | 3,4 | -32,2 | 6,7 | 9,6 | 0,9 | 0,107 | 1 |
| 4 et 4 | rang | -11,3 | -1,1 | -39,9 | 17,7 | 8,2 | 10,9 | 0,031 | 0,47 |

Agent A n'a pas été joué en validation. Correction de Holm sur les 18 cases. Pertes maximales, frais, échanges, financement, bêta et retard : `backtest_b2_1_result.json`.

## Lecture

1. **Le classement des constructions s'inverse.** Concentrer sur 2 et 2 est le pire choix pour l'agent B en développement et le meilleur en validation. C'est la marque d'un résultat instable.
2. **Contre le témoin, rien de prouvé.** L'agent fait mieux que la hausse de 7 jours en développement surtout parce que ce témoin y perd 32 à 51 points. p corrigé minimal : 0,126. En validation, p brut de 0,13 à 0,57.
3. **Le bêta n'explique pas les gains.** Bêta réalisé contre BTC entre -0,03 et 0 pour les agents. L'alpha hebdomadaire de B va de -11 à +12 pb en développement (t entre -0,3 et 0,5), puis de 12 à 37 pb en validation (t entre 0,8 et 2,2, non corrigé).
4. **La prévision change de signe.** Corrélation de rang de B, hausse de 7 jours retirée : -0,034 (t -0,9), puis +0,098 (t 2,5).
5. **Un jour de retard change tout** : l'écart de B gagne 33 à 43 points en développement et en perd 2 à 13 en validation.
