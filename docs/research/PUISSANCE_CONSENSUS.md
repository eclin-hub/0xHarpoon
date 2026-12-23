# Le test du consensus peut-il conclure ? (synthétique)

**Non, pas en un an dans sa forme actuelle.** Avec 2,76 paris effectifs, il faudrait 61,9 % de paris quotidiens gagnants, marché
retiré et coûts doublés, pour conclure en 365 jours. À 55 %, déjà un très bon niveau, il faudrait environ 14 ans.
Aucun compte n'a été lu ; ce calcul ne dit pas si le consensus a un avantage, seulement s'il serait visible.

## Jours pour conclure (80 % de chances de voir un avantage réel)

| Paris gagnants, marché retiré | 52 % | 53 % | 55 % | 58 % |
|---|---|---|---|---|
| Gain net attendu, coûts ×1 / ×2, pb par jour | 2,1 / −0,9 | 4,7 / 1,7 | 9,8 / 6,8 | 17,4 / 14,4 |
| Marché retiré, coûts ×1 | > 20 000 | 11 299 | 2 403 | 720 |
| Marché retiré, coûts ×2 | jamais | > 20 000 | 5 178 | 1 066 |
| Écart brut à BTC, coûts ×2 | jamais | > 20 000 | > 20 000 | 10 358 |
| Écart brut au panier, coûts ×2 | jamais | > 20 000 | > 20 000 | 15 606 |

| Paris effectifs | 1 | 2,76 | 10 | 30 |
|---|---|---|---|---|
| Part de paris gagnants visible en un an, coûts ×2 | 68,6 % | 61,9 % | 57,2 % | 55,1 % |

## Ce qui change la réponse

1. **Retirer le marché.** Comparer un consensus sans direction nette au rendement brut de BTC ajoute tout le bruit de BTC : dix fois plus
   long à 58 %. Il faut fixer d'avance la sensibilité au marché et tester le reste.
2. **Plus de paris indépendants, pas plus de comptes.** Passer de 2,76 à 10 paris divise la durée par quatre.
3. **Moins de rotation.** À 55 % et coûts ×2 : 1 688 jours à 10 % du capital échangé par jour, 5 178 à 50 %, jamais à 100 %.

## Hypothèses du calcul

- Mesuré : dispersions quotidiennes sur 365 jours clos au 22/12/2026, 12 perps liquides choisis à la main. Panier 316 pb, BTC 257 pb,
  mouvement propre médian 160 pb. Le choix d'actifs vivants aujourd'hui est favorable.
- Rapporté : 2,76 paris effectifs, issus d'un prototype synthétique et non de vrais comptes. À remplacer par la valeur de la cohorte gelée.
- Supposé : rotation 50 % par jour, 6 pb par dollar échangé, capital investi une fois, jours indépendants, habileté constante, financement ignoré.
- Test : même séquence valable à tout instant que le laboratoire agentic, alpha de 0,83 % (rang 2). Contrôle simulé à queues épaisses :
  84 % de détection pour 80 % visés, aucune fausse alerte en 400 trajectoires de trois ans.

## Recommandation

Ne pas ouvrir la collecte de résultats sur 200 comptes avec l'espoir d'un verdict. Condition d'ouverture proposée : au moins 10 paris
effectifs mesurés sur l'instantané gelé, rotation sous 10 % par jour, marché retiré. Sinon, garder le consensus comme donnée descriptive.

```sh
node scripts/research_consensus_power.mjs   # 2 s, hors ligne
node --test test/consensus_power.test.mjs
```
