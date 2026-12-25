# B6.1 : un agent qui trie des paris au lieu de prévoir des prix

**Verdict : rejeté à l'étape 1.** Sur 74 dates, l'agent classe les paris un peu à l'envers et perd 10,7 % au-dessous du cash. Le modèle simple fait pire. La suite, 73 dates, n'est pas lue. Rien n'est promu.

## Question

Douze paris de momentum 7 jours sont proposés tous les deux jours : achat si la cryptomonnaie a monté, vente si elle a baissé. Qui sait garder les six meilleurs, à risque égal : une règle fixe, un modèle simple ou un agent qui dispose des mêmes sources ?

- **Test** : du 4 août au 30 décembre 2025, après la fin d'entraînement documentée de `claude-haiku-4-5` (juillet 2025).
- **Apprentissage** : 181 dates, d'août 2024 à juillet 2025. Il règle le modèle simple et fournit les repères donnés à l'agent.
- **Risque** : 10 % de volatilité annuelle prévue pour chaque compte. Volatilité obtenue : 9,9 à 10,9 %.
- **Plan** gelé avant tout appel : `backtest_b6_1.json`. Il remplace B6, clos sans résultat parce que chaque appel coûtait 29 500 jetons.

## Résultats

Corrélation de rang : 0 = aucun lien, 1 = tri parfait. Gains en % au-dessus du bon du Trésor, frais et financement compris.

| Compte | Corrélation (t) | Net | Sharpe | Pire baisse | Bêta au BTC | Écart au momentum 7 j, en points (t) | Frais doublés |
|---|---|---|---|---|---|---|---|
| Momentum 7 jours, les douze paris | | -12,2 | -3,1 | 13,5 | -0,03 | | -13,7 |
| Panier acheteur | | -3,1 | -0,7 | 7,3 | 0,23 | 9,8 (1,2) | -3,3 |
| Règle : les plus forts | 0,041 (1,3) | -8,9 | -2,3 | 10,0 | -0,03 | 3,4 (1,4) | -10,5 |
| Modèle simple, tout | -0,108 (-2,2) | -14,2 | -3,5 | 15,1 | 0,00 | -1,8 (-0,5) | -15,9 |
| **Agent, tout** | **-0,031 (-0,9)** | **-10,7** | -2,8 | 11,8 | -0,01 | 1,2 (0,4) | -12,6 |

L'écart au momentum est mesuré après mise à la même volatilité réalisée.

### Séparation des sources

| Sources | Agent : corrélation (t) | Agent : net | Modèle simple : corrélation (t) | Modèle simple : net |
|---|---|---|---|---|
| Prix | -0,117 (-2,2) | -16,0 | -0,141 (-2,7) | -16,4 |
| Prix et macro | -0,072 (-1,8) | -15,6 | -0,135 (-2,7) | -14,4 |
| Prix et actualités | -0,093 (-2,2) | -13,0 | -0,104 (-2,2) | -14,8 |
| Prix et wallets | -0,045 (-0,8) | -14,5 | -0,127 (-2,4) | -16,2 |
| Tout | -0,031 (-0,9) | -10,7 | -0,108 (-2,2) | -14,2 |

Ajouter des sources rend l'agent moins mauvais, jamais bon. Aucun bras n'est positif, et les écarts entre bras n'ont pas fait l'objet d'un test : aucune source n'est donc montrée utile.

### Calibration de l'agent « tout »

| Probabilité donnée | Paris | Moyenne annoncée | Gagnants réels |
|---|---|---|---|
| moins de 40 % | 32 | 37,1 % | 59,4 % |
| 40 à 50 % | 788 | 45,0 % | 46,2 % |
| 50 à 60 % | 66 | 52,3 % | 33,3 % |
| 60 % et plus | 2 | 64 % | 50 % |

Quand l'agent s'écarte du taux habituel, il se trompe de côté. Score de Brier : 0,2498, contre 0,2482 pour qui répète 46,2 %.

### S'abstenir

En ne gardant que les paris jugés à 50 % ou plus, l'agent écarte 92 % des paris et perd encore 7,5 %. Le modèle simple s'abstient presque toujours (99,9 %) et perd 1,6 %. **Rester en liquidités battait tous les comptes.**

## Causes

1. **Le fond est mauvais.** Le momentum 7 jours perd dans les deux sens : -112 pb par achat, -49 pb par vente, en moyenne nette. Trier de mauvais paris ne suffit pas.
2. **Les liens appris ne durent pas.** Le modèle simple classait dans le bon sens sur l'apprentissage (0,069, t 2,2) et s'inverse au test. Les achats y gagnaient plus souvent que les ventes ; ensuite, c'est l'inverse.
3. **L'agent a reçu ces mêmes repères.** Il a pu hériter de leur défaut ; ce test ne permet pas de le séparer.
4. **Les frais ne sont pas la cause** : environ 2 points sur les 10,7 perdus.

Contrôle : un pari refait à la main sur les bougies donne le même résultat que le moteur à six décimales. Ce n'est pas une erreur de signe.

## Limites

- 74 dates sur cinq mois de baisse du momentum. Une corrélation de l'agent supérieure à 0,023 environ est écartée à 95 %, sur cette période seulement.
- A1, B1 et B4 avaient déjà lu des cours de ces mois avec d'autres règles.
- L'agent lit le texte des titres, le modèle simple seulement leur ton et leur nombre.
- Réflexion du modèle coupée pour son coût : un modèle plus fort, ou qui réfléchit, n'est pas testé.
- Coin Metrics peut corriger ses séries après coup ; un retard de deux jours ne protège pas d'une révision. Usage non commercial.
- Glissement supposé, pas mesuré à l'époque.
- X et les flux vers les plateformes sont absents, faute d'historique daté fiable.

## À ne pas faire

- Inverser l'agent ou le modèle simple, dont le t de -2,7 est tentant : ce serait un choix après coup.
- Adopter la règle « les plus forts » : elle perd 8,9 %, et sa corrélation n'est pas significative.
- Retoucher consigne, repères ou nombre de paris sur ces dates.

## Suite proposée

Ne plus demander à l'agent de trier un signal perdant. Exiger d'abord un signal de base **positif après frais sur des données séparées**, puis seulement tester si l'agent l'améliore. Aucun signal de B1 à B6 ne remplit cette condition aujourd'hui. Les semi-conducteurs restent bloqués par les données : voir `DONNEES_SEMI.md`.

Coût : 370 appels, 1 753 186 jetons, aucun échec, aucune dépense. Titres : The GDELT Project, https://www.gdeltproject.org/. Titres et réponses restent hors de Git ; empreintes dans `backtest_b6_1_result.json`.
