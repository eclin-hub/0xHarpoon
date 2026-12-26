# V2 : deux directions, un choix

Point de retour : V1, commit `d0f7551`.

**A. Le crible.** 195 fils en Three.js, un par stratégie du registre. Ils arrivent en désordre, passent quatre filtres et sont coupés là où la stratégie a échoué. La page part d'un gris de brume et descend jusqu'au graphite du terminal. Titres très étroits, un seul rouge. Le titre est le résultat réel : « 195 stratégies. Zéro retenue. »

**B. Le journal de bord.** Une page de quotidien financier : colonnes serrées, relief en courbes de niveau tiré des corrélations entre actifs, dépêches datées, gravures. Aucune 3D, tout repose sur la mise en page.

| Critère (sur 5) | A. Crible | B. Journal | Pourquoi |
| --- | ---: | ---: | --- |
| Originalité | 5 | 3 | Le motif de A n'existe qu'avec ce registre. Celui de B va à n'importe quel produit de finance. |
| Lisibilité | 4 | 5 | A doit protéger le texte des fils ; B est du texte. |
| Cohérence avec le terminal | 5 | 3 | Le crible devient aussi un graphique utile dans le terminal. |
| Mobile | 4 | 3 | Un canvas se recadre ; des colonnes serrées s'effondrent en liste. |
| Performance | 3 | 5 | A charge 136 Ko de plus (gzip) et utilise la carte graphique. |
| **Total** | **21** | **19** | A retenu. Notes attribuées par l'auteur, avant réalisation de A ; B n'a pas été maquetté. |

## Ce qui vient des données, ce qui est illustratif

- Données : nombre de fils, hauteur au premier filtre (facteur de profit au laboratoire, échelle logarithmique bornée), profondeur (ordre d'arrivée), filtre où le fil s'arrête, nom et état au survol.
- Illustratif : l'ondulation, la courbure de la chute, la distance exacte parcourue entre deux filtres. La page le dit sous le titre.

## Ce que les références ont changé

- `taste-skill` : un seul sujet dans l'ouverture, un paragraphe court, pas de surtitre en capitales, pas de trio de cartes, couleur prise au sujet (le fil coupé), chaque section avec sa propre mise en page.
- `gsap-skills` : une seule chronologie attachée au défilement, `scrub`, `matchMedia` pour l'écran en perspective, transformations plutôt que dimensions, `refresh` après le chargement de la police.
- `three.js` : un canvas, trois matériaux, géométrie fusionnée (six appels de dessin au plus), animation calculée sur la carte graphique.
