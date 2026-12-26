# HADAL — registre ouvert

Une direction artistique monochrome, conçue après le rejet des versions Instrument et ABYSS. Le registre et le terminal sont le produit; l'illustration n'est pas une donnée.

## Ce qui change

- Noir réellement neutre, blanc, sérif éditoriale pour la présentation, navigation sans cyan ni or. Les rouges et verts restent réservés aux résultats et aux statuts où ils ont un sens.
- Harpon argenté dans une vue originale sous la surface, distincte du graphique. L'image est une illustration originale générée pour ce projet, pas une photographie de marché ni une source de données. Le fichier desktop (63 684 octets) et le fichier mobile (29 330 octets) sont locaux; pas de CDN. Matière, ombre et lumière, sans décor tropical ou accessoire de jeu.
- La coupe documentaire est dessinée à partir du registre : un signe par stratégie sur le bureau, position horizontale selon le rang chronologique et profondeur selon la dernière étape documentée. Trois petites rangées anti-chevauchement ne codent aucune variable supplémentaire. Une sélection au clavier ou au pointeur ouvre la fiche réelle.
- Sur téléphone, pas de 195 micro-cibles à toucher : quatre barres cumulatives, puis détail dépliable et sélecteur d'essai. Le CTA, le risque fictif et les compteurs apparaissent avant l'illustration; aucune animation obligatoire.
- La sonde polaire, la comparaison A/B et la véritable perspective Three.js du registre restent disponibles à la demande. GSAP réalise une transition photographique courte, non bloquante, uniquement sur grand écran; mouvement réduit respecté. Aucun modèle d'objet 3D inutile n'est chargé à l'accueil.
- La recherche actuelle n'est pas présentée comme une stratégie gagnante. Les statuts ND restent ND, notamment si le registre ne répond pas.

## Revue critique

Les trois orientations envisagées : cartographie hadale, coupe sous la surface, macro acier noir. Le choix de la coupe a été révisé en plusieurs passes indépendantes : critique Terra des captures, Gemini Helium sur le brief, Claude Opus 5.6 sur les captures puis la seconde passe. Les retours convergents étaient précis : image ABYSS trop proche de la fantasy, harpon trop discret dans une première version HADAL, chevauchement de marques, priorité mobile, ambiguïté des comptes. La dernière direction a bénéficié d'une revue visuelle favorable; cela ne prétend pas constituer une mesure objective de goût.

Références : [taste-skill](https://github.com/Leonxlnx/taste-skill), [gsap-skills](https://github.com/greensock/gsap-skills), [three.js](https://github.com/mrdoob/three.js). Rendu Three.js uniquement là où la perspective montre les vraies observations; bibliothèques locales et licences conservées.

## Les chiffres effectivement lus lors de la capture

Registre arrêté au 25/12/2026 UTC : **195 étudiées = 178 rejetées + 17 encore suivies + 0 en place**. Les 17 : 11 avant simulation, 4 en simulation, 2 sorties de sélection encore suivies. Cohortes historiques cumulées : 195 au laboratoire, 25 ayant atteint la simulation, 6 ayant atteint la sélection, 0 en place aujourd'hui. Ce ne sont pas les milliers d'essais de recherche historiques; le périmètre est celui du seul registre publié.

![Vitrine bureau](hero-1440.png)
![Vitrine mobile](hero-390.png)
![Inspection mobile](survey-open-390.png)
![Crible 3D sur le registre](immersion-3d-1440.png)
![Terminal mobile](terminal-390.png)
![Laboratoire agentique](agents-390.png)

## Vérification

- Build hors ligne; 570 tests de non-régression.
- QA Edge : 5 routes × 3 largeurs, contrôle des 195 identifiants, classes et étapes, du statut exhaustif, de la position de PAPER/CTA, de la sélection clavier/tactile et de son lien, navigation terminal et agents, filtre et comparaison A/B, vue Three.js facultative, données absentes et préférence mouvement réduit.
- Les captures sont prises sur Edge émulé, pas sur un iPhone physique ou Safari. Pas de promesse de FPS, de performance financière, ni aucun ordre réel.
- Le script `scripts/check-hadal-neutral.py` mesure la proportion de pixels dont la saturation HSV est inférieure à 8 % (0 pour le noir pur). Le contrôle s'applique à l'accueil, non aux graphiques qui codent effectivement gains/pertes.

Neutralité mesurée (saturation HSV < 8 %) : **100,000 %** à 360 et 390 px, **99,841 %** à 1 440 px. Le filtre monochrome est limité à la couverture et à son en-tête pour éliminer les franges colorées de l'anticrénelage Edge; les graphiques financiers et leurs couleurs sémantiques ne sont pas filtrés. La suite fonctionnelle complète a précédé ce dernier ajustement cosmétique; les trois captures ont été reprises après cet ajustement.
