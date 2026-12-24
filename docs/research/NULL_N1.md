# Test nul N1 : la recherche A1 rejouée sans signal

**Résultat : A1 ne fait pas mieux que la même recherche sans signal.** Plan écrit et poussé avant l'exécution (`1dcba22`), 600 mondes, réserve fermée.

Chaque monde garde les amplitudes, les grappes de volatilité, les corrélations entre actifs, le financement et la macro. Seul le sens de chaque
bougie est tiré au hasard, le même pour les sept actifs. Toute la recherche est ensuite refaite : 175 poids par actif, choix sur dev, lecture sur validation.

| Mesure | A1 réel | Médiane sans signal | 95 % sans signal | p | p corrigé |
|---|---|---|---|---|---|
| T1, meilleur Sharpe sur dev, sept actifs | 2,01 | 2,41 | 4,02 | 0,71 | 0,72 |
| T2, meilleur Sharpe sur validation | 2,74 | 1,32 | 3,69 | 0,15 | 0,45 |
| T3, BTC choisi sur dev, lu sur validation | 2,74 | −0,51 | 1,75 | 0,017 | 0,067 |
| T4, plus fort apport d'un groupe (score z) | 2,73 | 2,51 | 3,63 | 0,36 | 0,72 |

- Sans aucun signal, la recherche trouve en médiane un Sharpe de 2,41 sur dev : mieux que le vrai résultat.
- **Cas limite, BTC (T3).** Sous 0,05 seul, au-dessus après correction. La règle écrite d'avance dit non : pas de promotion, réserve non ouverte.
  Une hypothèse nouvelle, écrite avant, serait nécessaire pour y revenir.

## Sharpe corrigé du nombre d'essais

Formule de [Bailey et López de Prado](https://ssrn.com/abstract=2460551). Les 175 variantes se ressemblent (corrélation moyenne de 0,46 à 0,59) :
elles valent 71 à 95 essais. Il faut dépasser 0,95 ; le meilleur actif, BTC, atteint 0,18.

Sur les mondes sans signal, le seuil est franchi 0,2 fois sur 100, pour 5 attendues au plus. Le test est donc sévère : il protège des faux
positifs, mais peut manquer un avantage réel modeste.

## Coûts par régime

Coût par côté qui annule le gain brut de la variante à poids égaux, comparé au coût supposé d'A1. Quatre régimes par actif : volatilité haute ou basse,
volume haut ou bas.

- 28 cases : 4 refusées (moins de 30 opérations), 24 calculées. Dans 20 des 24, le gain brut ne paie pas le coût supposé.
- Les 4 autres : BTC (16,2 pb pour 5,5) et ETH (15,1 pour 6,5) en volatilité haute et volume bas ; Nasdaq (24,6 pour 12) et Nvidia (28,4 pour 12)
  en volatilité basse et volume haut. Quatre cases choisies après coup sur 24 ne sont pas une piste : le régime favorable change d'un actif à l'autre.
- **Coût réel par régime : refusé.** Aucune archive de carnet ne couvre la période. Le coût supposé est constant, alors qu'un volume bas coûte
  probablement plus cher.

## Limites

- Les signes au hasard effacent aussi le lien passé entre prix et financement : un monde nul est un peu plus simple que le marché.
- Les 2 000 décalages témoins d'A1 ne sont pas refaits dans chaque monde ; T4 les remplace.
- Deux ans pour BTC et ETH, 6 à 10 mois pour les autres. Un avantage faible y resterait invisible.

Détail : `null_n1_result.json`. Refaire : `node scripts/research_null_replay.mjs` (environ 80 s).

## Origine de la demande

Lot de trois vidéos publiques de @mirkovicdev, transmis par Boussole ; aucune vidéo téléchargée ni ouverte ici.

| Source | Idée retenue | Suite |
|---|---|---|
| [A](https://www.tiktok.com/@mirkovicdev/video/7722499061554875671) | un filtre de Kalman rapide masque l'écart, un filtre lent rate une rupture ; facteurs et résidus | filtre déjà présent dans les ligues (`kalman_regime`) : rien de recodé ; le mécanisme reste à tester dans THEORIE_DECISION.md |
| [B](https://www.tiktok.com/@mirkovicdev/video/7690566568249511190), collaboration commerciale | refaire toute la recherche sans signal ; coûts selon volatilité et liquidité | fait ici |
| [C](https://www.tiktok.com/@mirkovicdev/video/7711403501053660438) | cinq projets | aucune preuve de rendement, rien retenu |

[Attention Factors](https://arxiv.org/html/2510.11616v1) : Sharpe net de 2,28 rapporté sur 1998–2021, avec ses propres hypothèses de coût ; transmis par Boussole,
non vérifié ni reproduit ici.
