# Relais P0 : causalité des cotes et des dépêches (23/12/2026)

Branches `review/p0-ingestion-causality` (cotes, posée sur `origin/main` d3904f8) puis `review/news-causality` (dépêches et
recherche, posée sur la précédente). Rien n'est fusionné ni déployé.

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

- **Dépêches et posts** (`review/news-causality`) : une date absente n'est plus remplacée par maintenant, une date future attend, publication (`t`) et réception (`rx`) sont distinctes, « pump » et « moon » ne valent plus un biais haussier. Rien n'est activé ; X reste coupé. Le témoin officiel (Fed RSS) de Boussole reste hors du dépôt.

- **Frise des catalyseurs** (`review/catalyst-first-seen`, posée sur `review/news-causality`) : `available_ts` garde la première réception d'une dépêche, même relue ou redatée ; absente si inconnue. Un fait daté dans le futur est écarté, sauf le calendrier macro. Les 627 entrées publiées le 23/12 restent identiques : elles n'ont pas de réception connue, donc aucune étude de réaction aux dépêches ne peut s'appuyer sur elles.

- **Fausses ouvertures de baleines Polymarket** (`review/whale-open-proof`, posée sur `review/catalyst-first-seen`) : le relevé enregistré gardait 60 positions sur 100, les autres repassaient en « ouverture » au cycle suivant. État public du 23/12 : 215 ouvertures répétées sur 442, jusqu'à 30 fois la même ; au cycle de 17 h 01 UTC, 11 sur 20 hors des 60 enregistrées. Les empreintes des positions coupées sont maintenant gardées (`rest`, environ 120 Ko au plus). Les événements déjà publiés ne sont pas réécrits. Candidats officiels : aucun changement sur cet état (1 déclencheur, 0 retenu, avant comme après retrait des répétitions) ; ils pourront différer à l'avenir. Au premier cycle après fusion, un portefeuille de plus de 60 positions n'annonce aucune ouverture.
- **Limite restante** : l'API n'est lue que sur 100 positions (69 portefeuilles sur 106 au plafond). Une position qui remonte depuis le 101e rang passe encore pour une ouverture ; ampleur non mesurable tant que les rangs suivants ne sont pas lus.

## Retest hors échantillon (état public du 23/12, 16 h 35 UTC)

Verdicts identiques avec l'ancien et le nouveau code. **Aucun avantage établi.**

| Piste | Résultat | Décision |
|---|---|---|
| H1, écart au modèle de barrière | 23 trades, +500 $, PF 2,05 ; coûts doublés +424 $. Sans le meilleur trade : +11 $. Sans les deux meilleurs : −88 $. p = 0,28 sur 5 jours, 1,00 corrigée | rejetée comme preuve ; à observer |
| H1, paires monotones | 0 paire nette de coûts | rejetée |
| H2, calibration | 3 trades, −191 $ | non concluante, échantillon trop petit |
| H3, écart de séance | 20 trades, −18 $, PF 0,26 | aucun signe d'avantage |
| SONAR | 0 paire dominée, 1 trade Kou-Wang | non concluant |

Reproduire H1 : `node scripts/research_h1_robustness.mjs rapport.json` après `research_alpha_scan.mjs --out=rapport.json`.
Prochain test : mêmes paramètres gelés (θ = 0,1), sur les seuls contrats ouverts après le 23/12, une fois 20 jours distincts réunis.

## Preuves

- `node --test` : 555 / 555, puis 559 / 559 avec les dépêches, 563 / 563 avec la frise, 568 / 568 avec les ouvertures. Harnais indépendant `--strict` : 18 / 18 (4 / 18 sur d3904f8).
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
