# Project Orpheus — Rapport de construction

*Acoustic L2 FFT, Lexical Zipf Panic & Polymarket Convexity Arbitrage*, par-dessus Chimera et Dionysos — 0xHarpoon,
2 décembre 2026.

Contraintes respectées :
- JS pur, 0 dépendance ;
- **0 appel LLM, 0 appel réseau supplémentaire** : posts X déjà collectés, carnets L2 déjà chargés pour les candidats,
  marchés déjà lus par `cross_venue.mjs` ;
- aucune position ni aucun capital modifié.

Validation :
- **244 tests sur 244 au vert** (+ 7 dans `test/paper/orpheus.test.mjs`) ;
- `node --check` : OK sur tout le dépôt ;
- dry-run sur l'état de production : aucun problème signalé.

Module : `lib/paper/orpheus.mjs`. Branchements : `red_team.mjs` (6e attaque), `scripts/paper.mjs` (section `orpheus` de
`cross_venue_signals.json`), panneau « Orpheus » de l'onglet Chimera.

## 1. Résonance acoustique L2 — `computeAcousticResonance`

**Méthode.** DFT (fenêtre de Hann) d'une suite numérique, appliquée à deux suites :
- les tailles des 20 premiers niveaux bid puis ask du carnet du cycle (échelles d'ordres et icebergs) ;
- les variations horaires du déséquilibre bid / ask d'`ecology_state.json`, quand au moins 16 points existent.

**Pureté harmonique** = énergie de la fondamentale et de ses 3 premières harmoniques / énergie totale. La fondamentale est
celle qui porte le plus d'énergie au-delà de ce qu'un spectre plat y mettrait, et elle doit elle-même porter de l'énergie.

**Verdict, par test de surrogats sans hypothèse de longueur** : la même suite est permutée 199 fois. Le verdict est
**MECHANICAL** au-delà du 97,5e centile des permutations et de 35 % de pureté.

**Trois corrections apportées en cours de route, toutes attrapées par les tests :**
1. Le seuil analytique comptait le facteur de bruit deux fois.
2. Une fondamentale en fréquence 1 « couvrait » tout le spectre (pureté 1 par construction).
3. Pour un iceberg de période 4, le pic le plus haut est l'harmonique de Nyquist, pas la fondamentale.

**Mesures :**
- sinusoïde pure : pureté 1, période exacte ;
- iceberg bruité (n = 40) : **199 détections sur 200** ;
- bruit blanc : **5 % de faux positifs** ;
- 6 ms par analyse.

Le capteur est **informatif** : il n'alimente aucun veto. Limite : le carnet n'est relevé qu'une fois par heure, et seulement
pour les candidats. On détecte donc des structures d'échelle dans le carnet ; un TWAP intra-horaire reste invisible tant
que l'historique horaire du déséquilibre est court.

## 2. Entropie lexicale et effondrement de Zipf — `measureCrowdHypnosis`

**Données.** Posts X déjà collectés (`x_cache.json` : 4 590 posts, étiquetés par ticker), fenêtre de 2 h.

**Mesures.** Tokens normalisés, puis :
- indice de Herfindahl (HHI = Σ pᵢ²) ;
- taux LZW (codes émis / caractères) ;
- pente de Zipf ;
- diversité.

**Correction de biais.** La première version comparait 2 h de texte à 24 h. Or HHI et LZW dépendent de la longueur du
corpus : 24 h se compressent mieux, d'où des « chutes » LZW de −40 à −60 %, pur artefact. La référence est désormais la
**médiane de tranches chronologiques de même taille** que la fenêtre récente. Rapports mesurés sur la production : HHI ≈ 1,
LZW ≈ 0, c'est-à-dire **tous les tickers LUCID**, ce qui est le bon verdict pour une journée ordinaire.

**`CROWD_HYPNOSIS`** : au moins 20 posts récents, HHI ≥ 2 × la référence et taux LZW en baisse d'au moins 15 %.

**Saboteur Red-Team : 6e attaque `HYPNOSIS_LOCK` (critique).** Elle frappe quand on entre dans le sens du discours hypnotisé
(biais ≥ 0,2, champ `bias` du collecteur). Seule, elle divise la taille par 2 ; avec une autre faille, c'est un veto. Testé
dans les deux cas, ainsi que l'absence d'attaque à contre-foule.

## 3. Convexité et monotonie inter-strikes Polymarket — `findPolymarketConvexityBugs`

**Groupes.** Marchés à seuil regroupés par actif, forme et échéance.

**Contraintes vérifiées :**
- `touch_down` / `below` : P croît avec le seuil ;
- `touch_up` / `above` : P décroît avec le seuil ;
- barrières à seuil égal : P croît avec l'échéance ;
- doublons (même seuil, même échéance) divergents.

**Seuil et couverture.** Violation au-delà d'1 point, avec une marge pour les arrondis flottants : un doublon BTC $55k à
0,545 contre 0,535 était signalé à tort au premier essai. Chaque bug donne la couverture qui coûte moins de 1 et paie au
moins 1 dans tous les scénarios.

**Résultat sur les cotes de production : 1 violation stricte.**

> **P(DOGE atteint 0,24 $) = 3,6 % > P(DOGE atteint 0,20 $) = 2,4 %**, ce qui est impossible : atteindre 0,24 implique
> d'avoir touché 0,20. Couverture OUI 0,20 $ + NON 0,24 $ : coût 0,988 pour un gain d'au moins 1.

Ce sont des cotes **affichées** (moyennes) sur des marchés longshot : l'écart acheteur / vendeur absorbe très probablement
ces 1,2 point. Le bug est réel au sens de la cohérence des prix, mais pas forcément exécutable. Le panneau le précise. Aucune
inversion d'échéance ni aucun doublon divergent au-delà d'1 point : les carnets BTC / ETH sont cohérents entre eux.

## 4. Panneau et intégration

**Onglet Chimera, nouvelle section « Orpheus · Acoustique, Lexique & Convexité » :**
- bugs de convexité, avec les deux marchés, l'écart, la couverture et son coût ;
- état de la foule par ticker (Hypnose / Lucide, HHI × la normale, variation LZW, mots dominants) ;
- résonance des carnets (pureté spatiale et temporelle, Mécanique / Organique).

**Saboteur.** Le panneau affiche désormais « 6 attaques ».

**Vérifié dans le navigateur** sur les données réelles : bug DOGE affiché, 8 tickers, repli « aucun carnet analysé ce
cycle », aucune erreur console. Le fichier temporaire de vérification a été supprimé.

**Tests (`orpheus.test.mjs`, 7) :**
- DFT : pic exact, identité de Parseval, sinusoïde contre bruit, sinusoïde bruitée ;
- échelle d'ordres périodique et oscillation TWAP du déséquilibre contre carnet irrégulier ;
- tokens, LZW, HHI et Zipf ;
- hypnose et lucidité (référence à taille égale, minimum de posts, posts périmés ignorés) ;
- inversion de strike, inversion d'échéance, doublon, tolérance flottante ;
- `HYPNOSIS_LOCK` : taille ÷ 2 seule, veto avec une seconde faille, rien à contre-foule ;
- modèle du panneau et repli.
