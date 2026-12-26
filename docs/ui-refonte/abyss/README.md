# ABYSS — nouvelle direction artistique, branche expérimentale

La vitrine n'est ni un passage obligé, ni une promesse de rendement. Le terminal reste accessible directement.

## Intention et réalisation
- Identité fond marin, cyan bioluminescent, métal, objet sculptural reconnaissable et logo commun; les signes négatifs gardent leur couleur rouge.
- Réel objet 3D original, purement artistique, en unités de scène arbitraires. Three.js : matériaux métalliques, réflexion de l'environnement, éclairage, neige marine et silhouettes animées. Le fond lointain est une illustration originale (générée pour ce projet), intégrée en texture; ce n'est pas entièrement une scène 3D.
- La première passe 3D procédurale était trop plate. Remplacée par le décor hybride, avec une vraie matière, des profondeurs et des cadrages adaptés. Deuxième passe après inspection du téléphone : poster plein cadre, silhouette entière, contraste du terminal et espaces typographiques corrigés.
- GSAP et ScrollTrigger : animation finie de 12 secondes, légère variation de profondeur au défilement; ni verrouillage du scroll ni animation permanente. Arrêt hors écran, en arrière-plan et sur demande; poster immédiat sans WebGL. Téléphone : animation volontaire, jamais imposée. Préférence mouvement réduit respectée.
- Inspiration : [taste-skill](https://github.com/Leonxlnx/taste-skill) pour la hiérarchie, la composition asymétrique et la retenue; [gsap-skills](https://github.com/greensock/gsap-skills) pour un mouvement contrôlé; [three.js](https://github.com/mrdoob/three.js) pour le rendu. Bibliothèques tierces figées et livrées localement; voir le README vendor.

## Preuves
Captures Edge (rendu logiciel WebGL en test, pas une mesure de FPS). Les données de la capture proviennent du registre réellement présent le 25/12 : 195 étudiées, 178 rejetées, 0 en place. Ce nombre n'est pas la totalité des variantes de recherche historiques.

![Vitrine bureau](hero-1440.png)
![Vitrine mobile](hero-390.png)
![Sonde et crible](signature-1440.png)
![Terminal](terminal-390.png)
![Labo agents](agents-390.png)

- 569/569 tests automatisés réussis, build offline.
- QA navigateur : cinq routes × trois largeurs (360, 390, 1440), aucune erreur JavaScript, pas de débordement horizontal; menu et contrôles marché, filtre de sonde, comparaison de deux essais, liens précis, clavier et événements tactiles.
- Animation WebGL bureau, activation volontaire mobile et arrêt de rendu contrôlés. Mode mouvement réduit, données manquantes (ND) et contrôles désactivés également testés.
- Les limites : Edge émulé, pas de vrai iPhone/Safari ni mesure énergétique longue; la scène est artistique, pas une donnée. Aucun nouvel alpha certifié. Aucun ordre réel.

Les scripts de génération et de QA sont dans scripts/. Les changements ne concernent ni les règles de trading ni les résultats.
