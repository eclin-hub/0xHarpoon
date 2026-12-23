# Décider à partir de sources qui se contredisent

Cinq mécanismes, chacun écrit comme une hypothèse qu'une mesure peut contredire. Aucun paramètre de H1, H2 ou H3 ne bouge :
un mécanisme retenu devient une nouvelle hypothèse, avec son identifiant et son rang.

Notations : `p`, probabilité d'une hausse à 4 h ; `e = p - 0,5` ; `m`, mouvement moyen en valeur absolue sur 4 h ; `c`, coût d'un côté.

| Mécanisme | Hypothèse | Mesure | Réfutée si |
|---|---|---|---|
| Ensemble | La moyenne de plusieurs avis se trompe moins que le meilleur avis choisi d'avance | Brier de la moyenne des quatre bras contre « chiffres » | l'écart n'est pas négatif. Battre la moyenne des membres ne prouve rien : c'est toujours vrai, par construction |
| Calibration | Un modèle classe mieux qu'il ne chiffre : ramener `p` vers 0,5 par un seul coefficient `a`, `logit(p') = a × logit(p)`, réduit l'erreur | Brier de `p'`, `a` estimé sur les seules décisions passées, départ à `a = 0` | `p'` ne bat pas 0,25, ou `a` reste indistinct de zéro |
| Filtre de Kalman | La fiabilité de chaque source change lentement ; suivre ce poids bat un poids fixe | rejeu : poids filtrés contre poids égaux, mêmes scores, mêmes coûts | gain nul sur la tranche de validation, ou bruit d'état estimé à zéro |
| Régimes | Une source n'est utile que dans un état observable du marché (volatilité haute ou basse) | rendement par bougie dans chaque état, effet croisé avec un placebo décalé dans le temps | l'écart entre états ne dépasse pas celui du placebo |
| Désaccord | Quand les sources s'opposent, l'erreur monte : réduire la taille vaut mieux que trancher | rendement par bougie, accord contre désaccord | pas de différence, ou une différence dans l'autre sens |

Premières lectures, `ABLATION_A1.md` : le désaccord ne prédit pas l'erreur dans un sens constant sur sept actifs, donc pas de réduction de taille
pour l'instant. Un modèle interrogé en probabilité reste entre 0,47 et 0,50 : la calibration se mesure sur H3, elle ne se décrète pas.

## Quand agir

Prendre une position puis la fermer coûte `2c` ; elle rapporte en moyenne `2 × e × m`. Il faut donc `e > c / m`.
Une position gardée plusieurs créneaux partage ce coût : c'est la persistance de l'avis, pas son intensité, qui le paie.
S'abstenir est une décision correcte, pas un échec du modèle.

## Combien de décisions pour savoir

Pour une prévision décalée de `e` et juste en moyenne, le score de Brier s'améliore de `e²`, avec un écart-type de `e` par décision.
Pour le voir 8 fois sur 10 au seuil habituel de 5 % : `n = 7,8 / e²`.

| Écart réel à 0,5 | Décisions | Durée à 6 par jour |
|---|---|---|
| 0,10 | 780 | 4 mois |
| 0,05 | 3 140 | 17 mois |
| 0,02 | 19 600 | 9 ans |

Ce compte suppose un seul test et des décisions indépendantes : c'est un minimum. Avec le seuil corrigé de H3, il faut environ deux fois plus.

## Ordre de travail

1. Rejeu A1 : ce que chaque groupe change, puis ce qu'il rapporte.
2. Influence sur un modèle : quels blocs déplacent vraiment sa réponse, au-delà de son propre bruit.
3. Un seul mécanisme à la fois, choisi avant d'ouvrir la réserve, testé contre la version la plus simple.
