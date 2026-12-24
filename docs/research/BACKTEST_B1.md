# B1 : comptes virtuels rejoués sur l'historique

Question : un agent Claude, interrogé sur des situations passées masquées, gagne-t-il plus que des liquidités une fois les frais payés ?

**Réponse : non. Aucun compte d'agent n'est prouvé. Le meilleur sur la période de développement est rejeté sur la période de validation.** Rien n'est promu, H2 et H3 ne changent pas.

Protocole : `backtest_b1.json`, poussé (`139179d`, `68d4d53`) avant le premier appel. Le choix du compte a été figé (`36286d7`) avant la lecture de la validation. Les comptes sans modèle avaient déjà été calculés avant l'enregistrement, pour vérifier le moteur.

## Résultats

BTC, 10 000 $ par compte, une décision par jour, exécution à l'ouverture de la bougie de 4 h suivante, 5,5 pb par côté, financement réel. 96 jours par période, en quatre blocs. Net, écart et perte maximale en %, frais en $. Un financement négatif est un gain.

Développement (blocs entre le 18/11/2024 et le 09/10/2025) :

| Compte | Net | Écart liquidités | Perte max | Frais | Financement | Temps investi | Opérations | p brut | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| Liquidités | 1,15 | 0 | 0 | 0 | 0 | 0 % | 0 | | repère |
| Achat simple 50 % | 9,62 | 8,48 | 7,64 | 25 | 210 | 100 % | 18 | | repère |
| Tendance 24 h | -5,09 | -6,24 | 12,96 | 136 | 22 | 55 % | 60 | | repère |
| A seuil | 3,04 | 1,89 | 6,35 | 83 | -51 | 26 % | 29 | 0,40 | non prouvé |
| A fraction | 9,50 | 8,36 | 7,55 | 93 | -79 | 92 % | 31 | 0,19 | non prouvé, retenu pour la validation |
| B bande | -0,78 | -1,93 | 0,83 | 11 | 3 | 2 % | 4 | 0,74 | rejeté |
| C seuil | 5,78 | 4,64 | 2,17 | 29 | -27 | 6 % | 10 | 0,22 | non prouvé |
| C fraction | -0,41 | -1,55 | 8,41 | 30 | -77 | 66 % | 13 | 0,53 | rejeté |
| D seuil | 0,79 | -0,36 | 10,63 | 151 | -87 | 53 % | 56 | 0,32 | rejeté |
| D fraction | 5,95 | 4,80 | 7,11 | 152 | -127 | 91 % | 43 | 0,17 | non prouvé |

Après correction pour les sept comptes, tous les p valent 1.

Validation (blocs entre le 29/11/2025 et le 23/05/2026), lue une fois pour le seul compte retenu :

| Compte | Net | Écart liquidités | Perte max | Frais | Financement | Temps investi | Opérations | p | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| Liquidités | 0,98 | 0 | 0 | 0 | 0 | 0 % | 0 | | repère |
| Achat simple 50 % | -13,58 | -14,55 | 15,64 | 15 | 26 | 100 % | 9 | | repère |
| Tendance 24 h | -9,04 | -10,02 | 12,17 | 139 | -5 | 52 % | 63 | | repère |
| **A fraction** | **-6,91** | **-7,89** | 11,67 | 78 | 13 | 82 % | 32 | 0,79 | **rejeté** |

A : Sonnet 5.6, toutes les données, demande de distribution. B : même chose, ancienne demande de score. C : prix et volatilité seulement. D : comme A, avec Haiku 5.5, modèle plus petit. « seuil » et « fraction » sont deux règles de taille appliquées aux mêmes réponses.

## Causes

1. **La prévision n'apporte presque rien.** Score de Brier (plus bas est mieux) contre la fréquence de hausse passée : A 0,2476 contre 0,2477 ; B 0,2489 ; C 0,2482 ; D 0,2504. En validation, A 0,2497 contre 0,2526, soit le score d'un pile ou face (0,25). Les probabilités de A restent entre 0,47 et 0,55.
2. **L'avantage annoncé est plus petit que les frais.** Médiane de l'avantage attendu de A : 6 pb par jour, pour 11 pb d'aller-retour. Seuls 25 jours sur 96 dépassent ce coût.
3. **La taille amplifie du bruit.** « fraction » transforme un avantage de quelques pb en position tenue 82 à 92 % du temps. C'est elle qui fait +8,4 puis -7,9.
4. **Les frais ne sont pas la cause principale.** Sans frais, A fraction perdrait encore 7,1 % contre les liquidités en validation.

## Ce que chaque changement apporte (développement)

| Changement | Mesure | Lecture |
|---|---|---|
| Consigne : score → distribution | Brier 0,2489 → 0,2476 | écart minime ; l'agent s'abstient moins, sans mieux prévoir |
| Données : + macro et financement | Brier 0,2482 → 0,2476 | écart minime |
| Modèle : Haiku → Sonnet | Brier 0,2504 → 0,2476 | le plus grand des trois, non testé |
| Taille : seuil → fraction | écart 1,89 → 8,36 (A), 4,64 → -1,55 (C) | change le risque, pas l'information ; sens instable |

Demander une distribution règle donc le symptôme (192 abstentions), pas la cause : ces données résumées ne disent presque rien du lendemain.

## Limites

- 96 jours : seul un avantage d'environ 20 points se verrait huit fois sur dix. « Non prouvé » ne veut pas dire « nul ».
- La validation avait déjà servi à A1. La réserve d'A1 est restée fermée et retirée avant calcul.
- Le modèle peut garder un souvenir de la période malgré le masquage. Ce biais aiderait l'agent, et il échoue quand même.
- Douze situations par appel : une réponse peut influencer la suivante.
- X et actualités absents : aucune archive publique datée à la première réception. Leur effet n'est pas mesuré.
- Un seul actif, une seule réponse par question.

## Refaire le calcul

`node scripts/research_backtest.mjs` recalcule tout à partir des réponses gardées dans `~/.harpoon-lab/cache/backtest_b1.jsonl` (hors Git). 40 appels réels, 186 775 jetons. Chaque preuve (heure, commit, modèle demandé, empreintes de la consigne, de l'entrée et de la réponse) est dans `backtest_b1_result.json`.

## B1.1 : recalcul après revue indépendante

Aucun appel, aucun réglage. Mêmes réponses, comparées une à une aux empreintes publiées. Écrit après lecture de B1 (`backtest_b1_1.json`). **Le rejet est confirmé.**

- **Intérêts** : la part non investie de chaque compte touche le même bon du Trésor que les liquidités.
- **Même exposition** : position constante égale à la moyenne signée du compte.
- **Même risque** : achat constant ramené à la même volatilité.
- **p = 0,5** : ni juste ni faux, compté à part.

| Période | Compte | Net | Écart liquidités | Témoin même exposition | Témoin même risque | p | Verdict |
|---|---|---|---|---|---|---|---|
| Développement | A fraction | 10,32 | 9,18 | -2,37 | 6,29 | 0,19 | non prouvé |
| Validation | Achat simple 50 % | -13,02 | -14,00 | | | | repère |
| Validation | Tendance 24 h | -8,32 | -9,29 | | | | repère |
| Validation | **A fraction** | **-6,22** | **-7,20** | -2,57 | -14,64 | 0,79 | **rejeté** |
| Validation | A seuil | 8,01 | 7,03 | -1,50 | -11,74 | 0,17 | information seulement |
| Validation | B bande, C seuil, C fraction, D seuil, D fraction | | | | | | non joués : aucun appel |

Témoins et écarts en points contre les liquidités.

- En validation, A fraction fait moins bien que les liquidités et que sa propre exposition moyenne. Il fait mieux que l'achat de même risque, car le marché baissait.
- Sens juste, hors avis neutres : 57,5 % de 80 en développement, 45,6 % de 79 en validation. Les 48 % et 37,5 % de B1 comptaient les neutres comme faux.
- A seuil est positif en validation, mais il n'avait pas été retenu. Le choisir maintenant reviendrait à choisir après avoir vu la réponse.
- Si p = 0,5 vaut « aucune position », A fraction fait +0,36 point en validation au lieu de -7,20 : une bonne part de sa perte vient de positions prises ou gardées sans avis sur le sens.
