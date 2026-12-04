# Alpha Research Blueprint — 0xHarpoon

*Chantier du 04/12/2026 : aire de Lévy (lead-lag), recherche hors GitHub Actions, panel LLM, coupure de X, terminal « Labo & Infra Alpha ».*

---

## 0. Ce qui a changé, en bref

| Brique | Où | État |
|---|---|---|
| Signature de chemin d'ordre 2 (aire de Lévy) | `lib/math/path_signature.mjs` | en production, testée (antisymétrie, signe du lead-lag) |
| Lévy dans Chimera (PM ↔ HL, matrice des majeurs, carnet L2 → prix) | `lib/paper/cross_venue.mjs`, `scripts/paper.mjs` | publié dans `cross_venue_signals.json` → section `levy` |
| Gène `levy_leadlag` + équipe **LevyPathLeadLag** | `blueprint.mjs`, `blueprint_eval.mjs`, `quant_vault.mjs` | **qualifiée D1Q** (Labo + protocole 35 graines) |
| Déséquilibre L2 dans les séries D2 (`s.imb`) | `league_engine.setLiveImbalance` | rempli à chaque cycle horaire |
| Métriques QuantStats D2 / D3 (Sortino, Calmar / RF, espérance, payoff) | `blueprint_eval.quantStats` | dans `leagues.json` |
| Panel LLM : décisions courtes, chiffrées, sans prudence artificielle | `decision.mjs` (`SYSTEM_PROMPT`), `router.mjs` | en production |
| Collecte X coupée par défaut | `config.mjs` (`x.enabled`), `--with-x`, variable `X_ENABLED` | aucun appel ni alerte X dans `problems` |
| Onglet « Labo & Infra Alpha » | `public/labo_core.js`, `public/labo.js` | publié sur GitHub Pages |
| Recherche parallèle hors Actions | `scripts/research_grid.mjs` | exemple : `docs/research/levy_grid.json` |

---

## 1. L'aire de Lévy comme détecteur de lead-lag

Pour un chemin 2-D $(X_t, Y_t)_{t=0..n}$ :

$$A(X, Y) = \tfrac12 \sum_{t=0}^{n-1} \big( (X_t - X_0)\,\Delta Y_t - (Y_t - Y_0)\,\Delta X_t \big) = \tfrac12 \sum_{s<t} (x_s y_t - y_s x_t)$$

avec $x, y$ les incréments. C'est la partie antisymétrique de la signature d'ordre 2 : la somme des covariances croisées « X avant Y » moins « Y avant X ». Donc $A(X,Y) > 0$ ⇔ X mène, $A(X,Y) = -A(Y,X)$ exactement. Les méthodes à signature sont utilisées dans la littérature de détection de lead-lag (Bennett, Cucuringu & Reinert 2022, *Lead-lag detection and network clustering for multivariate time series*, comparent plusieurs mesures par paire ; la formulation exacte retenue dans leur texte est à vérifier dans l'article complet).

**Piège évité.** Sur un seul long chemin, l'aire de deux browniens **indépendants** est d'ordre $n$, comme le signal : l'estimateur ne converge pas. On l'estime donc par **fenêtres glissantes courtes** (chemin redémarré tous les $m$ pas, aires moyennées). Pour un retard d'un pas et une corrélation $\rho$ sur incréments réduits, $\mathbb E[A_{\text{fenêtre}}] = \tfrac12\rho(m-1)$ ; le score $2\bar A / (m-1) \approx \rho$, borné dans $[-1, 1]$. Les tests le vérifient (score ≈ 0,4 pour $\rho = 0{,}4$ en moyenne sur 10 graines, ≈ 0 sans lien).

### Première lecture sur données réelles (état de production du 04/12/2026, `--no-net`)

| Paire | Score | Lecture |
|---|---|---|
| Carnet L2 → prix, **ETH** | −0,73 | le **prix mène le carnet** : la liquidité passive se repositionne après le mouvement |
| Carnet L2 → prix, **BTC** | −0,49 | idem |
| Carnet L2 → prix, Brent / SOL / XRP | +0,38 / +0,27 / +0,19 | le carnet précède le prix |
| Perp → cote Polymarket (marchés à seuil ETH, SOL, BTC) | −0,72 à −0,96 | la **cote suit le perp** avec retard |
| Majeurs (168 h) | ETH → HYPE +0,20, BTC → Brent +0,20, DOGE → HYPE +0,20 | liens faibles |

Conséquences : (1) la porte de Lévy du gène reste fermée sur BTC / ETH, exactement ce qu'elle doit faire ; (2) la branche `hl_leads` de Chimera (perp qui bouge, cote immobile → LONG Oui / Non) est la plus fondée, `pm_leads` doit rester rare ; la confiance du lead-lag ponctuel est désormais × (1 + ½·score) quand Lévy confirme et × 0,6 quand il contredit. Échantillon de quelques jours : à relire après 2 à 3 semaines de carnets.

---

## 2. Gène LevyPathLeadLag : protocole et résultats

**Signal** (`levy_leadlag`, paramètres bornés) : flux meneur = déséquilibre L2 `s.imb` (à défaut, mouvement de cote Polymarket lié `s.pm`) ; score de Lévy flux → rendements sur `lookback` barres, fenêtres de `window` ; si score ≥ `min_score`, signal = tanh(flux cumulé des `horizon` dernières barres, réduit) × force du score ; sinon 0.

**Labo synthétique.** Un canal `imb` a été ajouté aux scénarios D1 avec un générateur **séparé** (graine dérivée de l'actif) : les prix, cotes et funding de tous les scénarios existants sont identiques au bit près (test d'empreinte), donc aucun verdict D1 passé ne bouge. Son avance sur le prix a été **fixée a priori** (corrélation ≈ 0,12 avec le rendement des 2 barres suivantes, même ordre que l'avance de la cote PM synthétique) et jamais réglée sur les résultats.

**Sélection.** 96 réglages essayés sur les **5 graines du Labo seulement** (PF médian 1,12 ; lookback 168 h en tête partout). Retenu : lookback 168, window 4, min_score 0,15, horizon 2, entrée 0,4, stop 2 ATR, objectif 3 ATR, 12 h max.

| Jeu | Trades | PF | DD max | Survie |
|---|---|---|---|---|
| Labo (5 graines) | 581 | 1,464 | 3,6 % | 100 % |
| Hors échantillon (10) | 1 060 | 1,367 | 5,4 % | 100 % |
| Réserve (10) | 890 | 1,329 | 4,5 % | 100 % |
| Neuves (10) | 1 046 | 1,389 | 5,5 % | 100 % |
| **Protocole 35 (30 hors Labo, poolé)** | **2 996** | **1,362** | **5,5 %** | **100 %** → **D1Q** |

**Ablation honnête.** Sans la porte de Lévy (suivre le flux en permanence) : PF hors Labo 1,343, mais 7 011 trades et DD 7,4 %. Dans le labo, l'avance du flux est **stationnaire**, donc la porte n'ajoute presque rien au PF ; elle divise le nombre de trades par 2,3 et réduit le drawdown. Sa vraie raison d'être est le marché réel, non stationnaire (cf. BTC / ETH ci-dessus, où le prix mène). **Le labo prouve que le détecteur extrait une avance faible ; seule la D2 dira si cette avance existe sur Hyperliquid.**

**Live.** Tant que `s.imb` n'a pas 60 % des 168 dernières barres renseignées, le gène se rabat sur la cote Polymarket liée ; l'historique L2 se remplit à chaque cycle horaire (≈ 7 jours pour basculer).

---

## 3. Infra hybride gratuite : recherche hors GitHub Actions

GitHub Actions est fait pour **exécuter** (cycle horaire, 15 min max), pas pour **chercher**. La recherche lourde tourne ailleurs, et seuls des Blueprints JSON déclaratifs reviennent dans le dépôt.

```
 ThinkPad 32 Go (Node, 12 threads)          Google Colab (Python, GPU optionnel)
  scripts/research_grid.mjs                  exploration : iisignature / esig (signatures
  = moteur exact du Labo D1                  d'ordre > 2), hftbacktest sur L2 tick,
  worker_threads, 0 dépendance               Riskfolio-Lib (HRP / CVaR), quantstats
            │                                          │
            └──────── idée validée ? → traduite en Blueprint borné (blueprint.mjs)
                                  │
                 protocole 35 graines (runProtocol35) : 30 graines jamais vues
                                  │
              équipe Quant Vault (quant_vault.mjs, protocol: "35") + test
                                  │
             git push → cycle horaire : D1 → D1Q → D2 (vrais prix) → D3 (vote)
```

**Règles de discipline (non négociables)**

1. **Le même moteur partout.** `research_grid.mjs` importe `lib/paper/synthetic_market.mjs` : un résultat local est reproductible au bit près en production. Une idée testée en Python sur Colab n'est qu'une **hypothèse** tant qu'elle n'a pas été réécrite en blocs bornés et repassée par ce moteur.
2. **Sélection sur le Labo seulement.** Classement sur les graines 1…5 ; les bases 1000 / 5000 / 13000 du protocole ne servent qu'au verdict final des top-k. Ne jamais itérer « jusqu'à ce que le protocole passe ».
3. **Compter les essais.** Le nombre de réglages essayés est imprimé et reporté dans le commentaire de l'équipe (96 pour LevyPathLeadLag) : plus on essaie, plus la barre doit monter (esprit du *deflated Sharpe ratio*).
4. **Ablation obligatoire** : chaque bloc nouveau doit montrer ce qu'il apporte contre la même stratégie sans lui.
5. **Données réelles en complément**, jamais à la place : carnets L2 publics d'Hyperliquid (API `l2Book`, archives publiques à vérifier avant tout téléchargement volumineux), historique CLOB Polymarket (`prices-history`, déjà utilisé par les ligues).

**Commandes**

```
node scripts/research_grid.mjs docs/research/levy_grid.json --top=4 --out=levy.json
```

Sur 11 workers, la grille d'exemple (24 réglages × 5 scénarios de 500 h) prend 1,7 s ; une grille de 10 000 réglages tient en une dizaine de minutes sur le ThinkPad. Sur Colab : `!curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs`, cloner le dépôt, même commande.

---

## 4. Panel LLM : décisions courtes et chiffrées

**Constat externe.** Alpha Arena Saison 1 (nof1, oct.–nov. 2025, 10 000 $ réels par modèle sur Hyperliquid) : Qwen 3 Max en tête (+22 %), GPT-5 dernier (≈ 3 733 $ restants), plus de la moitié des modèles dans le rouge. Les organisateurs eux-mêmes parlent d'expérience préliminaire (biais de prompt, échantillon de 17 jours) : **signal faible, pas une loi**. Notre propre classement (`llm_ranking.json`) va dans le même sens : la sur-rationalisation (raisonnement long, prudence générique) n'a pas produit d'alpha.

**Ce qui change**

- Message système des votants : « trader, pas commentateur », pas de préambule ni de précaution générique, **OPEN quand les chiffres le justifient, REJECT seulement pour une faille chiffrée** ; raison en 10 mots, chiffres d'abord. Le budget de 2 500 tokens est tenu (prompt réécrit plus court).
- **Le 4ᵉ siège contrarien reste le seul avocat du diable** (message propre, inchangé).
- Arbitre : décision sans préambule.
- OpenRouter : modèles directs à faible sur-refus en tête de la liste de préférence (Hermes 4 70B, Hermes 3 405B, Qwen3 235B instruct) **seulement s'ils sont au catalogue gratuit**. Hermes 4 70B n'a plus de fournisseur sur OpenRouter depuis le 09/10/2026 : en pratique l'ordre précédent s'applique jusqu'à son retour.
- Garde-fous **inchangés** : citation obligatoire des REJECT, quorum de 2 votes LLM, verrou anti-contre-tendance en krach, moteur de risque. Un prompt moins prudent ne peut pas ouvrir plus gros : la taille ne dépend jamais du LLM.

---

## 5. Benchmark externe : ce qu'on garde, ce qu'on écarte

**« LSE Terminal ».** Aucune source publique vérifiable n'a été trouvée sous ce nom (recherche web du 04/12/2026 : seuls l'Open-Source Risk Engine du LSEG, Fincept Terminal, QuantConnect LEAN et OpenBB ressortent). On retient donc les principes génériques d'un terminal quant, appliqués à l'onglet « Labo & Infra Alpha » : **densité** (une valeur signée par cellule, couleur proportionnelle à la force), **clavier** (1 / 2 / 3 pour sauter de bloc), **panneaux de flux** (carnet L2 → prix, cote → perp) et **pipeline visible** (local → D1Q → D2 → D3).

| Dépôt | Ce qu'on retient | Ce qu'on écarte |
|---|---|---|
| `hftbacktest` | modèle de file d'attente et de latence pour remplir des ordres sur L2 : prochaine étape pour juger le gène Lévy à une échelle plus fine que l'heure (Colab) | le HFT en production : impossible sur un cycle GitHub Actions horaire |
| `quantstats` | Sortino, Calmar (annualisé à partir de 30 jours, sinon facteur de récupération), espérance par trade, payoff, PSR : **adoptés** (`quantStats`) | les « tearsheets » HTML : notre page les remplace |
| `Riskfolio-Lib` | HRP / CVaR pour pondérer les champions D3 dans le méta-ensemble (aujourd'hui PSR × orthogonalité) : piste Colab | l'optimisation moyenne-variance sur 3 stratégies : sur-ajustée |
| `Polymarket/agents` | récupération structurée du contexte d'un marché avant le vote | l'exécution autonome par LLM : chez nous, le LLM vote, le code exécute |
| AlphaGPT (minage de facteurs par LLM) | même boucle que notre Flux ∞ : idée → grammaire bornée → backtest → sélection | les facteurs en code libre généré par LLM : nos Blueprints restent déclaratifs |

**Bruit écarté** : paris sportifs (« sport »), signaux de foule sociaux sans mécanique testable, listes de « top repos » sans backtest reproductible.

---

## 6. Coupure de X

Le compte X a sauté et aucun signal X n'a produit de stratégie retenue en D2. Depuis ce chantier :

- `CONFIG.x.enabled = false` ; `runXAlpha({ x: false })` ne lance aucune requête X et n'écrit aucun avertissement `[X]` ; **RSS, arXiv et chasse Builders** continuent d'alimenter les flux ε / ∞ et `x_alpha.json` reste publié (vue des ligues, régime).
- Workflow : installation Python, diagnostic et `--with-x` ne s'activent qu'avec la variable de dépôt `X_ENABLED = true`. Le code, les secrets et le drapeau restent en place pour une future infra dédiée.
- Vérifié : `--dry-run --no-net --no-llm` sur l'état de production → `problems: []`.

---

## 7. Limites et prochaines étapes

1. **D2 est le seul juge.** LevyPathLeadLag doit maintenant faire ses 15 trades réels, PSR ≥ 0,75, PF ≥ 1,30.
2. Le flux L2 n'est relevé qu'une fois par heure : l'avance réelle du carnet se joue souvent en secondes. Étape suivante : enregistrer des carnets à haute fréquence sur le ThinkPad, mesurer l'aire de Lévy à 1 s / 1 min avec `hftbacktest`, et ne remonter dans 0xHarpoon que ce qui survit à l'heure.
3. Signatures d'ordre 3 (aires itérées) et réseau lead-lag (clustering de Bennett et al.) sur tout l'univers Hyperliquid : Colab.
4. Relire la matrice des majeurs et les scores carnet → prix après 2 à 3 semaines ; un score qui change de signe d'une semaine à l'autre n'est pas une structure.
