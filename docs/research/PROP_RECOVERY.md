# Prop Lab : zone de récupération, barrières et taux de réussite (23/12/2026)

Diagnostic **synthétique**. Aucune donnée de marché, aucun ordre, aucune interface. Il ne reproduit la stratégie de personne et ne prédit aucun taux de réussite réel.

## Ce que disent les sources

| Source | Chiffre publié | Ce qu'il ne dit pas |
|---|---|---|
| [IQ Capital, M. Conti](https://www.iqcapital.io/success-stories/MatteoConti) | 49,8 % par essai sur 20 000 simulations ; 93,6 % sur 4 essais | 93,6 % est exactement 1 − (1 − 0,498)⁴ : les essais sont supposés indépendants. Ce n'est pas un retrait. |
| Même page | longs : 80 points risqués pour 40 ; 64 % de trades gagnants sur plus de 4 000 | Avec ces seules sorties, il faut 66,7 % avant frais ; 64 % perdraient 3,2 points par trade. Le 64 % regroupe tous les trades : l'espérance réelle est donc inconnue, ni prouvée ni réfutée. |
| [Topstep, année 2025](https://www.topstep.com/electronic-communication-disclosure) | 16,8 % des Combines ; 51,8 % des participants au moins une fois ; 33,3 % des participants financés ont reçu un retrait | Unités différentes : essais, participants, participants financés. Ni à multiplier, ni à utiliser pour calibrer. |
| [Algorithms 19(6), 442](https://www.mdpi.com/1999-4893/19/6/442) | creux d'équité 79,97 %, creux de solde 13,98 % | Une paire, levier 1:500. Autre système, cité pour l'écart entre les deux creux. |
| Vidéo TikTok de J. | 3 232 backtests, 36 trades, passage simulé (chiffres transmis par Boussole, vidéo non consultée) | Paramètres inconnus : pas de réplication possible. |

## La géométrie seule fait déjà beaucoup

Prix sans aucun avantage, sans frais, objectif 3 000 $ et perte maximale 2 000 $ :

| Plancher | Probabilité de passer |
|---|---|
| Fixe | 40 % |
| Suiveur continu | 22,3 % |
| Suiveur continu, arrêté au capital de départ | 24,5 % |

Un taux de réussite ne prouve donc rien sans les règles exactes et ce témoin.

## Zone de récupération (exemple jouet)

| Jambe | Taille | Exposition brute | Exposition nette | Perte marquée à la frontière suivante |
|---|---|---|---|---|
| 1 | 1 | 1 | +1 | −1 R |
| 2 | 3 | 4 | −2 | −3 R |
| 3 | 6 | 10 | +4 | −7 R |
| 4 | 12 | 22 | −8 | −15 R |

Mêmes signaux, même perte prévue de 600 $ par signal, monde sans avantage :

| Variante | Signaux gagnants | Brut par signal | Net par signal | Pire latent | Creux d'équité / de solde, 20 jours |
|---|---|---|---|---|---|
| Sans récupération | 50,0 % | −0,5 $ ± 1,5 | −24,5 $ | −2 267 $ | 6 858 $ / 6 569 $ |
| Plafonnée à 2 jambes | 69,7 % | −0,8 $ ± 0,7 | −20,6 $ | −2 125 $ | 4 008 $ / 3 749 $ |
| Complète, 4 jambes | 73,2 % | +0,1 $ ± 0,2 | −6,5 $ | −1 706 $ | 1 288 $ / 1 096 $ |

- La récupération fait passer les signaux gagnants de 50 % à 73 % **sans créer de gain**. Un taux de réussite élevé n'est pas un avantage.
- À risque égal, elle perd moins en dollars parce qu'elle engage 15 fois moins au départ. À première taille égale, sa perte prévue est 15 fois plus grande.
- La perte prévue n'est pas un plafond : l'exécution au prix observé la dépasse, jusqu'à 3,8 fois ici.

## Essais, comptes financés et retraits

Compte générique de 50 000 $, 4 essais de 60 jours au plus. Compte financé et retraits **hypothétiques** : 4 % de gain, 5 jours gagnants, moitié retirée, 5 000 $ au plus, partage 90 %, 49 $ par essai et 149 $ d'activation. Variante sans récupération :

| Monde et ordre des journées | 1 essai | Au moins 1 sur 4 | Si indépendants | Écart | 1ᵉʳ retrait | 2ᵉ retrait |
|---|---|---|---|---|---|---|
| Sans avantage, ordre réel | 27,4 % | 71,8 % | 72,3 % | −0,5 ± 1,0 pt | 15,1 % | 5,4 % |
| Régimes persistants, ordre réel | 34,6 % | 66,9 % | 81,7 % | **−14,8 ± 0,9 pt** | 29,3 % | 17,3 % |
| Régimes, blocs de 20 jours | 34,0 % | 65,9 % | 81,0 % | −15,1 ± 0,8 pt | 27,0 % | 14,6 % |
| Régimes, blocs de 5 jours | 33,9 % | 73,6 % | 80,9 % | −7,3 ± 0,9 pt | 21,8 % | 9,0 % |
| Régimes, journées mélangées | 27,8 % | 71,8 % | 72,8 % | −0,9 ± 1,1 pt | 15,0 % | 6,3 % |

- **Supposer l'indépendance surestime la réussite sur 4 essais de 15 points** quand les régimes durent, pour cette variante. L'écart est faible pour la version plafonnée (−1,7 ± 0,8 pt) et nul pour la version complète.
- **Mélanger les journées efface l'effet.** Les blocs de 5 jours en gardent la moitié, ceux de 20 jours le retrouvent.
- **Réussir n'est pas être payé** : sans avantage, 71,8 % passent au moins une fois et 15,1 % reçoivent un premier retrait.
- La version complète passe 1,2 % des essais sans avantage : à risque égal, sa taille est trop petite pour l'objectif.

Le résultat net moyen des cycles est positif pour les deux premières variantes, même quand chaque signal perd de l'argent (+215 $ ± 19 sans récupération). Cela vient du contrat supposé, qui limite la perte aux frais, et de retraits hypothétiques. **Ce n'est pas un résultat de trading ni une prévision** : les limites journalières, les plafonds de contrats et les refus de retrait ne sont pas modélisés.

Dans le monde à régimes, la récupération gagne un peu avant frais (+20 $ par signal pour la version plafonnée), car une tendance l'aide dans les deux sens. Ce monde n'est donc pas neutre pour elle.

## Verdict

Aucun avantage établi et aucune piste à porter dans l'interface. Pour aller plus loin, il faut une bande réelle datée, les règles exactes d'un fournisseur et un signal figé par l'équipe OSS. Le même moteur comparera alors ses trois variantes, avec des blocs de 20 jours et un plancher de comparaison sans avantage.

## Reproduire

```
node --test test/paper/prop_recovery.test.mjs
node scripts/research_prop_recovery.mjs 150 20261223
```

150 bandes indépendantes de 1 500 jours par monde ; erreurs types entre bandes, jackknife pour l'écart. Code : `lib/paper/prop_recovery.mjs`.
