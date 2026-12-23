# Intégration de revue : cohorte v2, interface v2, intake vidéo (23/12/2026)

Branche `review/integration-p0-ui-video` = `review/cohort-witness-wired` f74a843 (contient déjà l'interface
`review/whale-terminal-cohort-v2` fedfdb5) + `review/video-ideas-intake` ee1b222. Fusion sans conflit : l'intake n'ajoute que
quatre fichiers neufs. Pas de demande de fusion dans `main` tant que P0 n'est pas résolu.

## Vérifié (`test/integration_revue.test.mjs`)

| Point | Résultat |
|---|---|
| Vue produite par le vrai moteur, lue par le vrai module d'interface | douze comptes affichés, source v2, aucune valeur cassée |
| Champs `history`, `warmup`, `scoredTrades` | publiés par le moteur, lus par l'interface depuis `review/p0-cutoff-ui-registry` |
| Version 1 | la cohorte n'écrit que ses quatre fichiers ; aucun chemin d'écriture vers la v1 |
| Promotion | la ligue passée à la cohorte ressort identique |
| Intake vidéo | relié ni au moteur, ni aux pages, ni aux workflows, ni à la publication |

La v1 n'est gelée qu'après fusion : `main` la fait encore avancer à chaque cycle.

## Complété dans l'interface (`review/p0-cutoff-ui-registry`)

Fait : les trois champs sont affichés et les tests `todo` sont devenus bloquants. Constat d'origine :

`views6.js`, `d2Match()`. Les trois tests correspondants sont marqués `todo` : visibles, non bloquants.

- `scoredTrades` et `warmup` : le tableau montre tous les trades et leur rendement, y compris ceux de l'amorçage, que le bilan
  exclut. Un lecteur peut prendre pour un résultat ce qui n'en est pas un. Afficher `scoredTrades / trades`, et
  `warmup.ready / warmup.series` séries prêtes ; tant que `scoredTrades` vaut 0, écrire « amorçage » à la place du rendement.
- `history` : afficher le statut et les défauts connus à côté de l'archive v1 (liste `{scope, file, status, defects}`).

## Chaîne d'import vidéo

```sh
node scripts/video_ideas.mjs --input=<dossier hors dépôt>/harpoon-ideas.jsonl                      # revue sur la sortie standard
node scripts/video_ideas.mjs --input=<...>/harpoon-ideas.jsonl --output=<...>/video_ideas_review.json  # fichier neuf seulement
node --test test/video_ideas.test.mjs test/integration_revue.test.mjs                              # lignes synthétiques
```

Smoke synthétique : 10 lignes, 3 admises, 1 doublon, 6 refusées (date future, URL locale, champ en trop, deux contenus sous un
même identifiant, JSON cassé). Même une ligne marquée « approved » avec `promotion_allowed: true` ressort en hypothèse, non éligible.

Limites :

- L'export réel (40 idées, 24 admises, 16 en quarantaine, 0 éligible selon Boussole) n'a été ni lu ni rejoué ici.
- L'empreinte de l'exportateur Python n'est pas recalculée ; seuls son format et ses conflits sont contrôlés.
- `chronology_ready` dit que les dates sont précises, pas que l'idée est vraie ou testable.
- La sortie peut être écrite dans le dépôt hors de `data/` : choisir un dossier extérieur. `.gitignore` couvre les deux noms de fichiers.

Corrigé dans `review/video-intake-order` (intégré à `review/cohort-global-resolution`) : une ligne pouvait être admise ou refusée
selon l'ordre du fichier quand un conflit d'identifiant croisait un conflit d'idée. Les conflits se jugent maintenant fichier lu.

## Contre-expertise de f74a843 (`review/cohort-global-resolution`)

| Constat | Correction | Test |
|---|---|---|
| Marché résolu et prouvé, rouvert par un compte qui ne le tenait pas | registre `resolved` commun aux douze comptes ; après règlement, le marché disparaît des marques, des barres, des signaux et de l'univers | cinq comptes réglés à 1, le sixième n'entre jamais, même sur des cotes postérieures ; sans preuve valide, il entre |
| Témoin temporel « mesuré » sur deux cotes pour 400 h | cote de l'heure ou de l'heure d'avant, sinon inconnue ; actif écarté sous 95 % d'heures connues ; un décalage ne compte que si tous ses prix sont connus | cas exact : `insuffisant`, p null |
| Doublon écrit deux fois dans un même lot du journal | une seule ligne ; contenu différent : conflit | cas exact |

Une seconde preuve qui contredit la première ne règle rien : la position reste ouverte, décision humaine.

**Prix à payer** : le témoin parlera rarement. Dans le calibrage (700 h, 1 000 mondes par cas), sans trou il garde 5,2 % de faux
positifs pour 5 % annoncés et 82,8 % de puissance ; avec une seule panne commune de 6 h, il refuse tous les mondes. Sur l'état
public du 23/12, la plus longue panne des 14 derniers jours vaut 9,6 h pour la série de perp médiane, et 22 % des heures
Polymarket sont inconnues. Il restera donc « insuffisant » tant que les relevés horaires ne sont pas continus.

### Heures manquées comblées (`review/witness-public-candles`)

Pour les perps, les heures sans relevé viennent de l'ouverture de la bougie horaire publique Hyperliquid ; nos relevés restent
partout ailleurs, donc à chaque entrée réelle. Couverture des 14 derniers jours : 63 perps sur 64 sans aucune heure manquante,
contre 4 avec nos relevés seuls ; 0,01 % de nos 18 259 relevés sortent de la bougie de leur heure (à 0,1 % près).

| Calibrage, seuil 5 %, 2 × 1 500 mondes, dix pannes de 6 h | p ≤ 5 % |
|---|---|
| Sans signal | 5,0 % et 5,1 % |
| Sans signal, tendance commune | 4,6 % et 5,3 % |
| Sans signal, objectif serré | 5,5 % et 5,9 % (5,3 % et 5,6 % sans panne) |
| Signal 0,1 écart-type par heure | 79 % et 78 % |

Rejeté : remplacer tous les relevés par des clôtures de bougies. L'entrée rejouée glisse d'une heure au plus et les faux positifs
montent à 6,2–7,5 % quand l'objectif est serré. Polymarket garde ses seuls relevés : son témoin restera souvent « insuffisant ».
Les bougies ne sont demandées qu'au cycle horaire, pour les comptes d'au moins 30 trades propres. Le tick rapide garde le dernier
témoin avec son heure (`timing.at`).

## Contre-expertise de f46ad73 (`review/p0-cutoff-ui-registry`)

| Constat | Correction |
|---|---|
| Une cote postérieure à l'arrêt, dans la même heure, faisait passer p de 1 à 0,0033 et le gain de 0 à 3 000 $ | aucun relevé postérieur à l'arrêt ; bougies closes seulement ; cas exact en test |
| Bougie à cheval sur l'entrée ou la détection comptée comme contact du stop | contact inconnu, ni prouvé ni exclu |
| Résultat dépendant de l'ordre des lignes | moyenne par événement, tri fixe |
| Au-delà de douze marchés Polymarket tenus sans cote récente, les derniers n'étaient jamais relus, donc jamais réglés (trouvé ici) | tour de rôle horaire (`review/resolution-rotation`) |
| Interface simplifiée dbf9839 | intégrée sans conflit : match et météo dans l'archive repliée, historiques inchangés |
