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

## Critique indépendante et seconde passe

Relecture par Codex sur captures de la première passe (Antigravity n'a pas répondu : quota épuisé). Notes sur 10, dans l'ordre originalité, lisibilité, cohérence, mobile : vitrine 8, 6, 7, 5 ; terminal 5, 7, 6, 6. Ces notes n'ont pas été redemandées après correction.

| Reproche | Correction |
| --- | --- |
| On perd le fil pendant la plongée | Jauge permanente : 195 au laboratoire, 25 en simulation, 6 en sélection, 0 en place |
| La coupure n'est pas expliquée dès l'ouverture | Seuil d'admission 1,15 tracé et nommé sur le premier filtre |
| Le mur des noms ne prouve rien seul | « Désillusions » : trois stratégies très bien notées au laboratoire, puis perdantes sur prix observés |
| Films illisibles sur téléphone | Trois films retournés à 390 px |
| Accueil : le verdict repousse le graphique | Bandeau compacté ; le cours commence dans le premier écran à 1440 px |
| Ligues générique | Parcours en quatre étapes, compté dans le registre |
| Page qui saute au chargement | Place réservée : labo 0,558 → 0,001 ; accueil sous 0,1 |

Point écarté : la marge en pourcentage de l'observateur de défilement, jugée fausse par Codex, est correcte (elle se rapporte à la hauteur pour le haut et le bas).

Reste générique : le studio, retouché seulement dans ses titres, et les longues tables des ligues.

## Captures

- `v1-v2-accueil-1440.png`, `v1-v2-labo-1440.png`, `v1-v2-mobile-390.png`, `v1-v2-mobile-360.png` : V1 (`d0f7551`) et V2 sur les mêmes données.
- `vitrine-1440.png`, `vitrine-mobile.png` : la vitrine n'existait pas en V1.
- `vitrine.mp4` : défilement de la vitrine, 27 s, sans son.
- `pistes-1440.png` : section « Pistes explorées ».

## Pistes explorées : d'où viennent les statuts

Sept lignes suivent le registre à chaque visite (`Crible.TRAILS`) : « En cours » si une version au moins est encore en lice, « Rejeté » si toutes sont tombées. Un même essai peut relever de deux pistes, donc aucun compte n'est affiché. Les huit autres sont relevées à la main le 26/12/2026 :

| Ligne | Source |
| --- | --- |
| Multi-actifs, Résiduel, Presse | B2, B4, B5 (`docs/research/`, branche `research/b6-selection`) |
| Agents, en rejeu | B1, B3, B6.1 (même branche) |
| Agents, en direct | page Labo agents |
| Météo | `paper/zephyr.json` : premier modèle rejeté le 25/12, second encore en simulation |
| Grands comptes, Prop firms | `REGISTRE_RECHERCHE.md` (même branche) ; chiffres rapportés ou synthétiques |
