# Rapport d'audit de nuit — 0xHarpoon (2 décembre 2026)

Données analysées : branche `state` à **2026-12-02 01:12 UTC** (dernier cycle horaire), journaux GitHub Actions des 20 dernières heures.
Tous les chiffres ci-dessous sont recalculés à partir de ces fichiers ; aucune position ni aucun capital en cours n'a été modifié.

---

## 1. État des ligues D1 / D2 / D3

| Div. | Stratégie | Trades | PF | DD max | Rendement | Remarque |
|---|---|---|---|---|---|---|
| D3 | GraphFactorStatArb | 24 | 1,32 | 2,9 % | +0,7 % | sain, 2 positions, sorties « objectif » au tick rapide |
| D2 | **Mean reversion des cotes Polymarket BTC/ETH** | 5 (4 jusqu'à hier) | 3,07 | 1,4 % | +2,1 % | **bloquée — corrigé** |
| D2 | Fama-MacBeth · Dérive des cotes | 13 | 0,67 | 1,3 % | −0,5 % | sain mais faible (voir plus bas) |
| D2 | Polymarket Binary Arbitrage | 1 | — | 0,3 % | +0,4 % | entrée en D2 il y a 17 h, 2 positions longues (48 h) |

### Pourquoi la stratégie Polymarket était figée à 4 trades : deux blocages techniques silencieux

1. **Univers de marchés morts.** Son univers est une liste fixe de 10 issues (« BTC dip to $55k… », « ETH dip to $1,600… » côté No).
   **8 des 10 étaient des marchés de novembre résolus** (cote 0,9995) ou sans cote depuis 25 à 44 h. Il ne lui restait que
   **2 séries** de prix : elle n'avait plus rien à trader. Ce n'était donc pas un manque d'opportunités « sain ».
2. **`pm_history.json` désynchronisé du catalogue.** L'historique des cotes n'était alimenté que par `market_history.json`,
   qui ne suit que les issues tenues par les baleines du relevé. Quand les baleines quittent une issue, sa cote se fige.
   Elle sort alors du catalogue des ligues, qui exige une cote de moins de 3 h. **3 des 12 marchés actifs suivis étaient
   figés depuis 9 à 25 h**, dont « BTC dip to $55k by Dec 31 · No », pourtant dans l'univers de la stratégie.

Hypothèses écartées :
- le plafond de 25 % par thème : `themeCapped` = 0 ;
- le reset D2 : il est appliqué une seule fois, et le compteur repart bien au 30/11 02:10 ;
- le format de ticker Yes / No : la conversion SHORT → LONG opposé fonctionne, et `sameMarket` = 9 refus normaux ;
- le cron : 20 cycles horaires sur 20 heures, tous réussis.

**Correctifs (avec tests)**
- `pm_history.ingestCatalog` : à chaque cycle, les cotes du catalogue public (`pm_catalog.json`) sont versées dans
  l'historique pour **les marchés déjà suivis**, avec leurs deux issues. L'historique ne gonfle pas avec les 200 marchés du catalogue.
- `league_engine.rollPmUniverses` : une issue morte (hors catalogue ET résolue, figée depuis plus de 24 h ou inconnue) est
  remplacée par le marché vivant le plus suivi **du même thème** (BTC, ETH, NVDA…) et **de la même issue**.
  - Les paramètres gelés ne changent pas.
  - L'univers d'origine est gardé (`originalUniverse`) et chaque remplacement est daté (`universeRolls`).
  - Une issue au thème inconnu n'est jamais remplacée à l'aveugle.
- **Simulation sur l'état de production : 2 → 10 séries résolues sur 10.** 7 marchés ont été remplacés : BTC dip $45k / $40k /
  $35k, ETH dip $1,250 / $1,000 / $1,600 (semaine en cours) et NVDA market cap < $4T, plus 0x752… rafraîchi.
- ⚠️ Point à valider : le remplacement NVDA (« NVDA hit $160 in November » → « Nvidia market cap < $4.00T fin 2026 ») reste
  dans le même thème, mais la question est différente.

### Les autres stratégies D2
- **Fama-MacBeth · Dérive des cotes (13 trades, PF 0,67)** :
  - 300 refus « capped » : les paris Polymarket étant tous LONG depuis la règle « pas de SHORT », le plafond de 3 positions
    dans le même sens par classe la bride à 3 paris simultanés. C'est un garde-fou voulu, laissé tel quel ;
  - 60 ouvertures bloquées par le régime RANGE_COMPRESSION (famille trend, poids 0,5).
  - Encore en période d'observation (45 trades / 7 jours, jusqu'au 07/12). **Risque réel d'élimination le 07/12 si le PF
    reste < 1,0.**
- **Polymarket Binary Arbitrage** : comportement normal pour une stratégie qui tient ses positions 48 h.
- **Tick rapide** : 60 exécutions réussies sur 20 h (3 par heure). Les stops et objectifs D2/D3 sont bien appliqués
  (journal : LIT, XMR « objectif », ZEC, XTEN, SKY « stop »).

---

## 2. Diagnostic du livre `Paper` (−2,0 %)

Capitaux propres : 9 798,58 $ (−2,01 %). **31 trades clos, −203,43 $ réalisés** ; 4 positions ouvertes (ETH, BTC, SOL, XRP en LONG, +13 $ latents).

### Par direction et par classe d'actifs

| | Trades | Gagnants | PnL | PF |
|---|---|---|---|---|
| **SHORT** | 17 | 35 % | **−228,3 $** | **0,26** |
| LONG (perps) | 12 | 50 % | +51,8 $ | 1,78 |
| Polymarket (pmmove) | 2 | 0 % | −26,9 $ | 0 |
| Actions / indices · SHORT (NVDA, SOXL, SKHX, SPCX) | 8 | 25 % | **−160,6 $** | 0,14 |
| Actions / indices · LONG | 3 | 67 % | +87,2 $ | 35,8 |
| Crypto perps · SHORT | 9 | 44 % | −67,8 $ | 0,44 |
| Crypto perps · LONG | 7 | 57 % | −0,9 $ | 0,97 |
| Commodités · LONG (Brent, or) | 2 | 0 % | −34,5 $ | 0 |

Par mode de décision :
- **arbitre : 23 trades, PF 0,56, −112 $** ;
- unanimité : 7 trades, −89 $.

27 des 31 sorties sont des fermetures par vote, avec une détention médiane de 20 h. **Les 12 SHORT ouverts par l'arbitre
ont perdu 166 $** (3 gagnants), soit l'essentiel de la baisse ; les LONG arbitrés ont gagné 54 $.

### Par modèle (trades exécutés où le modèle a voté OPEN)

| Modèle | OPEN suivis | PnL de ces trades | Votes contre | Pertes évitées |
|---|---|---|---|---|
| gpt-oss-120b | 19 | −83,8 $ | 9 | 48,5 $ |
| qwen3.8-27b | 7 | −98,7 $ | 23 | **102,4 $** (le plus sélectif) |
| openrouter/free | 9 | −99,1 $ | **0** | — (n'a jamais voté contre) |
| deepseek-v4-pro (votant) | 6 | −38,1 $ | 3 | 41,3 $ |
| deepseek-v4-pro (arbitre) | 8 trades | **−67,2 $** | — | — |
| Gemini 3.5 / 3.6 (retirés) | 14 | −103,6 $ | 6 | 77,5 $ |
| Gemma 4 26B (retiré, arbitre) | 6 trades | +20,3 $ | — | — |

Shadow book (PnL contrefactuel, en R) : gemini-3.5-flash-lite −2,80 R sur 14, et tous les autres modèles entre −0,4 et +0,7 R.
Aucun modèle encore actif n'a de biais directionnel destructeur **significatif**, compte tenu de l'échantillon.

### Les 3 erreurs directionnelles récurrentes
1. **Les SHORT, surtout sur actions et indices.** Les 8 shorts NVDA / SOXL / SKHX / SPCX perdent 161 $ (PF 0,14). Les signaux
   « baleines vendeuses » sur la tech n'ont pas fonctionné sur cette période.
2. **Courir après un mouvement déjà fait, en régime de range.** Contre l'intuition, les trades **dans le sens** de la tendance
   7 jours perdent −187 $ sur 13, et ceux à contre-tendance gagnent +22 $ sur 9 (régime RANGE_COMPRESSION). Exemple : short
   HYPE après −6,5 % en 24 h, au plus bas du range 7 j (position 0,05) : −53 $.
3. **L'arbitre tranche seul dans un panel dégradé.** Seuls 12 cycles sur 38 depuis le 30/11 ont eu les 4 votants. qwen3.8
   échouait en HTTP 429 (cause plus bas) et openrouter/free en délai dépassé. Avec 2 ou 3 votants, chaque désaccord partait
   à l'arbitre, qui avait souvent déjà voté.

### Ajustements appliqués (sans toucher aux garde-fous de risque ni aux positions)
1. **Contexte de marché pour les votants** (`lib/paper/market_context.mjs`). Chaque candidat Hyperliquid reçoit :
   - `trend_24h` et `trend_7d` ;
   - `range_pos_7d` (0 = plus bas 7 j, 1 = plus haut) ;
   - `trend_regime` (up / down / range) ;
   - `book_imbalance` (carnet L2, 10 niveaux, de −1 à +1) ;
   - `funding_apr`, déjà présent.

   Le prompt des votants ajoute la règle : « en range, pas d'achat au-dessus de 0,75 ni de vente sous 0,25 ; SHORT seulement
   si trend_regime = down et book_imbalance < 0,3, sinon HOLD ». Le budget de 2 500 tokens du dossier (quota Groq) est respecté.
2. **Calibrage de l'arbitrage** (`config.ai.arbiterShorts = false`) : **un SHORT au vote partagé est rejeté sans appeler
   l'arbitre.** Les SHORT unanimes ou à majorité pondérée ≥ 75 % restent possibles. Les LONG et les paires partagés passent
   toujours à l'arbitre. Sur l'historique, cette règle aurait écarté les 12 shorts arbitrés (−166 $).
3. **Panel : qwen3.8-27b réparé.** Groq plafonne désormais ses tokens de **sortie** à 1 000 par minute (OTPM), et nous en
   demandions 1 400 : HTTP 429 « Request too large ». Le plafond passe à 900 pour ce modèle ; gpt-oss garde 1 400.

---

## 3. Résultats des 3 nouveaux Blueprints hybrides en D1

Méthode : environ 2 900 variantes évaluées sur le moteur réel du Labo D1 (GJR-GARCH, sauts, régimes, 5 scénarios de stress).
Une variante n'est retenue que si elle tient **à la fois** :
- sur les 5 graines du Labo ;
- sur 10 graines hors échantillon (base 1000) ;
- sur 10 graines de réserve (base 5000) ;

puis elle est contrôlée sur 10 graines jamais utilisées (base 9000).

Pourquoi cette précaution :
- le parent « Funding-OI Crowding Fade » passe de PF 1,10 sur ses graines D1 à **0,81 hors échantillon**. Son avantage
  apparent venait du bruit des graines ;
- son score de crowding a le **signe inversé** par rapport à sa thèse (coefficient funding +2,5 en short-only : il vendait
  quand le funding était bas) ;
- un affinage local de H1 a atteint PF 1,43 sur les 25 graines de sélection, mais **1,02 sur les graines neuves**. Cette
  version sur-apprise a été écartée au profit de la version stable.
- Le « Gen-2 à 889 trades / PF 7,76 » cité **n'existe pas dans l'état de production**. Les trois Gen-2 du carnet sont
  CrossMarketOverreactionFade (772 trades, PF 1,02), Hybrid Polymarket-Crypto MR (601, PF 0,87) et PM MeanRev Bollinger (250, PF 0,90).

| Hybride | Labo D1 (5 graines) | Hors échantillon (10) | Réserve (10) | Graines neuves (10) | Verdict D1 |
|---|---|---|---|---|---|
| **H1 · Crowding Fade calibré** (short, crypto) | 224 tr, **PF 1,195**, DD 3,0 %, survie 100 % | PF 1,134, DD 5,3 % | PF 1,134, DD 4,1 % | 400 tr, **PF 1,256**, DD 3,8 % | **Qualifié** |
| **H2 · Retour à la moyenne des cotes** (Polymarket) | 40 tr, PF 1,153, DD 0,4 %, survie 100 % | PF 0,968 | PF 0,982 | 72 tr, PF 1,649 | **Qualifié, mais sans avantage robuste** |
| **H3 · Portage funding et compression** (crypto) | 18 tr, PF 4,72, DD 0,4 %, survie 100 % | 40 tr, PF 1,628 | 36 tr, PF 1,514 | 31 tr, PF 1,649 | **Qualifié** (échantillon court) |

- **H1.**
  - Signe du funding corrigé : il vend la foule sur-positionnée.
  - Filtre de régime : momentum 48 h et porte de volatilité ATR ≤ 4,1 %.
  - Objectif / stop ATR porté de 3 / 2 à 6 / 2,7.
  - **Objectif PF > 1,25 atteint seulement sur les graines neuves (1,256)**, pas sur les graines du Labo (1,195). DD < 10 % partout.
- **H2.**
  - Composition : fade du mouvement de cote sur 2 barres, z-score 12 h, RSI.
  - Nouveau bloc **`odds_band`**, une porte ajoutée au moteur : il n'entre que si la cote est entre 0,15 et 0,85.
  - Porte de volatilité ; sortie rapide (6 h au plus, objectif 1,9 ATR).
  - **À lire avec prudence** : la cote synthétique du Labo (PMPROXY) est une marche aléatoire sans retour à la moyenne.
    Le Labo ne peut donc pas valider cette thèse : PF ≈ 1 selon les graines. Seule la D2, sur de vraies cotes, tranchera.
- **H3.**
  - Composition : funding contrarien, compression de volatilité, cassure ATR (période 14, ×2,48).
  - Résultats réguliers sur les 4 jeux de graines (PF 1,5 à 1,65), mais avec **peu de trades** (18 à 40 par jeu).
- **Batterie D1 exécutée sur l'état de production** : les 3 sont qualifiés (D1Q). **Il y a 3 places libres en D2 : ils y
  entreront au prochain cycle horaire**, avec 10 000 $ virtuels chacun et des paramètres gelés.
- Comme toutes les équipes Quant Vault, ils sont admis hors quota externe (`lib/paper/quant_vault.mjs`, module « Hybrides Gen-3 »),
  avec leur lignée : `gen: "Gen-3"` et deux parents chacun.

---

## 4. Statut des tests et de la production

- **Tests : 212 / 212 réussis** (`node --test`), dont 7 nouveaux dans `test/paper/audit_nuit.test.mjs`.
- `node --check` : OK sur tous les fichiers de `lib/paper`, `scripts` et `test/paper`.
- Tests existants mis à jour :
  - `budget.test.mjs` : max_tokens de qwen (900) ;
  - `bivitesse.test.mjs` / `panel.test.mjs` : 15 équipes Quant Vault au lieu de 12.
- **Répétition du cycle complet** (`--dry-run --no-net --no-llm`) sur une copie de l'état de production : aucune erreur, aucun
  problème signalé ; le remplacement des marchés morts s'y déclenche.
- **Workflows (20 dernières heures)** :
  - Agent de paper trading : 20 / 20 réussis, un par heure sans trou ;
  - Mise à jour des données : 20 / 20 ;
  - Tick rapide : 60 / 60, environ 3 par heure ;
  - GitHub Pages : déployé à chaque mise à jour, dernier à 01:01 UTC ;
  - les trois workflows partagent le groupe de concurrence `boussole`, sans annulation observée.
- **Intégrité de l'état** : les 24 fichiers JSON / JSONL de la branche `state` sont lisibles. Le portefeuille est cohérent
  (cash 9 785,26 $, 4 positions, mode normal, DD 2,9 %).
- Point mineur non corrigé : le dernier message d'erreur de gpt-oss dans `llm_ranking.json` (« champ manquant :
  horizon_hours ») est ancien. Son taux d'échec lissé est de 0,0001.

### À surveiller demain
1. Les 3 hybrides en D2 : ont-ils des trades dans les 24 h ? H2 surtout, dont la thèse n'est pas validable au Labo.
2. La stratégie Polymarket BTC/ETH : le compteur doit repartir avec ses 10 marchés.
3. Fama-MacBeth · Dérive des cotes : PF 0,67, observation jusqu'au 07/12.
4. Livre Paper : la part de SHORT et la part de décisions passées par l'arbitre (`model_votes.jsonl`, `via`).
