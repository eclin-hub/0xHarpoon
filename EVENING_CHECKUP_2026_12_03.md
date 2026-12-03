# Bilan de soirée · 03/12/2026 (24 h après Chimera, Dionysos et Orpheus)

Fenêtre étudiée : du **02/12 00:00 UTC au 03/12 00:12 UTC**. Sources : branche `state` (commit `paper 2026-12-03T00:12Z`) et API GitHub Actions (128 runs).
La branche `state` est réécrite à chaque cycle (un seul commit, sans historique). Les séries sur 24 h viennent donc des journaux cumulatifs (`model_votes.jsonl`, `trades_history.jsonl`, `equity_curve.jsonl`, `ecology_state.json`, `leagues.json`). Le régime spectral heure par heure a été **recalculé** sur les prix réels de `league_market.json`.
Noms réels des fichiers : `portfolio_state.json` (et non `state.json`) et `strategy_ledger.json` (et non `ledger.json`).

---

## 1. Santé et activité des modules

### 1.1 Cycles et workflows : ✅ sans incident

| Workflow | Runs | Échecs | Annulés |
|---|---|---|---|
| Agent de paper trading (`trading_loop`, :10) | 24 terminés + 1 en cours (00:10, terminé depuis : état 00:12) | 0 | 0 |
| Mise à jour des données (`update` + déploiement Pages) | 25 dispatch + 4 push | 0 | 0 |
| Tick rapide (`fast_tick`) | 72 dispatch + 2 schedule | 0 | 0 |

- Aucun run `cancelled`, donc aucune collision dans le groupe de concurrence `boussole`.
- 25 cycles horaires ont enregistré des votes, sans trou.
- Limite : le texte des journaux (résumé JSON de chaque cycle) demande une authentification GitHub, et `gh` n'est pas installé sur ce poste. Ce bilan repose donc sur les conclusions des runs et sur l'état publié.

### 1.2 Project Chimera

**Candidats `xvenue`** : 17 décisions de vote sur 10 marchés distincts :
- **6 OPEN** : 5 tranchés par l'arbitre, à des convictions de 65 à 75, et 1 à l'unanimité (85).
- **11 REJECT** : 6 en « 1 contre 1 », 4 à l'unanimité, 1 sans quorum.
- La dernière injection date de 13:10. À 00:10, 4 des 5 meilleurs signaux avaient une cote hors de la bande [0,12 ; 0,88] (LONG Non entre 0,905 et 0,95). Le 5ᵉ (BTC 150 k$ 2027) est déjà en portefeuille (`pm-41`).

**`BTC dip to $57,500 in December`** : ✅ **pas de blocage.**
- Le `conditionId` est au format atypique `0x01c4f328…39` suivi de zéros. Le token Oui est bien résolu.
- Le carnet CLOB a été lu (glissement de 0,0086 appliqué) et la position a été exécutée à 06:10 (`pm-37`, entrée 0,7286). Elle cote 0,835, soit **+17,00 $**.
- Aucun bug de mapping `token_id` n'a été trouvé, donc rien n'a été corrigé.
- Point à surveiller : 34 marchés sur 130 n'ont pas de `noToken`. Ce sont des marchés connus seulement par `pm_history`, où seule l'issue Oui est suivie. Sur ces marchés, un signal LONG Non serait écarté sans bruit. Aucun des signaux du top 5 n'est concerné aujourd'hui.

**Régime spectral** (recalculé heure par heure) :

| Régime | Heures sur 25 |
|---|---|
| **DISPERSION** | **18** (dominant, dont tout le créneau 15:11 → 00:11) |
| ROTATION | 7 (00:11, 03:11, 04:11, 10:11, 11:11, 13:11, 14:11) |
| SYSTEMIC_HERDING | 0 (absorption entre 0,596 et 0,621, sous le seuil de 0,72) |

- `blockTechShorts` était actif pendant les 7 heures de ROTATION.
- **SHORT tech bloqués par `spectralVeto` : 0.** Le seul SHORT tech soumis pendant une heure de ROTATION (AMZN à 14:10) avait déjà été rejeté à l'unanimité par le vote. Les autres SHORT tech (AMZN, ORCL, MU) sont arrivés en DISPERSION et ont tous été rejetés.

**Poids bayésiens** : actifs (table DISPERSION, base n = 84, p₀ = 0,477). Multiplicateurs : gpt-oss 1,26, deepseek-v4-pro 1,19, qwen 1,12.

### 1.3 Project Dionysos

**Open Interest** : ✅ 22 points pour les 9 actifs historiques, au-delà du minimum de 12. Les actifs ajoutés depuis ont moins de points : AMZN, SKHX et ORCL 4, TSLA 3, MU 1.

**Lotka-Volterra en lecture dynamique** : ✅, mais seulement pour **BTC** et **HYPE**.
- BTC est en `PREDATOR_BLOOM` avec un trap_score de −0,768, au-delà du seuil de veto de 0,6 : toute nouvelle ouverture LONG sur BTC serait vetoée.
- HYPE est en `PREDATOR_DECLINE`.
- Les autres actifs restent en lecture statique, faute de série de profondeur L2 (z-score des proies nul).

**Horloge thermodynamique** : SOL et HYPE en `CRITICAL_SURGE`, BTC, ETH et XRP en `HOT`. Tous les actifs sont en phase `NOISE` (H entre 0,46 et 0,53).

**Saboteur Red-Team** (6 attaques, dont `HYPNOSIS_LOCK`) :
- **6 ordres examinés** : les 6 OPEN `xvenue`, tous postérieurs au déploiement.
- **0 veto complet, 0 taille divisée par 2.**
- Aucune attaque n'a touché, le journal est vide et aucun motif ne revient. `HYPNOSIS_LOCK` ne s'est jamais déclenché, aucun actif n'étant en hypnose.

### 1.4 Project Orpheus (instantané de 00:10)

| Détecteur | Résultat |
|---|---|
| Résonance acoustique L2 | Un seul actif analysé (xyz:MU), verdict **ORGANIC** (p = 0,315). Aucune résonance mécanique. |
| Hypnose de la foule | 8 actifs, tous **LUCID**. Aucun état `CROWD_HYPNOSIS`. |
| Convexité Polymarket | **3 violations `duplicate_divergence`** (voir ci-dessous) |

Les 3 violations de convexité, à valider seulement si les règles de résolution sont identiques :
- BTC 55 k$ : « in December » à 0,59 contre « by Dec 31 » à 0,555, soit un écart de 3,5 points.
- ETH 1,5 k$ : écart de 2,9 points.
- ETH 3 k$ : écart de 1,1 point.

---

## 2. Livre principal `Paper`

| | 02/12 (hier) | 03/12 00:10 |
|---|---|---|
| Équité | 9 798,58 $ | **9 787,13 $** (−11,45 $, −0,12 %) |
| Rendement total depuis le 24/11 | −2,01 % | **−2,13 %** |
| Drawdown depuis le pic (10 091,70 $) | | 3,02 % |

**Depuis le 02/12 à 02:10** : l'équité passe de 9 786,98 $ à 9 787,13 $, soit **+0,15 $** (plat). Sur la fenêtre, elle évolue entre 9 787 et 9 821 $, avec un drawdown intrajournalier maximal de **0,35 %**.

**PnL réalisé sur 24 h : 0 $** (aucune clôture). Le cumul réalisé reste à −212,90 $ sur 31 trades (PF 0,48).

**PnL latent** :
- Hyperliquid : **−50,52 $** (SOL −36,55 $, XRP −18,64 $, ETH +5,61 $, BTC −0,95 $).
- Polymarket : **+52,95 $** sur les 6 positions `xvenue` ouvertes dans la journée.
- Les paris de baisse crypto côté Polymarket compensent les LONG crypto côté Hyperliquid : la couverture est de fait, pas voulue.

**Filtres déployés hier soir** :
- `arbiterShorts = false` : ✅ aucun SHORT ouvert. L'arbitre n'a ouvert que des LONG `xvenue`, et la seule décision d'arbitre sur Hyperliquid (SKHX long, 13:10) est un REJECT.
- `qwen ≤ 900 tokens` : ✅ qwen vote à **chaque cycle depuis 02:10** (5 à 8 votes par cycle). Son taux d'échec lissé est à 0,0001, ce qui suppose au moins 20 appels réussis d'affilée. Le HTTP 429 OTPM affiché dans `llm_ranking.json` est une erreur antérieure au correctif, conservée telle quelle.
- **Des modèles renvoient encore des erreurs API** : ❌
  - **deepseek-v4-pro** : taux d'échec lissé 0,52. Ses réponses sont tronquées (« max_tokens 6000 épuisé par le raisonnement »). Il n'a pas voté à 11:10, 14:10, 23:10 ni 00:10, et n'a voté qu'en partie à 08:10 et 10:10. À 00:10, le vote ne reposait plus que sur qwen (0,47) et gpt-oss (0,53).
  - **openrouter/free** : délai dépassé à chaque cycle (taux d'échec lissé 0,9999, 50 échecs sur 96). Il ne vote jamais.
  - **gpt-oss-120b** : 8 votes invalides (objection sans métrique chiffrée) et des cycles partiels à 10:10 et 19:10.

---

## 3. Ligue : relégation de `Fama-MacBeth · Dérive des cotes`

### 3.1 Bilan D2 et D3 (état de 00:10)

| Div. | Stratégie | Famille | Jours | Trades | PF | PSR | DD | Équité |
|---|---|---|---|---|---|---|---|---|
| D3 | GraphFactorStatArb | stat_arb_leadlag | 2,9 | 39 | 1,215 | 0,689 | 2,9 % | 10 146 $ |
| D2 | Mean reversion des cotes PM BTC/ETH | stat_arb_leadlag | 2,9 | 9 | 1,132 | 0,562 | 2,4 % | 10 157 $ |
| D2 | **Fama-MacBeth · Dérive des cotes** | trend_breakout | 2,9 | **18** | **0,48** | **0,167** | 1,6 % | 9 865 $ |
| D2 | Polymarket Binary Arbitrage | stat_arb_leadlag | 1,6 | 5 | 3,412 | 0,787 | 0,4 % | 10 047 $ |
| D2 | Hybride 1 · Crowding Fade calibré | defensive_hedge | 0,9 | 0 | — | — | 1,1 % | 10 053 $ |
| D2 | Hybride 2 · Retour à la moyenne des cotes | mean_reversion | 0,9 | 1 | 99 | — | 0 % | 10 007 $ |
| D2 | Hybride 3 · Portage funding et compression | volatility_squeeze | 0,9 | 0 | — | — | 0 % | 10 000 $ |

- **GraphFactorStatArb (D3)** : drawdown de 1,4 % depuis son entrée en D3 et PSR glissant de 0,648. Les deux sont dans les limites du coupe-circuit (8 % et 0,50).
- **Fama-MacBeth** s'est encore dégradée depuis le relevé de la demande (17 trades, PF 0,54, PSR 0,21). Taux de réussite : 16,7 %. Elle est encore en observation (moins de 45 trades et moins de 7 jours), donc le verdict automatique ne l'aurait pas sortie.

### 3.2 Relégation anticipée

**Ce qui a été ajouté au moteur** (`lib/paper/league_engine.mjs`) :
- `relegateEntry` : le chemin de relégation de `stepLeagues`, extrait en fonction. Il garde l'autopsie des 5 pires trades perdants. `stepLeagues` l'utilise aussi.
- `applyEarlyRelegations` et `EARLY_RELEGATIONS` : un ordre daté (`2026-12-03-fm-odds`), exécuté une seule fois (`st.earlyRelegations`) et seulement si la stratégie est encore en D2.

**Branchement** : l'ordre est appliqué dans `scripts/paper.mjs`, juste avant `stepLeagues`, pour que la place libérée soit remplie au même cycle.

**Correctif de la purge des éliminées** :
- Avant, la purge (60 éliminées gardées) suivait l'ordre du tableau. Une ancienne stratégie éliminée pendant un cycle pouvait être purgée avant que `immuneLibrary` ne l'autopsie. Le champion D3 actuel, au rang 0 du tableau, était exposé.
- Désormais, la purge suit la date d'élimination et ne retire jamais une autopsie pas encore vaccinée.

**Sémantique** : le moteur n'a pas de retour « D2 → D1Q ». Une relégation fait sortir la stratégie (OUT, `D2_OUT` dans le carnet). Son retour en D1 passe par son descendant Gen-4 vacciné.

**Résultat simulé sur l'état de production de 00:12** (même résultat dans le dry-run) :
1. Fama-MacBeth est éliminée : « relégation anticipée … : 18 trades, PF 0.48, PSR 0.167 ».
2. Autopsie : 5 pertes Polymarket (−47,51 $, −31,28 $, −29,35 $, −25,68 $, −24,77 $).
3. Antigène `CRYSTAL_AGAINST_TREND`, présent sur 2 des 5 pertes, donc vaccin `hurst_gate` [0,5 ; 1].
4. Le descendant **Gen-4 vacciné** passe normalement le protocole 35 graines, sans forçage : **échec** (PF hors labo 0,961 ≤ 1,2 sur 318 trades). Il est éliminé en D1.
5. La place libérée revient à **`Dionysos · Hurst-Entropy Phase Transition Fade` (Gen-4)**, qui **entre en D2 au même cycle**.
   - La règle d'admission prend d'abord la famille la moins représentée en D2 : `mean_reversion` (1) passe avant `stat_arb_leadlag` (2).
   - **`Gen-3 · Lead-lag cross-venue & filtre spectral` (Chimera)** reste D1Q et sera la prochaine à entrer quand une place se libérera.

**Mise en production** : l'ordre s'applique au **prochain cycle horaire officiel (03/12, 01:10 UTC)**. L'état de ligue est alors écrit par le workflow, dans son groupe de concurrence. La branche `state` n'a pas été poussée à la main : une poussée hors du groupe `boussole` risquait d'écraser un cycle en cours, ou d'être écrasée par lui.

### 3.3 Vérifications

| Vérification | Résultat |
|---|---|
| `node --check` | 88 fichiers, 0 erreur |
| `node --test` | **246 / 246** (dont 2 nouveaux tests : relégation anticipée, purge protégée) |
| `--dry-run --no-net --no-llm --no-x` sur `./data` | Sortie 0, rien d'écrit |
| Même dry-run sur une copie de l'état de production | Sortie 0, `problems: []`, copie inchangée |

---

## 4. Points ouverts

1. **deepseek-v4-pro** : la troncature par le raisonnement lui fait manquer environ 1 cycle sur 2. **Corrigé dans un commit suivant** : quand la réponse revient vide et tronquée (`finish_reason length`), une seule relance part avec 12 000 tokens (`DEEPSEEK_PRO_RETRY_TOKENS`) et elle est journalisée (`retried`). Un JSON partiel garde la récupération vote par vote, et les autres modèles ne sont jamais relancés. Effet à confirmer sur les cycles réels.
2. **openrouter/free** : **corrigé**. Il est passé au rôle `compiler` : il ne vote plus, n'arbitre plus et n'est plus classé. Il reste le dernier secours des tâches de compilation et de mutation. Le panel compte maintenant gpt-oss-120b, qwen3.8-27b et deepseek-v4-pro (ce dernier sur signal) : 3 votants pondérés à ⅓ chacun, quorum de 2.
3. **Marchés Chimera sans `noToken`** : **corrigé**.
   - Pour un marché à seuil sans jeton Non, `resolvePmTokens` lit d'abord le relevé des baleines et `pm_history`, puis interroge le CLOB (`/markets/{cid}`, au plus 15 appels par cycle).
   - Le résultat est mis en cache dans `pm_markets.json`. `thresholdMarkets` utilise ce cache.
   - Au 03/12 00:35, les sources locales ne couvraient aucun des 38 marchés concernés : le CLOB les complétera en 3 cycles environ.
4. **Lotka-Volterra limité à BTC et HYPE** : **corrigé**.
   - Le panier principal (BTC, ETH, SOL, HYPE, XRP, DOGE, NVDA, SOXL, BRENTOIL) reçoit un carnet L2 à chaque cycle horaire : 9 requêtes `l2Book` séquentielles, espacées de 150 ms, qui réutilisent les carnets déjà chargés (`collectBooks`).
   - La lecture dynamique demande 6 points de profondeur : tout le panier y passera environ 6 h après le déploiement.
5. **Biais de groupe du panel (votes unanimes sur un même dossier)** : **4ᵉ siège décorrélé ajouté** (Brique 4, `lib/paper/adversarial.mjs`).
   - Siège `deepseek-adversarial` : `deepseek-chat`, persona avocat du diable, `max_tokens` 180 (≈ 0,0002 $ par cycle), dossier réduit aux candidats et réponse compacte `{"v":[["c1","R",80,"range_pos_7d = 0.91"]]}`.
   - Secours `math_critic` à 0 $ : il tient le siège sans clé DeepSeek, en cas d'échec ou pour un candidat non couvert. Il s'appuie sur `range_pos_7d`, `trap_score`, `funding_apr` et `hurst`, plus la cote, la confiance, le z-score, l'échéance et la liquidité pour Polymarket.
   - Le critique pèse dans la part pondérée des OPEN, mais **pas dans le quorum** : un seul LLM plus le critique n'ouvre jamais.
   - Il ne fait que durcir un verdict du panel ou provoquer un arbitrage. Il ne rouvre ni un « 1 contre 1 » ni un rejet unanime.
   - Il est suivi à part dans le shadow book, le classement et la table bayésienne par régime.
