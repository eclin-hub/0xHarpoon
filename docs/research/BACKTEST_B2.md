# B2 : classer dix cryptos entre elles, chaque semaine

Question : un agent Claude qui voit des mesures masquées de dix cryptos sait-il lesquelles feront mieux que les autres sur 7 jours ?

**Réponse : non prouvé.** L'agent retenu gagne sur les deux périodes, mais de justesse au-dessus du seuil de hasard en validation (p = 0,052 pour 0,05 exigé), et sa prévision ne se confirme pas d'une période à l'autre. Rien n'est promu. La partie prospective reste fermée, comme le protocole l'impose.

Protocole : `backtest_b2.json`, poussé (`16aed93`, `dfab8d1`) avant le premier appel. Choix de l'agent figé (`0eb2427`) avant la validation.

## Ce qui change par rapport à B1

| | B1 | B2 |
|---|---|---|
| Pari | hausse ou baisse de BTC | les uns contre les autres, sans pari sur le marché |
| Actifs | BTC | 10 cryptos parmi 40, sans BTC ni ETH, contrats retirés compris |
| Dates | 11/2024 → 05/2026 | 01/2021 → 09/2024 |
| Horizon | 1 jour | 7 jours |
| Prévisions | 96 par période | 1 040 puis 870 |

Achat des trois premiers, vente des trois derniers, 10 % du capital chacun. Exécution 24 h après la clôture lue. Coût supposé de 10 pb par côté, financement réel, part libre rémunérée comme les liquidités.

## Résultats

10 000 $ par compte. Net, écart et perte maximale en % ou points, frais en $. Financement négatif : gain.

| Période | Compte | Net | Écart liquidités | Perte max | Frais | Financement | Échanges (x capital) | p | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| Développement, 104 semaines | Liquidités | 2,15 | 0 | 0 | 0 | 0 | 0 | | repère |
| | Panier acheteur | -14,71 | -16,86 | 65,17 | 149 | 3 976 | 11 | | repère |
| | Règle fixe, hausse sur 28 jours | -12,53 | -14,67 | 40,47 | 499 | -48 | 59 | 0,53 | repère |
| | Agent A, toutes les mesures | -1,55 | -3,70 | 27,40 | 664 | -132 | 76 | 0,40 corrigé | rejeté |
| | Agent B, prix et volatilité | 9,73 | 7,58 | 23,27 | 804 | -109 | 79 | 0,40 corrigé | non prouvé, retenu |
| Validation, 87 semaines | Liquidités | 9,32 | 0 | 0 | 0 | 0 | 0 | | repère |
| | Panier acheteur | 13,72 | 4,39 | 31,41 | 88 | 860 | 8 | | repère |
| | Règle fixe, hausse sur 28 jours | -1,68 | -11,00 | 15,39 | 423 | -210 | 42 | 0,38 | repère |
| | Agent A | | | | | | | | non joué : aucun appel |
| | **Agent B** | **21,75** | **12,43** | 9,44 | 626 | -287 | 56 | 0,052 | **non prouvé** |

p : part des tirages où les mêmes avis, attribués au hasard entre les dix actifs, font au moins aussi bien. Contre la règle fixe, l'agent B a p = 0,14 en validation.

## Pourquoi ce n'est pas une preuve

1. **La prévision change de signe.** Corrélation de rang moyenne : -0,036 en développement, +0,082 en validation. Sur les 191 semaines réunies : +0,018, t = 0,7, donc rien de net.
2. **Les probabilités n'apportent presque rien.** Brier 0,2514 puis 0,2490, pour 0,25 sans avis. 50,5 % puis 51,6 % de sens justes.
3. **Le p de validation est un peu flatté.** Les tirages au hasard échangent plus (75 contre 56) et paient plus de frais. Sans frais pour personne : p = 0,066. Calcul fait après coup.
4. **Le résultat est fragile.** Un jour de retard change l'écart de 7,6 à 48,2 points en développement et de 12,4 à 6,1 en validation. Avec des coûts doublés, le développement devient négatif (-0,8). Sans ses trois meilleures semaines, il l'est aussi (-2,4 %, sans frais ni intérêts).
5. **L'agent suit surtout la hausse récente.** Ses avis sont liés à 0,7 à la variation sur 7 jours.

Le retard favorable du développement a été vérifié par un calcul séparé sur les prix bruts : ce n'est pas une erreur. Ce n'est pas non plus une variante à adopter, puisqu'elle a été vue après coup.

## Effet des données

Ajouter le financement et les échanges (A contre B) n'a pas aidé : Brier 0,2519 contre 0,2514, écart de -3,7 contre +7,6 points. La différence n'est pas testée.

## Limites

- Le modèle a pu voir ces années à l'entraînement. Seul un test prospectif écarte ce risque.
- Glissement supposé. Marge et liquidation non simulées.
- X et actualités absents : aucune archive datée. Absent n'est pas neutre : aucun score ne leur est donné.
- Avantage visible huit fois sur dix : environ 33 points en validation, 66 en développement.

## Suite possible, non lancée

26 semaines à partir du 28/12/2026 étaient réservées à un verdict « à confirmer ». Il n'est pas atteint : la réserve reste fermée. Un nouvel essai demande un nouvel identifiant et d'autres données ; la validation de B2 ne peut plus servir à choisir.

## Refaire le calcul

`node scripts/research_b2_data.mjs`, puis `node scripts/research_b2.mjs` (et `--validation`). 37 appels réels, 163 298 jetons, réponses hors Git dans `~/.harpoon-lab/cache/backtest_b2.jsonl`, preuves dans `backtest_b2_result.json`.
