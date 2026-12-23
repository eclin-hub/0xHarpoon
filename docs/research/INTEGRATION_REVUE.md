# Intégration de revue : cohorte v2, interface v2, intake vidéo (23/12/2026)

Branche `review/integration-p0-ui-video` = `review/cohort-witness-wired` f74a843 (contient déjà l'interface
`review/whale-terminal-cohort-v2` fedfdb5) + `review/video-ideas-intake` ee1b222. Fusion sans conflit : l'intake n'ajoute que
quatre fichiers neufs. Pas de demande de fusion dans `main` tant que P0 n'est pas résolu.

## Vérifié (`test/integration_revue.test.mjs`)

| Point | Résultat |
|---|---|
| Vue produite par le vrai moteur, lue par le vrai module d'interface | douze comptes affichés, source v2, aucune valeur cassée |
| Champs `history`, `warmup`, `scoredTrades` | publiés par le moteur, **pas lus par l'interface** |
| Version 1 | la cohorte n'écrit que ses quatre fichiers ; aucun chemin d'écriture vers la v1 |
| Promotion | la ligue passée à la cohorte ressort identique |
| Intake vidéo | relié ni au moteur, ni aux pages, ni aux workflows, ni à la publication |

La v1 n'est gelée qu'après fusion : `main` la fait encore avancer à chaque cycle.

## À compléter dans l'interface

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
- Le résultat dépend de l'ordre des lignes dans un cas de conflit croisé : corrigé dans `review/video-intake-order`.
