# B5 : un agent qui lit la presse pour classer des actions

**Verdict : rejeté à l'étape 1.** Sur 61 jours, l'avis de l'agent va plutôt dans le mauvais sens, et le compte perd de l'argent même avant frais. L'étape 2 n'est pas jouée. Rien n'est promu.

## Ce qui est nouveau

- **L'information** : des titres de presse, sans aucun prix montré. B1 à B3 donnaient à l'agent des résumés de prix.
- **Le marché** : 16 actions américaines cotées sur Hyperliquid, les plus échangées de chaque jour.
- **Pas de souvenir du futur** : `claude-sonnet-5-5` est entraîné jusqu'à juin 2026, les données commencent le 6 juillet 2026.

Chaque jour ouvré, l'agent lit à 12 h UTC jusqu'à quatre titres par société. Il donne pour chacune la probabilité de faire mieux que la médiane du groupe en 24 heures. On achète les quatre premières et on vend les quatre dernières à 13 h UTC, pour 60 % du capital. Plan gelé avant tout appel : `0f6e225`, `backtest_b5.json`. Ensuite, seuls des garde-fous d'affichage et de données absentes ont été ajoutés au script.

## Résultats, du 6 juillet au 29 septembre 2026

Corrélation de rang : 0 = aucun lien, 1 = classement parfait. « Nette » : une fois retirée la variation des 24 heures passées ; c'est la mesure principale. Gains en % du capital sur la période, frais de 11 pb par côté et financement réel compris, sauf « avant frais ».

| Compte | Corrélation | Nette (t) | Gain net | Avant frais | Frais réduits (3 pb) | Pire baisse |
|---|---|---|---|---|---|---|
| **Agent** | -0,041 | **-0,025 (-0,66)** | **-12,2** | -7,1 | -8,5 | 13,3 |
| Agent sans son penchant par société | -0,043 | -0,029 (-0,81) | -13,1 | -8,0 | -9,4 | 13,1 |
| Témoin : lexique | -0,011 | -0,019 (-0,68) | -7,0 | -2,1 | -3,5 | 9,1 |
| Témoin : nombre de titres | -0,049 | -0,031 (-0,88) | -10,7 | -8,8 | -9,3 | 13,4 |
| Témoin : hausse des 24 h | -0,035 | | -8,9 | -3,1 | -4,7 | 14,5 |
| Témoin : baisse des 24 h | 0,035 | | -3,9 | 2,2 | 0,5 | 13,4 |
| Témoin : panier acheteur de 60 % | | | 6,0 | | | 9,0 |

- **Justesse** : 47,1 % des 976 avis, dont 411 neutres à 0,5. Score de Brier de 0,2543, contre 0,25 pour qui répond toujours 0,5 : l'agent fait un peu moins bien que de ne rien dire.
- **Hasard** : 77 % des classements mélangés font aussi bien ou mieux.
- **Coût** : 61 appels, 257 247 jetons, aucun échec, aucune dépense.

## Causes

1. **Les titres ne séparent pas les sociétés à 24 heures.** L'agent, le lexique et le simple compte de titres sont tous légèrement négatifs : le défaut vient au moins autant de l'information que du modèle.
2. **Les frais ne sont pas la cause.** Ils coûtent environ 5 points, mais le compte perd déjà 7,1 points sans eux.
3. **L'agent suit un peu le mouvement passé** (corrélation de 0,16 avec les 24 heures précédentes), alors que la consigne le lui déconseille. Retirer ce lien ne rend pas l'avis utile.

Ne pas inverser l'agent : une corrélation de -0,025 à t -0,66 est compatible avec zéro, et l'inversion serait un choix après coup.

## Limites

- 61 jours écartent, à 95 %, une corrélation nette supérieure à 0,037 environ. Un effet plus petit reste possible, mais il serait difficile à payer avec ces frais.
- Titres seuls, sans le texte des articles. Beaucoup viennent de sites automatiques (achats de fonds, objectifs de cours).
- Le nom des sociétés est visible. La date d'entraînement est celle que documente Anthropic.
- Liste tirée des contrats connus aujourd'hui ; NVIDIA, indices, or et pétrole sont exclus, car réservés à A1.
- Frais supposés : 9 pb de frais et 2 pb de demi-écart. Les carnets ont été relevés un seul jour, le 25/12.

## Faut-il un suivi prospectif des nouvelles ou du positionnement ?

**Pas maintenant.** Aucun des deux signaux n'a passé son test : le positionnement a été rejeté en B3, la presse ici.

**Rien ne se perd en attendant.** Relevé du 25/12 à 02 h 04 UTC sur les fichiers GDELT :

| Fichiers | Trouvés | Mise en ligne après l'heure du nom, médiane | Maximum |
|---|---|---|---|
| Cent dernières minutes | 10 | 2,1 min | 2,1 min |
| Échantillon de 21 jours, de juillet à décembre | 45 | 2,1 min | 2,3 min |

Les archives n'ont donc pas été réécrites depuis, et l'heure du fichier est une vraie date de disponibilité. L'heure de l'article ne l'est pas : au 22 juillet, sur 9 555 titres, un sur dix apparaissait plus de 4 h 20 après, et 537 portaient une date postérieure à celle du fichier. On pourra rejouer l'automne 2026 plus tard sans collecter aujourd'hui.

**Minimum si une nouvelle hypothèse est écrite un jour :**

| Besoin | Valeur |
|---|---|
| Registre, par titre | heure du fichier, date de mise en ligne, date annoncée, heure de lecture, site, empreinte du titre |
| Règle | l'heure retenue est la plus tardive entre mise en ligne et lecture ; titre absent ≠ avis neutre |
| Couverture | 12 sociétés cotées au moins ; ici 14,4 sur 16 avaient un titre |
| Délai avant exécution | une heure ici, 2,1 minutes au mieux |
| Volume | environ 45 Mo par jour pour les 8 heures lues |
| Jours pour voir une corrélation de 0,05 huit fois sur dix | environ 210 |
| Pour 0,03 | environ 590 |

Ces durées utilisent la dispersion mesurée ici (0,29 par jour), plus forte que celle supposée au plan (0,26). Un suivi prospectif demanderait donc près d'un an de jours ouvrés avant de conclure : un rejeu sur archives doit passer d'abord.

## Suite

Pas de variante de consigne, de fenêtre ou de nombre de titres sur ces données. Les 61 jours suivants ne sont pas lus pour B5. Une suite demanderait une information d'une autre nature, par exemple des événements datés et rares (résultats, décisions réglementaires) avec une hypothèse écrite avant.

Source des titres : The GDELT Project, https://www.gdeltproject.org/. Les titres et les réponses restent hors de Git ; les empreintes sont dans `backtest_b5_result.json`.
