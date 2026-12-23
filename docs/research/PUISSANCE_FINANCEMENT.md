# Hypothèse n° 2 sur le financement : non enregistrée

**Aucune règle simple sur le financement de BTC ou d'ETH ne donnerait un verdict en un an.** L'hypothèse n° 2 n'est donc pas écrite, et son
rang reste libre. Calcul du 23/12/2026 sur données publiques passées : il dimensionne le test, il ne prouve rien.

## 1. Portage : comptant acheté, perp vendu

Le seul montage peu bruité (3 à 6 pb par jour). Il encaisse un financement moyen de 1,6 pb par jour, mais un bon du Trésor à 3 mois en
rapportait 1,07 sans ce risque (3,9 % l'an).

| pb du capital par jour, coûts ×1 | Net | Au-delà du Trésor | Meilleur calendrier possible | Visible en un an |
|---|---|---|---|---|
| BTC, tout le capital placé | 1,52 | 0,45 | 0,63 | 1,25 |
| BTC, un quart gardé en marge | 1,14 | 0,07 | 0,30 | 1,20 |
| ETH, tout le capital placé | 1,54 | 0,47 | 0,58 | 1,53 |
| ETH, un quart gardé en marge | 1,16 | 0,09 | 0,24 | 1,25 |

- « Meilleur calendrier possible » connaît l'avenir jour par jour : **aucune règle d'entrée et de sortie ne peut faire mieux, et même
  elle resterait invisible en un an.** Pas besoin d'essayer des seuils.
- Coûts doublés : l'écart au Trésor tombe à 0,39 et 0,40 pb, ou à 0,03 et 0,04 avec marge.
- Ce rendement rémunère un risque (plateforme, jeton émis par un tiers, liquidation de la jambe vendue) ; ce n'est pas un avantage.

## 2. Pari directionnel guidé par le financement

Avec la moitié du capital, BTC bouge de 128 pb par jour et ETH de 153. Il faudrait gagner **33 pb par jour sur BTC ou 39 sur ETH**, soit
plus de quarante fois le financement moyen de la position, pour le voir en un an. Rien ne rend ce niveau plausible.

## Conséquence pour le laboratoire

Un seul actif et un pari à la fois ne révèlent que des avantages énormes ; cela vaut aussi pour l'hypothèse n° 1, dont la collecte
continue comme prévu. Pour voir un avantage réaliste, il faut beaucoup de paris indépendants, marché retiré (`PUISSANCE_CONSENSUS.md`).

## Limites

- Coûts : preneur 4,5 pb au perp et 7 pb au comptant (barème public), écart relevé une fois. Une année et une base sur 200 jours.
- Trésor : moyenne du taux DGS3MO (FRED). Variation de base mesurée sur les dernières bougies horaires, peut-être sans échange récent côté comptant.
- « Visible » : 80 % de chances de conclure, alpha de 0,83 % (rang 2), test valable à tout instant.

```sh
node scripts/research_funding_power.mjs   # quelques secondes, lecture seule, n'écrit rien
node --test test/funding_power.test.mjs
```
