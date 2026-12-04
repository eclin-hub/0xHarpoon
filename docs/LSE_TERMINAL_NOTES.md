# Notes d'audit — `londonstrategicedge/lse-terminal`

*Audit du 04/12/2026 · dépôt https://github.com/londonstrategicedge/lse-terminal, commit `1aa095d` (04/12/2026), licence MIT.
Clonage `--depth 1` en lecture seule : aucun code du dépôt n'a été exécuté.*

> Correctif au rapport `ALPHA_RESEARCH_BLUEPRINT.md` § 5 : le dépôt existe bien. La recherche web du matin ne l'avait pas fait
> ressortir ; ce document remplace le paragraphe « LSE Terminal » de ce rapport.

## 1. Ce qu'est lse-terminal

Un IDE de trading systématique de bureau (Windows / Mac), 1 743 fichiers :

| Couche | Contenu |
|---|---|
| `desktop/` | coquille Electron + sidecar Python figé (PyInstaller), signature, manifestes de build |
| `lse_terminal/engine/` | serveur FastAPI local : flux d'échanges (`exchange_depth.py`, WebSocket CME / Nasdaq avec clé), imports (LSE, Databento, Massive, **Polymarket**), modèles quant (`quant_fit.py` : GARCH, **Kalman**, HMM, LSTM), assistant LLM, notebooks |
| `lse_terminal/indicators/` | ~90 indicateurs techniques classiques (RSI, VWAP, Supertrend, Ichimoku…) + moteur Pine |
| `lse_terminal/backtest/` | backtester Python (walk-forward, Monte-Carlo, frais / slippage), stratégies d'exemple (`starters.py`) |
| `lse_terminal/providers/spread.py` | inférence bid / ask depuis les seuls trades (Roll 1984 + rebond d'inversion) |
| `lse_terminal/ui/static/` | terminal web : carnet d'ordres (`exchange-book*.js`, niveaux 2 et 3), **depth map**, palettes |
| `frontend/` | React / TS : graphique pro (`depthMapRenderer.ts`, `heatmapRenderer.ts`), visualisations (Kalman, HMM, GARCH…) |
| `brueconnect/` | kit d'adaptateurs de courtiers (Alpaca, OANDA…), clés gardées en local |

**MBO / microstructure.** Le flux CME est demandé avec `?book=1` (jonction niveau 3 : chaque ordre au repos). Le carnet
niveau 3 (`exchange-book-state.js`) distingue un ordre **exécuté** d'un ordre **retiré** : un retrait accompagné d'un fill
dans la même microseconde (± 1) est une exécution, sinon une annulation. La depth map dessine le carnet dans le temps
(colonne = 1 s, 10 s ou 1 min selon la fenêtre ; ligne = bande de prix ; couleur = quantité au repos).

## 2. Transposable à 0xHarpoon (GitHub Actions horaire + Polymarket / Hyperliquid + GitHub Pages)

| Brique lse-terminal | Transposition | État |
|---|---|---|
| **Rendu de la depth map** (`depthMapRenderer.ts`) : échelle √(v / réf), référence = 99,5ᵉ centile (une valeur extrême n'écrase pas l'image), dégradé bleu nuit → bleu → blanc → jaune, **bucket inconnu en gris, jamais dessiné comme un carnet vide** | Onglet Labo, section 4 : depth map **temps × actif** (72 h, une colonne par heure, profondeur des 10 premiers niveaux HL de `ecology_state.json`), référence par ligne, mode Déséquilibre (touche D) | **implémenté** |
| Échelle L2 à 5 niveaux de chaque côté (`exchange-book.js`) | Panneau « Micro-prix multi-niveaux » : micro-prix de Stoikov pondéré 1/k sur 5 niveaux, écart au mid (bp), écart bid-ask, pente de liquidité | **implémenté** |
| Kalman « Constant-Velocity Trend » (`backtest/starters.py`) : état [niveau, vitesse] du log-prix, vitesse réduite par son propre bruit, hystérésis | `lib/math/kalman.mjs` rendu invariant d'échelle (R = variance glissante des rendements) + gène `kalman_regime` qui bascule tendance ↔ retour à la moyenne | gène testé, **non admis** (§ 4) |
| Kalman niveau local à vraisemblance (`quant_fit.fit_kalman`) : ratio Q/R choisi sur une grille logarithmique ; constat : sur un prix liquide intraday la vraisemblance veut presque aucun lissage | Confirme notre résultat : la vitesse filtrée d'un prix horaire est surtout du bruit | constat repris |
| Import Polymarket (`polymarket_import.py`) : `data-api.polymarket.com/trades`, transactions preneuses publiques | Flux preneur acheteur / vendeur par marché Polymarket : signal de flux gratuit, compatible cycle horaire | piste |
| Spread de Roll (`providers/spread.py`) : spread ≈ 2·√(−cov(Δp_t, Δp_{t−1})), × 3,3 calibré sur ES / NQ / GC | Estimer le spread effectif d'un marché Polymarket mince à partir de son historique de prix, pour le modèle de coûts | piste |
| Horizons écrits en jours, convertis en barres selon la fréquence | Nos Blueprints sont en heures sur des barres horaires : rien à changer tant que la fréquence est unique | noté |

## 3. Non transposable

| Brique | Raison |
|---|---|
| Flux CME / Nasdaq niveaux 2-3 temps réel (`exchange_depth.py`, `cme.londonstrategicedge.com`) | payant (clé d'échange), WebSocket permanent : incompatible avec un cycle GitHub Actions horaire sans serveur |
| MBO : distinction exécuté / annulé ordre par ordre | Hyperliquid publie un carnet agrégé par niveau (`l2Book`), pas d'identifiant d'ordre ; Polymarket : idem. Pas de niveau 3 gratuit |
| Depth map prix × temps à la seconde | il faudrait enregistrer le carnet en continu ; nous en avons un relevé par heure → axe vertical = actif |
| Données historiques Databento / Massive (500 To revendiqués) | payantes ; nos sources restent les API publiques HL / Polymarket |
| Sidecar Electron, Brue Connect, assistant LLM intégré, Pine | produit de bureau ; notre exécution est un paper-trader sans courtier |
| ~90 indicateurs techniques | déjà couverts par nos blocs (momentum, RSI, Bollinger, ATR) ; les ajouter élargirait l'espace de recherche sans thèse |

## 4. Deux gènes candidats au protocole 35 graines

Méthode de `ALPHA_RESEARCH_BLUEPRINT.md` § 3 : grille sur les **5 graines du Labo seulement** (`scripts/research_grid.mjs`),
top 5 → protocole 35 graines (30 graines hors Labo). Barre d'admission demandée : **PF hors Labo ≥ 1,30**, survie élevée,
drawdown maîtrisé (en plus du protocole : PF > 1,2, DD < 10 %, survie 100 %).

### MicroPriceSlope (`micro_price`, grille `docs/research/micro_price_grid.json`)

Score MPS = ½ · déséquilibre pondéré 1/k des 5 premiers niveaux (= écart micro-prix / mid en demi-écarts) + ½ · asymétrie de
densité de profondeur (vide de liquidité d'un côté). Signal : EMA du score réduite + pente, seuil `min_z`. Canal synthétique
`mps` ajouté au Labo avec un générateur séparé (aucune autre série ne bouge, empreinte BTC vérifiée), avance **fixée a
priori** à la barre suivante, plus faible que celle du déséquilibre global (`MPS = { lead: 0,15, noise: 0,9 }`, corrélation ≈ 0,1).

| | Réglages | Meilleur PF Labo | PF hors Labo (top 5) | Trades | DD max | Verdict |
|---|---|---|---|---|---|---|
| MicroPriceSlope | 162 | 1,212 | 1,041 à **1,134** | 6 556 à 9 635 | 7,8 – 9,7 % | **non admis** (< 1,30 et < 1,2) |

Lecture : une avance d'**une seule barre** ne survit pas aux frais et au slippage, même quand le détecteur l'extrait (PF Labo
> 1,2). Les remplissages se font à la clôture de la barre de décision, donc le problème ne vient pas d'un retard d'exécution.
Le score MPS réel est désormais relevé à chaque cycle (`s.mps`, `setLiveImbalance`) : le gène pourra être rejugé sur données
réelles quand l'historique le permettra.

### KalmanRegimeFilter (`kalman_regime`, grille `docs/research/kalman_grid.json`)

Kalman [niveau, vitesse] du log-prix, ratio q/R = 10^`ratio_log10`. Vitesse réduite ≥ `trend_z` → suivi de tendance ; sinon
retour à la moyenne sur l'écart prix − niveau filtré, pondéré `mr_weight`. Aucun seuil de krach fixe.

| | Réglages | PF Labo médian | Meilleur PF Labo | PF hors Labo (top 5) | Trades | Verdict |
|---|---|---|---|---|---|---|
| KalmanRegimeFilter | 216 | 0,919 | 1,302 | 0,779 à 0,852 | 614 | **non admis** |

Lecture : surapprentissage typique : le meilleur réglage du Labo (113 trades) s'effondre hors échantillon. Le PF médian < 1
sur 216 réglages dit que, dans un marché GJR-GARCH à régimes, la vitesse filtrée d'un prix horaire n'a pas d'avantage net
des coûts. C'est le même constat que lse-terminal pour son Kalman niveau local.

**Conséquence.** Aucune nouvelle équipe Quant Vault. Les deux blocs restent dans la grammaire (alias `microprice`, `kalman`…)
pour le Flux ∞, qui les soumettra au même Labo ; l'onglet Labo affiche les deux verdicts sous « Expériences en cours ».

## 5. Implémenté dans 0xHarpoon

- `lib/math/microstructure.mjs` (micro-prix multi-niveaux, pente de liquidité, échelle √ de la depth map) et
  `lib/math/kalman.mjs` (Kalman vitesse constante), purs et testés (`test/paper/microstructure.test.mjs`).
- `cross_venue.microPanel` → `cross_venue_signals.json` → section `micro` (depth map 72 h, micro-prix par carnet).
- Onglet **Labo & Infra Alpha** : section 4 « Microstructure L2 » (depth map, modes Profondeur / Déséquilibre, panneau
  micro-prix), raccourcis 4 et D en plus de 1 / 2 / 3.
