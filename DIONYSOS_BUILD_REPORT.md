# Project Dionysos — Rapport de construction

*Thermodynamic Clock, Predator-Prey Ecology & Adversarial Red-Team Engine*, construit par-dessus Project Chimera —
0xHarpoon, 2 décembre 2026.

Données : branche `state`, copie de **2026-12-02 02:07 UTC**. Contraintes de production respectées :
- **zéro dépendance** (JS pur) ;
- **zéro appel LLM supplémentaire** : le Saboteur est entièrement déterministe ;
- budget de tokens tenu (qwen ≤ 900, gpt-oss 1 400, dossier ≤ 2 500, ce qui est testé) ;
- aucune position ni aucun capital modifié.

Validation :
- **237 tests sur 237 au vert** : les 226 existants plus 11 nouveaux dans `test/paper/dionysos.test.mjs` ;
- `node --check` : OK sur tout le dépôt ;
- dry-run complet sur l'état de production : aucun problème signalé.

| Module | Rôle |
|---|---|
| `lib/paper/thermodynamics.mjs` | Production d'information, température, temps intrinsèque τ, entropie de Shannon, Hurst R/S corrigé, règles de phase |
| `lib/paper/predator_prey.mjs` | État écologique horaire (OI, profondeur L2, funding), `trap_score` Lotka-Volterra, veto prédateur, amplification contrarienne |
| `lib/paper/red_team.mjs` | Saboteur : 5 attaques, veto / taille ÷ 2, journal cumulé |
| `lib/paper/immune_evolution.mjs` | Autopsie des 5 pires trades, antigène, descendant Gen-4 vacciné (protocole 35 graines) |
| Moteur (`blueprint*.mjs`, `league_engine.mjs`) | Portes `hurst_gate`, `entropy_gate`, `trap_veto` (D1 et D2) ; autopsie gardée à la relégation |
| `public/chimera*.js` | Sous-panneau « Dionysos · Physique, Écologie & Red-Team » dans l'onglet Chimera |

---

## 1. Horloge thermodynamique et transition de phase

**Information produite par barre horaire :**

`I = log₂(1 + z_r²) + ½·log₂(1 + z_OI²) + ½·log₂(1 + z_PM²)`

- z_r : rendement normalisé sur 168 h ;
- z_OI : variation d'open interest normalisée (historique `ecology_state.json`) ;
- z_PM : saut moyen des cotes Polymarket liées à l'actif (marchés à seuil lus par Chimera).

`log₂(1 + z²)` est une surprise robuste aux queues épaisses : environ 0,5 bit pour une heure banale, 3 à 5 bits pour un choc.

**Température** = information des 6 dernières heures / moyenne sur 168 h.

| Température | Classe |
|---|---|
| < 0,6 | FROZEN |
| < 0,85 | COLD |
| ≤ 1,3 | WARM |
| ≤ 1,8 | HOT |
| au-delà | **CRITICAL_SURGE** |

**Temps intrinsèque** τ₂₄ = heures d'information réellement écoulées pendant les 24 heures d'horloge. En CRITICAL_SURGE,
l'échelle de lookback recommandée est `clamp(1/T, 0,35, 1)`. Entropie de Shannon des 24 dernières heures : 8 classes de
z, normalisée.

**Hurst R/S corrigé (Anis-Lloyd-Peters).** `H = 0,5 + pente(log R/S − log E[R/S])` sur les échelles 8 / 16 / 32 / 64.
Calibration mesurée (médiane de 20 séries AR(1) de 256 points) :

| φ | −0,6 | −0,3 | 0 | +0,3 | +0,6 |
|---|---|---|---|---|---|
| H | 0,33 | 0,42 | 0,46 | 0,55 | 0,62 |

La relation est monotone. Le bruit blanc tombe bien dans la zone « bruit », et la dispersion d'échantillonnage est d'environ ±0,05.

**Règles de phase (`thermoVeto`, livre Paper) :**
- NOISE (0,42 ≤ H ≤ 0,58) : conviction minimale **+ 8** (68 en régime normal) ;
- BALLISTIC (H > 0,62) : pas d'ouverture contre la tendance 7 jours ;
- CRYSTALLINE (H < 0,42) : signalé aux votants (`hurst`, `temp`, `trap_score` dans les métriques des candidats, règle
  d'une ligne ajoutée à `SPECTRAL_RULES`).

**Côté ligues.** Le gel des signaux de cassure en marché froid est une **porte opt-in**, `entropy_gate` : appliquer ce gel
d'office aux stratégies D2 aux paramètres gelés aurait modifié leur comportement en pleine période d'observation.

**Mesure du 02/12 sur les données de production :**

| Actif | Température | τ₂₄ | Hurst | Phase |
|---|---|---|---|---|
| BTC | WARM / HOT | 36 h | 0,41 | **Cristallin** |
| ETH | WARM | 33 h | 0,40 | **Cristallin** |
| SOL | WARM | 33 h | 0,41 | **Cristallin** |
| HYPE | COLD | 21 h | 0,46 | Bruit |
| NVDA | WARM | 49 h | 0,49 | Bruit |
| Brent | **FROZEN** | 48 h | 0,49 | Bruit |

Les majeurs crypto sont **anti-persistants**. C'est cohérent avec l'autopsie d'hier : en range, les trades contrariens gagnaient (+22 $).

## 2. Écologie des carnets : Lotka-Volterra

**Variables d'état :**
- proies X = profondeur des 10 niveaux L2 du côté par lequel le troupeau devrait sortir (bids pour des longs encombrés,
  asks pour des shorts) ;
- prédateurs Y = open interest, agressivité du funding, part de la cohorte liquidable à moins d'1 ATR (`liquidationWall`
  sur les baleines du relevé).

**Dynamique.** Taux de croissance sur 3 h, normalisés par leur historique. Les phases du portrait de phase :
PREDATOR_BLOOM, PREY_RECOVERY, PREDATOR_DECLINE, GRAZING. Le **point de bascule** est atteint quand ΔOI > +1,5 σ et
profondeur < −1 σ.

**Score.** `trap_score = −sens du troupeau × tanh((z_Y⁺ + z_X⁻)/3 + 1,5·mur + |funding annualisé|)`.
- +1 : piège à vendeurs (short squeeze) ; −1 : piège à acheteurs (cascade de longs).
- **`predatorVeto`** refuse tout ordre dans le sens du troupeau piégé dès |trap| ≥ 0,6, en lecture dynamique seulement.
- Un ordre contrarien face à un piège (|trap| ≥ 0,4) reçoit **conviction + 10 × |trap|**.
- Porte `trap_veto` pour les Blueprints (D2).

**Limite honnête : il n'existait aucun historique d'open interest.**
- `market_history.json` ne garde que des prix. `ecology_state.json` (non publié, 96 points horaires par actif) commence
  à se remplir au premier cycle en ligne.
- Avant 12 points (≈ 12 h), seule la **lecture statique** compte (funding, mur de liquidations) : intensité plafonnée à
  0,5, **jamais de veto**. Le panneau l'affiche (« lecture statique, historique d'OI en constitution »).
- La profondeur L2 n'est relevée que pour les actifs candidats du cycle (≤ 8 carnets, déjà chargés pour Chimera) :
  zéro appel réseau supplémentaire.

## 3. Saboteur Red-Team déterministe et immunité Gen-4

### 3.1 Saboteur (0 appel LLM)

Placé après le méta-ensemble, `spectralVeto`, `thermoVeto` et `predatorVeto`, juste avant `executeDecisions`.

| Attaque | Condition | Critique |
|---|---|---|
| Entropique | 0,45 ≤ H ≤ 0,55 et température COLD / FROZEN | non |
| Piège à liquidité | trap_score ≤ −0,4 pour un LONG, ≥ +0,4 pour un SHORT | **oui** |
| Longshot / illiquidité PM | issue achetée hors [0,12 ; 0,88], liquidité < 1 000 $ ou carnet sans vendeur | **oui** |
| Retard d'information | range_pos_7d ≥ 0,9 (≤ 0,1 en SHORT) et funding ≥ 30 %/an payé par ce côté | non |
| Corrélation fantôme | ≥ 2 positions du même sens sur des actifs chargés ≥ 0,3 sur le même facteur spectral | **oui** |

**Verdict :**
- 2 failles ou plus sans contre-signal cross-venue → **veto**, journalisé dans `refused` avec chaque faille ;
- 1 faille critique, ou 2+ avec contre-signal → **taille ÷ 2**. `executeDecisions` accepte un `sizeMult` qui ne fait que
  réduire : testé, il n'agrandit jamais.

Le journal cumulé (total, vetos, tailles ÷ 2, 60 derniers cas) vit dans `ecology_state.json` et est publié dans le panneau.

**Rejeu honnête sur les 31 trades clos du livre Paper** (contexte recalculé à chaque date d'ouverture) :

| Verdict | Trades | PnL réel |
|---|---|---|
| Laissés passer | 22 | −128,1 $ |
| Refusés par `thermoVeto` (marche aléatoire, conviction < 68) | 8 | −11,2 $ |
| Taille ÷ 2 (corrélation fantôme : short SOXL avec HYPE et SOL déjà shortés) | 1 | −64,2 $ → −32,1 $ |
| Veto Red-Team complet | 0 | — |

**Gain estimé : environ +43 $ sur −203 $.** C'est modeste. Le Saboteur n'aurait opposé aucun veto complet, faute de 2
failles simultanées et faute d'historique d'OI pour l'attaque « piège ». L'essentiel des pertes passées relève des règles
d'hier : shorts arbitrés rejetés et shorts tech bloqués en ROTATION. Les vetos de phase, eux, ont coupé des trades
globalement neutres : ils réduisent l'exposition au pile ou face plus qu'ils ne « sauvent » de l'argent.

### 3.2 Vaccination immunitaire Gen-4

À la relégation d'une stratégie D2, ses **5 pires trades sont conservés** (`e.autopsy`) avant que le carnet ne soit allégé.
Au même cycle, `immuneLibrary` :
- replace chaque perte dans son contexte physique d'ouverture (Hurst, température, tendance 7 j) ;
- élit l'**antigène** commun ;
- génère le descendant **Gen-4** : le parent inchangé plus une porte logique.

Antigènes : BALLISTIC_AGAINST_MR, CRYSTAL_AGAINST_TREND, COLD_MARKET, SURGE, NOISE. Le descendant porte `protocol: "35"`,
la source `immune` (hors quota externe) et ses parents. Un parent n'est vacciné qu'une fois.

**Démonstration sur l'état de production** (simulation, rien n'est écrit) :
- **Fama-MacBeth · Dérive des cotes** (PF 0,67) : les 5 pires pertes pointent **CRYSTAL_AGAINST_TREND** (2 sur 5 : une
  stratégie de tendance qui perd en régime anti-persistant) et SURGE (2 sur 5).
  - Le descendant reçoit `hurst_gate {0,5 – 1}`.
  - **Protocole 35 graines : échec, PF hors Labo 0,96.** Il serait éliminé en D1 : la vaccination ne qualifie rien sans
    preuve hors échantillon.
- GraphFactorStatArb (D3, non relégué ; à titre d'exemple) : antigène NOISE (4 sur 5). Descendant à 0,91, échec également.

### 3.3 Prototype Gen-4 « Dionysos · Hurst-Entropy Phase Transition Fade »

**Composition.** Retour à la moyenne (z-score de Bollinger 36 h, RSI 6, fade du momentum 6 h), uniquement :
- en régime **cristallin** (`hurst_gate` H ≤ 0,40) ;
- pendant une **poussée d'information** (`entropy_gate` T ∈ [1,05 ; 2,73]).

Thèse **pure** : aucun signal de cote Polymarket, ce qui est testé.

**Sélection.** 500 variantes, sélection sur le Labo et le hors-échantillon seulement ; la réserve et les graines neuves
servent au seul verdict. Une variante avec confirmation Polymarket (400 essais) donnait des résultats comparables
(PF hors Labo 1,23 à 1,32). La version pure a été retenue, conformément à la thèse.

| Jeu | Trades | PF | DD max | Survie |
|---|---|---|---|---|
| Labo D1 (5) | 67 | 1,161 | 4,2 % | 100 % |
| Hors échantillon (10) | 168 | 1,269 | 4,6 % | 100 % |
| Réserve (10) | 126 | 1,203 | **9,3 %** | 100 % |
| Neuves (10) | 167 | 1,650 | 3,2 % | 100 % |
| **Poolé hors Labo (30)** | **461** | **1,365** | 9,3 % | 100 % |

**Verdict : qualifié en D1Q** par le vrai `admitBlueprints` (protocole exigé). Sur la copie de production, il prend une
place en D2 au cycle suivant : la D2 favorise les familles les moins représentées.

**Ablation** (même Blueprint, 30 graines hors Labo) :

| Variante | PF | Trades | DD max | Survie |
|---|---|---|---|---|
| Complet | **1,365** | 461 | 9,3 % | 100 % |
| Sans `entropy_gate` | 1,318 | 675 | 7,5 % | 100 % |
| **Sans `hurst_gate`** | **0,952** | 1 783 | 13,9 % | **90 %** |
| Sans les deux | 0,984 | 2 521 | 12,3 % | 90 % |

**La porte de Hurst porte l'avantage.** Le même retour à la moyenne, non filtré, perd de l'argent et échoue à la survie.

**Réserves :**
- l'échantillon est modeste (461 trades sur 30 graines) ;
- le DD de 9,3 % sur la réserve frôle la limite de 10 % ;
- le labo est un générateur GJR-GARCH à régimes, pas le marché réel. La D2 tranchera.

## 4. Panneau « Dionysos · Physique, Écologie & Red-Team » (onglet Chimera)

Trois panneaux :
- **Horloge thermodynamique & Hurst** : température, T, τ₂₄, réglette de Hurst de 0 à 1 et phase, par actif majeur ;
- **Pièges Lotka-Volterra** : trap_score, sens du troupeau, phase, mention « lecture statique » tant que l'historique
  d'OI est court ;
- **Saboteur Red-Team** : ordres examinés, vetos, tailles ÷ 2, derniers cas avec leurs failles.

Données : section `dionysos` de `cross_venue_signals.json` (déjà publié). Modèle pur `ChimeraCore.dionysosModel`, testé
sur 4 entrées dégradées.

**Vérifié dans le navigateur** (serveur local, données réelles du 02/12) : 9 actifs, 6 troupeaux, journal affiché, aucune
erreur console. Le fichier temporaire de vérification a été supprimé.

## 5. Tests et production

- `test/paper/dionysos.test.mjs`, 11 tests :
  - Hurst (AR anti-persistant / bruit / persistant, monotonie, E[R/S]) ;
  - entropie (marché plat → FROZEN / COLD, choc → CRITICAL_SURGE, τ₂₄, contraction du lookback, apport de l'OI et des cotes) ;
  - règles de phase ;
  - bascule Lotka-Volterra (longs et shorts encombrés, calme, statique plafonnée) ;
  - état écologique (un point par heure, 96 au plus, non publié) ;
  - veto prédateur et amplification ;
  - Saboteur (5 attaques, veto, taille ÷ 2, contre-signal, journal) et taille ÷ 2 à l'exécution (jamais d'agrandissement) ;
  - portes du moteur ;
  - vaccination Gen-4 (autopsie, antigène, une seule fois) ;
  - prototype au protocole 35 graines et D1Q ;
  - panneau et repli.
- Tests existants mis à jour : nombre d'équipes Quant Vault 16 → 17 (`bivitesse`, `panel`).
- `node --check` : `lib/`, `lib/paper/`, `scripts/`, `test/paper/`, `server.mjs`, `public/*.js`. Il a attrapé une
  parenthèse en trop dans `public/chimera.js`, corrigée.
- **Dry-run** (`--dry-run --no-net --no-llm --no-x`) sur l'état de production : sortie 0, `problems` vide ;
  thermodynamique calculée sur 9 actifs ; Gen-4 qualifié et entrant en D2. Les pièges et le Saboteur sont inactifs dans
  ce mode : pas de marchés (OI) sans réseau, pas de vote sans LLM. Ils sont couverts par les tests unitaires.
- Coût : 0 appel LLM, 0 appel réseau supplémentaire.

### À surveiller après déploiement
1. `ecology_state.json` : l'historique d'OI dépasse 12 points vers +12 h, et la lecture des pièges devient dynamique.
2. Le journal du Saboteur dans l'onglet Chimera : ratio veto / ÷ 2 / passé, et PnL des trades réduits.
3. La D2 du prototype Gen-4 : DD à surveiller, puisqu'il frôlait 9,3 % au labo.
4. Fama-MacBeth le 07/12. En cas d'élimination, son descendant vacciné sera généré automatiquement, puis probablement
   éliminé au protocole 35 graines d'après la simulation.
