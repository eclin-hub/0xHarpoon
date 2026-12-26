# DESCENT — alternative direction artistique

Branche expérimentale, sans fusion de la version publique. Refonte de la couverture HADAL après rejet utilisateur : priorité à une signature identifiable, pas à l'accumulation de décoration.

## Concept retenu

Deux photographies originales générées spécifiquement pour le projet ; aucune image de banque d'images, aucun visuel de jeu ni fiche technique d'arme. A représente une sculpture de harpon argenté dans un tourbillon d'eau monochrome ; B une trace de courant et un atlas plus abstrait. Les **deux maquettes ont été rendues dans Edge** à 1440 et 390 px, puis comparées avant intégration. La revue a préféré A : identité plus forte, harpon reconnaissable à petite taille, lecture immédiate. B a inspiré la hiérarchie des données.

| Concept | Bureau | Téléphone |
|---|---|---|
| A, immersion photographique | [1440](concept-a-1440.png) | [390](concept-a-390.png) |
| B, atlas | [1440](concept-b-1440.png) | [390](concept-b-390.png) |

La version finale n'est pas la maquette : le titre est plus mesuré, l'avertissement PAPER précède le bouton, l'image s'adapte au téléphone et les chiffres réels sont dans un bandeau indépendant. Le CTA est immédiatement accessible ; le terminal ne charge pas l'image ou ce script.

## Rendu final

- [Bureau 1440](hero-1440.png)
- [Mobile 390](hero-390.png), [mobile 360](hero-360.png)
- [Registre interactif sur mobile](survey-open-390.png)
- [Terminal mobile](terminal-390.png), [Labo agents](agents-390.png)
- [Comparaison](comparison-pins-1440.png), [3D utile](immersion-3d-simulation-1440.png)
- [Rapport QA brut](qa.json), [résumé tests](test-summary.txt)

L'identité monochrome ne supprime pas les couleurs sémantiques de risque/gain/perte dans le terminal. La photographie est une illustration, **pas** un indicateur. Les nombres du registre sont lus comme précédemment : 195 étudiées, 178 rejetées, 17 encore suivies, 0 en place dans le relevé du 25 décembre. 11 avant simulation, 4 en simulation, 2 sorties de sélection encore suivies. La coupe desktop indique la dernière étape documentée ; les barres mobiles sont cumulatives. La rose et les comparaisons restent interactives ; les éléments absents restent ND. Aucun chiffre n'est codé en dur dans la vitrine.

## Trois références utilisées

- [Taste Skill](https://github.com/Leonxlnx/taste-skill) : direction avant code, comparaison de deux compositions réelles, un seul sujet dominant, contrôle de navigateur et recadrage mobile.
- [GSAP Skills](https://github.com/greensock/gsap-skills) : séquence opt-in finie de 6,6 s sur l'image, transformations uniquement, arrêt immédiat, hors écran et en arrière-plan, respect de la préférence mouvement réduit.
- [Three.js](https://github.com/mrdoob/three.js) : conservé dans la vue en perspective des étapes réelles, à la demande. Aucun WebGL nécessaire pour afficher l'identité, les comptes ou le terminal. Pas de nouvelle bibliothèque ni de CDN.

## Contrôles

Build hors ligne depuis le relevé public existant : `node scripts/snapshot.mjs --site --reuse`. Tester : `node --test`. Contrôle de navigateur : `node scripts/qa-descent.mjs`.

Les cinq routes principales sont contrôlées à 360, 390 et 1440 px, avec validation des dimensions de chaque compte, CTA 48px et avertissement visible, registre (195 marques uniques), catégories exclusives/cumulatives, comparaison, deep link, événements tactiles, 3D optionnelle, activation/arrêt de l'animation et repli ND en cas de donnée absente. La QA n'est pas une nouvelle collecte ; ni rendement ni méthode de trading n'ont été modifiés. Edge émulé, aucun iPhone physique ni mesure énergétique prolongée. La note esthétique reste subjective.
