# Agentic Trading Lab · replay causal indépendant

Entrée : Trading agentique → Essais fictifs (`agentic-essais.html`). La page `agentic-trading.html` montre la collecte réelle, jamais ces traces. Aucune API de modèle, clé, ordre, mutation des ligues ou téléchargement de document. L'interface importe une trace JSON, permet de modifier les coûts et exporte les résultats complets.

Reproduire : `node scripts/research_agentic_replay.mjs`, ou fournir un fichier JSON en argument. Tests : `node --test test/agentic-trading.test.mjs`. Serveur local habituel du dépôt, ou serveur statique des fichiers public ; pas besoin de collecte de marché pour ce laboratoire.

## Contrat causal

`tape` : instrument, origin (synthetic/imported), funding (none/known/unknown), bars (openAt, closeAt, observedAt, open, close et fundingRate si connu), decisionSchedule optionnel (liste d'instants fixés d'avance). Barres non chevauchantes, closes observées au plus tôt à leur clôture. Décision : id, observedAt, decisionAt, sourcePublishedAt, evidence[] (id, publishedAt, observedAt, sha256, URL facultative), model (id, version, promptSha256), target [-1,1], confiance [0,1], rationale. Les horodatages doivent être UTC. La décision n'est acceptée que si son observation correspond à la dernière barre connue et si les preuves étaient disponibles. Duplicata et conflits à même instant sont rejetés, données trop vieilles à l'exécution sont rejetées. À la prochaine ouverture **strictement postérieure**, le dernier signal admissible avant l'ouverture est appliqué. Sans signal, la quantité reste inchangée. Cible 0 = mise à plat.

Comptabilité auto-financée : quantité calculée pour une cible de poids sur capital après les frais ; pas de rebalancement hors décision. Frais sur notionnel changé, sans profondeur ni glissement supplémentaire ; funding connu appliqué symétriquement sur notionnel en fin de barre, inconnu omis et signalé. Insolvabilité signalée et nouvelle décision bloquée (aucune liquidation inventée). Pas de preuve de négociabilité, modèle mono-actif simplifié. Témoin cash, passif et momentum hausse de la dernière clôture vs précédente (long ou cash), mêmes calendrier, capital et frais ; pas de comparaison chiffrée avec les ligues officielles faute de replay identique.

## Démonstration : sorties réelles d'un modèle sur données fictives

Huit messages successifs à un sous-agent OpenAI Dot (version exacte non exposée), 36 prix fictifs quotidiens, aucun outil ni futur dans le protocole aveugle. Deux résumés donnés : Moskowitz/Ooi/Pedersen et Moreira/Muir (articles en horizons mensuels, aucune validation au pas quotidien). Les dates de 2020 sont des dates simulées ; le dialogue réel a eu lieu le 23 décembre 2026. SHA des messages UTF-8 et des résumés textuels fournis, non des PDF, pas le contexte complet ni une reproduction de l'API. Réponses normalisées avec raisonnement d'origine, non corrigées : les chiffres du texte ne sont pas automatiquement vérifiés.

Résultats au coût fixé à 7 pb du changement de notionnel, capital 10 000 USD :

| Politique | Capital final | Rendement | DD max | Frais |
|---|---:|---:|---:|---:|
| Agent (7 exécutions, 1 maintien) | 9 962,03 | -0,3797% | 2,0594% | 13,93 |
| Cash | 10 000 | 0% | 0% | 0 |
| Passif | 10 064,65 | +0,6465% | 5,5865% | 7,00 |
| Momentum déterministe même calendrier | 10 225,10 | +2,2510% | 5,5865% | 7,00 |

Le modèle est derrière ses trois témoins : aucune indication d'edge et aucune extrapolation marché. Le laboratoire fournit un protocole comparatif et une trace auditable, pas une stratégie prouvée.

## Fusion déterministe expérimentale

Cinq postes simulés : prix, macro, X, grands comptes (score net = (delta spot + delta perp) / échelle), algorithmes maison. Les snapshots sont fictifs, avec disponibilité, observation, publication, expiration, identifiant et SHA déclaré ; aucune collecte ni IA spécialisée en production. Une dernière lecture périmée ou contradictoire ne ressuscite pas une lecture ancienne. Aucune source n'est considérée disponible après la dernière observation du marché utilisée. Au moins 60 % des postes frais, seuil de désaccord 55 %, zone neutre 0,18, variation maximale d'objectif de 0,25 par décision. Un unique objectif de portefeuille agrège les scores équipondérés. Maintien est absence d'ordre (pas un rééquilibrage gratuit). La borne de variation d'objectif n'est pas une borne du turnover effectivement rempli. Ablations de chaque poste sur le même calendrier, même coût, mêmes prix ; la couverture diminue et les autres poids d'origine ne changent pas. Scénario de conflit construit pour tester le diagnostic, pas pour optimiser son PnL.

Les adaptateurs réels restent à développer et vérifier point-in-time : X, publication macro/révisions, net spot/perp par compte, signaux historiques des ligues. Le moteur linéaire refuse Polymarket : il faut une exécution séparée, avec spread, frais, issues/settlement et preuves causales spécifiques.

Disponibilité future : surveillance déterministe locale continue ; modèle local (Ollama si déjà présent et disponible) pour les tâches bornées ; appels premium déclenchés par événement avec budget, timeout/429 => règle de secours clairement identifiée ou HOLD. Pas de clé client, aucune dépense illimitée, aucune décision fictive attribuée à un modèle. Aucun adaptateur de fournisseur exécuté ici.

## Second essai authentique : Claude dans T3

Huit décisions successives dans la conversation isolée « Décision de position fictive », le 23 décembre 2026 à 20h23–20h25 environ (heure locale). T3 affiche Claude Opus 5.6 Medium ; identifiant API/version exacte et usage de tokens inconnus. Contrôle assisté, pas autonome. Les huit prompts exacts et leurs empreintes sont stockés ; réponses reproduites telles qu'affichées sous JSON normalisé. Claude a reçu les nouvelles clôtures par tranches, pas les deux résumés d'articles, et une limite de cible de ±0,5. Les comparaisons entre modèles sont **descriptives, pas un test à protocole identique**. Les mêmes prix synthétiques, dates, capital et frais sont utilisés.

`node scripts/research_agentic_replay.mjs public/agentic-claude-demo.json` : 8 exécutions, 9867,63 USD (−1,323745 %), drawdown maximal 1,819403 %, frais 10,995396 USD. Cash/passif/momentum sont inchangés. Claude perd davantage que Dot sur cette seule bande. Deux erreurs dans son raisonnement sont conservées : le comptage contradictoire des baisses à l'observation 8 ; coût supposé nul à l'observation 5 alors que la dérive du poids implique un petit rééquilibrage. Le moteur, et non le texte du modèle, fixe les coûts réels simulés.
