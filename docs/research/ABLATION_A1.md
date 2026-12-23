# A1 : ce que chaque source change, et ce qu'elle rapporte

Rejeu exploratoire sur données publiques, papier seulement. Protocole écrit avant lecture (`ablation_a1.json`, commit `ddfb029`).
Résultats complets : `ablation_a1_result.json` et `ablation_a1_modele_result.json`.

## Réponse courte

- La règle à poids égaux perd sur les sept actifs après coûts.
- Aucune des 28 mesures (4 sources, 7 actifs) ne se distingue du hasard une fois corrigée. La plus proche : macro sur Nvidia, p brut 0,03, corrigé 0,76.
- Interrogé sur 24 heures masquées, un modèle s'abstient à 100 %. Retirer une source déplace son score de 0,02 à 0,04, contre 0,01 de bruit, sans jamais changer sa décision.
- La dernière tranche de données n'a pas été ouverte.

## Gain dû à chaque source, points de base par jour, après coûts

| Actif | Décisions | Net % | Trésor % | Achat simple % | Prix | Volatilité | Macro | Financement |
|---|---|---|---|---|---|---|---|---|
| Bitcoin | 3 611 | −6,72 | 7,04 | −3,79 | −1,09 | +3,29 | +4,63 | +3,59 |
| Ether | 3 611 | −47,06 | 7,04 | −15,83 | −5,90 | +0,01 | +3,61 | −4,52 |
| Or | 1 510 | −13,98 | 2,65 | −9,05 | +0,46 | −0,81 | +5,89 | +1,17 |
| Pétrole WTI | 1 443 | −27,08 | 2,54 | +32,27 | −7,84 | −7,48 | −1,77 | −4,52 |
| S&P 500 | 1 123 | −13,59 | 2,01 | +4,61 | −1,86 | +1,01 | +0,94 | −0,17 |
| Nasdaq 100 | 1 825 | −14,98 | 3,18 | +6,22 | −3,75 | −1,15 | +3,23 | −0,83 |
| Nvidia | 1 689 | −9,91 | 2,94 | +9,47 | −2,73 | −1,51 | +6,63 | +3,43 |

Achat simple : moitié du capital, comme la taille des positions. Hors cryptomonnaies : contrats perpétuels, 6 à 10 mois d'historique.

## Ce qu'on peut en retenir

- **La tendance courte coûte.** L'ajouter dégrade six actifs sur sept, sans preuve non plus.
- **La macro aide six fois sur sept**, sans preuve : c'est la même série de taux et de VIX partout, et ces actifs bougent ensemble. Ce ne sont pas six confirmations.
- **Bitcoin, financement et un peu de macro** : +17,1 % sur la première moitié, +27,8 % sur le quart suivant. Avec 175 combinaisons essayées, une règle sans avantage fait aussi bien 18 fois sur 100. Candidate, pas un résultat.
- **Le désaccord entre sources ne prédit pas l'erreur** : écart de signe variable selon l'actif.

## Limites

- Exécution supposée à l'ouverture de la bougie suivante, glissement fixe. Pas de carnet historique.
- Financement incomplet sur une bougie par actif : compté nul dans les comptes, inconnu dans les scores.
- Actualités, réseaux et algos maison : aucune archive datée à la première réception, donc aucun chiffre.
- Le modèle peut garder un souvenir de la période malgré le masquage. 24 heures ne disent rien du gain.
- Amendement : 200 décalages placebo rendaient la correction impossible à passer ; portés à 2 000 après une première lecture. Aucune conclusion n'a changé.

## Conséquence pour H3

Le modèle s'abstiendra sans doute souvent : le gain des quatre bras restera proche de zéro et l'information viendra du score de Brier.
La règle de H3 ne change pas. Une version qui force un choix serait une nouvelle hypothèse.

## Refaire

```sh
node scripts/research_ablation_data.mjs    # environ 10 min, sous la limite de l'API, hors Git
node scripts/research_ablation.mjs         # environ 20 s ; --reserve ouvre la dernière tranche, une seule fois
node scripts/research_ablation_model.mjs   # réponses déjà gardées, aucune redemandée
```
