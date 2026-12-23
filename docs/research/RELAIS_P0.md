# Relais P0 : causalité des cotes (23/12/2026)

Branche `review/p0-ingestion-causality`, posée sur `origin/main` d3904f8. Rien n'est fusionné ni déployé.

## Rôles

| Rôle | Tâche |
|---|---|
| Boussole | interface, audit indépendant, hypothèses confiées à Gemini, réconciliation avec le checkout actif |
| Claude (ce fil) | ingestion, cohorte séparée, tests, pipeline news passif |
| Astra | arbitrage, seulement si deux avis se contredisent |

## Corrigé

- **Frontière 0 / 1** gardée comme non négociable. Avant, chaque 0 était jeté : sur l'état réel, 15 353 cotes à 1 et aucune à 0. 25 issues gardaient un prix négociable alors que l'issue opposée était déjà à 1.
- **Conflit au même instant** : `null`, quel que soit l'ordre. **Futur** et **hors de [0, 1]** : écartés avant l'agrégation horaire.
- **Heure du relevé** gardée ; portefeuilles de plus de 45 min hors des cotes, du quorum, des montants, du sentiment et des candidats.
- **Cohorte séparée** (match D2, version 2) : capital neuf, fichiers neufs, stop après gap au prix observé, valorisation prudente, règlement unique avec preuve du CLOB. Journal `cohort_journal_v2.jsonl` en ajout seul ; bilan `cohort_scores.json` hors amorçage, coûts simples et doublés, α divisé par 12.

Les ligues officielles gardent leurs règles d'exécution. Elles lisent en revanche la même ingestion corrigée.

## Preuves

- `node --test` : 555 / 555. Harnais indépendant `--strict` : 18 / 18 (4 / 18 sur d3904f8).
- 48 h réelles rejouées, mêmes entrées de marché : ligues et Shadow-Opt identiques à l'octet entre d3904f8 et cette branche (458 → 616 trades dans la copie).
- Tick rapide et cycle complet sur une copie de l'état public : fichiers du match version 1 inchangés.

Non vérifié en réel : lecture du catalogue, des carnets et des résolutions Polymarket (bloqués depuis la France) ; couverts par des réponses simulées seulement.

## Laissé de côté

- Du patch 60edd79 : stop après gap et barres figées dans les ligues officielles (consigne : ne pas les modifier). Le défaut y reste donc.
- Règlement déduit d'une cote à 0 ou 1 : refusé, une frontière ne prouve rien.
- Marché réglé 50 / 50 : pas de gagnant unique, la position de la cohorte reste ouverte.

## À décider ou à faire

1. À la fusion, le match version 1 s'arrête et la page lit encore `d2_challengers.json`, figé : l'interface doit lire `d2_challengers_v2.json`.
2. Le checkout actif a des modifications non commitées dans `scripts/paper.mjs` et `lib/paper/blueprint_eval.mjs`, aussi touchés ici.
3. Premier test utile après fusion : au moins 30 trades propres par compte, positifs avec coûts doublés, à α = 0,05 / 12. Avant cela, aucun avantage n'est établi.
