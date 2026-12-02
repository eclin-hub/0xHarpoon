# Project Chimera — Rapport de construction

*Cross-Venue Information Arbitrage & Spectral Regime Engine* — 0xHarpoon, 2 décembre 2026.

Données : branche `state`, copie de **2026-12-02 01:45 UTC**. Aucune dépendance ajoutée : JS / Node pur.
Aucune position ni aucun capital modifié. Plafonds de tokens inchangés : qwen ≤ 900, gpt-oss 1 400, dossier des votants ≤ 2 500 tokens.

Résumé des résultats :
- **226 tests sur 226 au vert**, dont 14 nouveaux dans `test/paper/chimera.test.mjs` ;
- `node --check` : OK sur tout le projet ;
- dry-run complet sur l'état de production : aucun problème signalé.

---

## 1. Architecture mathématique

| Module | Rôle |
|---|---|
| `lib/paper/cross_venue.mjs` | Probabilité neutre au risque côté Hyperliquid, spread informationnel ΔP, Z-score, lead-lag, candidats Polymarket |
| `lib/paper/spectral_regime.mjs` | PCA glissante (Jacobi), absorption systémique, rotation tech / crypto, branchements de risque du livre Paper |
| `lib/paper/bayesian_weights.mjs` | Poids des modèles votants par régime spectral (Bêta-binomial, Laplace, rétrécissement) |
| `public/chimera_core.js`, `public/chimera.js` | Panneau « Chimera » sur GitHub Pages (modèle pur testable + vue), repli gracieux |
| `synthetic_market.runProtocol35` | Protocole anti-surapprentissage 35 graines, exigé par les Blueprints `protocol: "35"` |

### 1.1 Arbitrage informationnel cross-venue

**Parseur.** Il lit les questions Polymarket à seuil sur un actif coté sur Hyperliquid : BTC, ETH, SOL, XRP, DOGE, HYPE,
BNB, ADA, LINK, SUI, ZEC, NVDA, Brent. Quatre formes :
- `touch_down` : « dip to $55,000 by… », barrière ;
- `touch_up` : « reach / hit $X », barrière ;
- `above` / `below` : « above $58,000 on December 2 », terminal.

Une capitalisation (« Nvidia market cap < $4.00T ») est convertie en prix par action (24,3 Md d'actions : approximation,
qualité de modèle réduite à 0,6). Les fourchettes « between » et les questions sans seuil chiffré (« all-time high ») sont
écartées. L'échéance vient du marché, sinon de la question (« by December 31, 2026 », « in December », « end of 2026 »).

**Probabilité Hyperliquid P_HL.** Mouvement brownien géométrique :
- dérive μ = −funding annualisé (le long paie le funding), bornée à ±50 %/an ;
- ν = μ − σ²/2 et b = |ln(K/S₀)|.

Les formules :
- terminal : `P(S_T > K) = Φ((ln(S₀/K) + νT) / σ√T)` ;
- barrière (premier passage) : `P(max ≥ K) = Φ((−b + νT)/σ√T) + e^{2νb/σ²} · Φ((−b − νT)/σ√T)`, en miroir pour un seuil bas.

**Volatilité réalisée multi-échelle.** Choix fait après mesure sur les données réelles. La vol horaire surestime
nettement la vol des horizons de jours ou de semaines, à cause du retour à la moyenne intrajournalier :

| Actif | σ 1 h | σ 4 h | σ 24 h |
|---|---|---|---|
| BTC | 61 % | 63 % | 48 % |
| ETH | 73 % | 74 % | 61 % |
| DOGE | 78 % | 75 % | 53 % |

On retient donc σ² = moyenne de σ²(4 h) et σ²(24 h). Avec la seule vol horaire, le premier essai signalait des écarts
de 15 à 19 points sur presque tous les marchés « dip » : c'était un biais du modèle, pas de l'alpha.

**Z-score.** `Z = ΔP / s(P)`, où s(P) combine trois sources :
- l'erreur type de σ (σ/√2n) ;
- la moitié de l'écart entre les estimateurs 1 h / 4 h / 24 h, comme risque de modèle ;
- un bruit de cote Polymarket de 2 points.

**Signal.** Il faut |ΔP| ≥ 5 pts et |Z| ≥ 1,5.
- ΔP > 0 → **LONG Non** ; ΔP < 0 → **LONG Oui**. Jamais de SHORT sur Polymarket.
- Espérance par dollar engagé = |ΔP| / prix de l'issue achetée.
- Confiance = (2Φ(|Z|) − 1) × qualité du modèle (barrière 0,8, terminal 0,9, capitalisation 0,6).

**Lead-lag (2 h).** Deux cas :
- *Polymarket mène* : la cote bouge de plus de 6 pts alors que P_HL, recalculé au prix d'il y a 2 h, ne l'explique pas.
  Signal LONG / SHORT sur le perp.
- *Hyperliquid mène* : le perp fait plus de 2,5 σ en 2 h, la cote (dans [0,15 ; 0,85]) bouge de moins de 2 pts, et P_HL
  bouge d'au moins 6 pts. Signal LONG Oui / Non.

**Branchement au livre Paper.**
- Les 2 inefficiences les plus sûres (confiance ≥ 0,6, cote de l'issue achetée dans [0,12 ; 0,88], un pari par marché,
  ni marché déjà tenu ni déjà candidat) entrent au dossier comme candidats `xvenue`. Elles passent le même vote et le
  même moteur de risque que les autres.
- Chaque candidat Hyperliquid reçoit `xv_bias` (−1 à +1) : à quel point Polymarket est plus haussier sur cet actif que
  la volatilité du perp ne le justifie.

### 1.2 Régime spectral

**PCA.** Matrice de corrélation des rendements horaires alignés sur l'heure (fenêtre 168 h) de BTC, ETH, SOL, HYPE,
XRP, DOGE, NVDA, SOXL, Brent et or si disponible. Valeurs et vecteurs propres par **Jacobi cyclique** : exact et stable
pour une matrice de 8 × 8, quelques dizaines de rotations.

**Absorption systémique λ₁/Σλ.** Au-delà de **72 %**, le régime est **`SYSTEMIC_HERDING`**. Effet sur le livre Paper
(`withSpectral`, qui resserre seulement) :
- taille maximale des nouvelles positions × 0,65, cumulée au régime macro ;
- au plus 2 positions du panier corrélé dans le même sens.

**Rotation inter-classes.**
- Le 2e vecteur propre est, sur nos données, **le pétrole seul** (Brent −0,996). On retient donc, parmi les facteurs 2
  et 3, celui qui sépare le mieux la tech de la crypto.
- `ROTATION` exige trois conditions :
  - une part de variance d'au moins 8 % ;
  - une séparation des charges d'au moins 0,5 ;
  - un **écart de blocs** d'au moins 0,15 (corrélation intra-blocs − corrélation crypto/tech).
- Cette dernière condition a été ajoutée après un test : sans elle, 5 actifs indépendants étaient classés « rotation »
  par un vecteur propre de bruit.
- En ROTATION avec une divergence tech positive (rendement 24 h normalisé tech − crypto), `spectralVeto` refuse les
  **SHORT sur actions / indices**. C'est la perte la plus lourde de l'audit du 02/12 : −161 $ sur 8 shorts tech.

### 1.3 Calibrateur bayésien des votants

Chaque trade fantôme clos du shadow book est rattaché au régime spectral **à son ouverture** (PCA recalculée à cette heure-là).

Pour un modèle × régime :
- `p = (gains + 1) / (n + 2)` (Bêta(1, 1), Laplace) ;
- référence du régime `p₀`, même lissage ;
- rétrécissement `k = n/(n + 8)` ;
- **multiplicateur = clamp(exp(3·k·(p − p₀)), 0,65, 1,35)**.

Ce multiplicateur incline les poids du classement dynamique, qui reste la base : même somme, plafond de 30 % conservé.

---

## 2. Exemples concrets sur les données actuelles (`state`, 02/12 01:45 UTC)

96 marchés à seuil lus, 89 valorisés (7 écartés : échéance à moins de 12 h), **3 inefficiences, 1 lead-lag**.

| Marché | P Polymarket | P Hyperliquid | ΔP | Z | Signal |
|---|---|---|---|---|---|
| Will Bitcoin dip to $57,500 in December? | 73,5 % | 83,9 % | −10,4 pts | −1,51 | LONG Oui (confiance 0,70) |
| Will Dogecoin reach $0.16 by Dec 31, 2026? | 9,6 % | ≈ 0 % | +9,6 pts | +4,78 | LONG Non (cote 0,90 : hors bande Paper) |
| Will XRP dip to $0.60 by Dec 31, 2026? | 10,5 % | 1,1 % | +9,4 pts | +3,30 | LONG Non (cote 0,895 : hors bande Paper) |

- **Lecture.** Les deux signaux « LONG Non » relèvent du **biais longshot** bien documenté : Polymarket paie 4 à 10 %
  des événements de queue que la volatilité du perp met près de 0 (DOGE ×2,7, XRP −37 % en un mois). L'espérance est
  faible (≈ 10 % par dollar) et immobiliserait du capital à 0,90 : la bande de cote du livre Paper les exclut, comme voulu.
  Seul le marché BTC $57,5k (cote 0,735) rejoint le dossier.
- **Lead-lag.** « Will XRP dip to $0.80 by Dec 31 » : la cote du Oui perd 9,3 pts en 2 h alors que le perp n'implique
  que +0,4 pt. Polymarket anticipe une hausse d'XRP : **LONG XRP**, confiance 0,45, sous le seuil d'action automatique.
- **Point à surveiller.** Le marché injecté porte un conditionId complété de zéros (`0x01c4…39000…0`), tel qu'il est
  enregistré dans `pm_history.json` et `pm_markets.json`. C'est probablement un identifiant « neg-risk ». Le carnet est
  relu à l'exécution, donc sans carnet il n'y a pas de trade.

### Régime spectral

**Aujourd'hui : `ROTATION`, absorption 67,5 %**, facteur de rotation n° 3 :
- séparation tech / crypto 0,82, écart de blocs 0,20 ;
- divergence tech +0,67 → **SHORT tech bloqués**.

Historique sur 17 jours, un relevé toutes les 12 h :
- 25 relevés en ROTATION ;
- 5 en SYSTEMIC_HERDING (les 28–29/11, absorption 0,72) ;
- 5 en DISPERSION.

Charges : la crypto entre −0,22 et −0,29 et la tech à +0,6 sur le facteur de rotation.

### Poids bayésiens (régime ROTATION, 25 trades fantômes)

| Modèle | n | p a posteriori | Multiplicateur |
|---|---|---|---|
| openai/gpt-oss-120b | 10 | 75 % | **1,35×** |
| openrouter/free | 1 | 67 % | 1,05× |
| qwen/qwen3.8-27b | 2 | 50 % | 0,99× |
| gemini-3.5-flash-lite (retiré) | 8 | 30 % | 0,72× |

Les 102 trades fantômes se répartissent ainsi par régime d'ouverture : 59 en herding, 25 en rotation, 18 en dispersion.

---

## 3. Blueprint Gen-3 « Cross-Venue Lead-Lag & Spectral Filter » — protocole 35 graines

**Conception.**
- Score linéaire sur `pm_move` (cote liée), `momentum` et `funding` : on suit la cote quand le perp n'a pas encore réagi.
- Bloc `polymarket_edge`, filtre de volatilité.
- **Nouveau bloc `spectral_gate`** : pas d'entrée au-delà de `max_absorption`, et **taille ∝ (1 − absorption)**
  (bornée entre 0,3× et 1×) dans le moteur commun D1 / D2.
- En D2, l'absorption du cycle est posée sur la dernière barre comme propriété non énumérable : elle n'est jamais écrite
  dans `league_market.json`.

**Protocole** (`runProtocol35`, exigé par l'entrée `protocol: "35"`, en plus du verdict D1) :
- Labo D1 : 5 graines (base 1) ;
- hors échantillon : 10 graines (base 1000) ;
- réserve : 10 graines (base 5000) ;
- neuves : 10 graines (base 13000, **jamais utilisées auparavant, même pas cette nuit**) ;
- chaque scénario traverse 5 régimes de stress.

La **sélection** n'a regardé que le Labo et le hors-échantillon : 800 variantes, 134 retenues. La réserve et les graines
neuves ne servent qu'au verdict. Critère : PF poolé > 1,20 sur les 30 graines hors Labo, DD < 10 % partout, survie 100 %.

| Jeu | Trades | PF | DD max | Survie |
|---|---|---|---|---|
| Labo D1 (5) | 907 | 1,832 | 3,1 % | 100 % |
| Hors échantillon (10) | 1 895 | 1,304 | 4,1 % | 100 % |
| Réserve (10) | 1 852 | 1,447 | 3,8 % | 100 % |
| **Neuves (10)** | 1 863 | **1,401** | 3,1 % | 100 % |
| **Poolé hors Labo (30)** | **5 610** | **1,381** | 4,1 % | 100 % |

**Verdict : qualifié en D1Q**, vérifié sur l'état de production par le vrai `admitBlueprints`. D2 est pleine (6 / 6,
avec les 3 hybrides de cette nuit) : il entrera à la première place libérée.

### Ce qu'il faut savoir honnêtement
1. **Le filtre spectral est inerte dans le labo.** Avec ou sans `spectral_gate`, mêmes 5 610 trades et même PF.
   - Dans l'univers `ALL_HL` (BTC, ETH, SOL, NVDA, Brent), l'absorption synthétique reste entre 0,35 et 0,56 : les
     corrélations du générateur sont constantes, il n'y a pas d'épisode de herding.
   - L'avantage mesuré au labo vient donc **du lead-lag**. Le générateur y plante un signal de cote faiblement en avance
     sur le prix (`s.pm`, 1 % de la variance). La D2 dira si ce lead-lag existe sur les vraies cotes.
2. **Seuil d'absorption relevé de 0,68 à 0,80 après la recherche.**
   - La recherche avait choisi 0,68, mais ce paramètre ne mordait jamais au labo.
   - En production l'absorption vit entre 0,62 et 0,73 : 0,68 aurait bloqué l'entrée une bonne partie du temps sur un
     critère jamais éprouvé.
   - 0,80 correspond au « herding extrême » demandé. Les 35 graines donnent **exactement** les mêmes résultats aux deux
     seuils : pas de triche sur les graines.
3. Un Blueprint de contrôle (momentum de bruit) qui passerait le Labo est bien **refusé** par le protocole, avec sa raison.
   Il y a un test pour ce cas.

---

## 4. Panneau GitHub Pages « Chimera »

Nouvel onglet **Synthèse → Chimera** :
- jauge d'absorption avec le seuil de 72 % et la puce de régime ;
- puces de charge des actifs sur le facteur de rotation ;
- tableau des top inefficiences (P PM, P HL, ΔP, Z, signal, espérance, confiance, échéance) ;
- lead-lag ;
- poids bayésiens par régime ;
- compteurs.

Données : `paper/cross_venue_signals.json`, publié via `PUBLIC_PAPER_FILES` et servi par `server.mjs`. Les scripts sont
ajoutés à la liste inline de `scripts/snapshot.mjs` ; sans cela, le panneau aurait manqué sur Pages.

**Vérifié dans le navigateur** (serveur local) :
- fichier absent : message « Pas encore de données Chimera… » dans chaque section, aucune erreur JavaScript ;
- avec les données réelles : jauge à 67,48 %, 3 lignes, lead-lag, 7 poids.

Un défaut d'affichage repéré à cette occasion a été corrigé : titre et sous-titre du lead-lag étaient collés.

---

## 5. Tests et production

- `test/paper/chimera.test.mjs`, 14 tests :
  - parseur (seuils, capitalisation, échéances) ;
  - P_HL : complémentarité, médiane, **principe de réflexion à dérive nulle** (P_barrière = 2 · P_terminal), monotonie en σ ;
  - ΔP, Z et sens LONG Oui / Non ; lead-lag ; candidats (bande, un par marché) ; `xv_bias` ;
  - Jacobi exact ([[2,1],[1,2]] → 3 et 1, trace conservée) ;
  - séries colinéaires → **SYSTEMIC_HERDING**, indépendantes → DISPERSION, deux blocs avec tech en hausse → ROTATION et
    SHORT tech bloqués ;
  - `withSpectral` (× 0,65, 2 du même sens, configuration d'origine intacte) ;
  - Laplace, rétrécissement, bornes, poids inclinés ; poids bayésiens dans `decide` et budget de tokens ;
  - `spectral_gate` ; protocole 35 graines (succès Chimera et refus d'un Blueprint de bruit) ;
  - modèle du panneau et repli sur 6 entrées dégradées.
- Tests existants mis à jour : nombre d'équipes Quant Vault 15 → 16 (`bivitesse`, `panel`).
- `node --check` : `lib/`, `lib/paper/`, `scripts/`, `test/paper/`, `server.mjs`, `public/*.js`. Il a attrapé une
  parenthèse en trop dans `public/chimera.js`, corrigée avant le commit.
- **Dry-run complet** (`--dry-run --no-net --no-llm --no-x`) sur une copie de l'état de production :
  - sortie 0, `problems` vide ;
  - régime ROTATION, 96 marchés lus, 3 inefficiences, 1 candidat `xvenue` injecté, poids bayésiens calculés ;
  - les 3 hybrides de cette nuit entrent en D2 et le Gen-3 Chimera est qualifié D1Q.
- Coût : aucun appel LLM supplémentaire, aucun appel réseau supplémentaire (tout est calculé sur des données déjà
  collectées). Le prompt des votants gagne au plus ≈ 60 tokens (`SPECTRAL_RULES` et `spectral_regime`) dans le budget
  de 2 500, ce qui est testé.

### À surveiller après déploiement
1. Le premier `cross_venue_signals.json` écrit par le runner (cycle horaire) et l'onglet Chimera en ligne.
2. Les trades `xvenue` du livre Paper : ils passent par le vote, donc ne sont jamais automatiques.
3. La part des décisions refusées par `spectralVeto` (journal `refused`, motif « régime spectral ROTATION »).
4. L'entrée en D2 du Gen-3 Chimera dès qu'une place se libère : Fama-MacBeth est jugée le 07/12.
