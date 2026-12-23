# Registre de recherche

Une ligne par piste, résultats agrégés seulement : ni adresse de portefeuille, ni vidéo, ni export brut. Aucune piste n'a les cinq
oui ; aucune n'autorise une promotion ou un ordre réel. « Rapporté » : chiffres transmis par Boussole, non rejoués dans ce dépôt.

| Piste | Source | Résultat au 23/12/2026 | Statut |
|---|---|---|---|
| Prop Lab, évaluation puis paiements | rapporté : 600 000 trajectoires synthétiques, 64 relevés | sans dérive : +13,76 $ par achat, 5,075 % obtiennent un paiement ; dérive −25 par jour : −12,68 $ ; coûts +20 % : le signe s'inverse | pas un avantage : dépend des règles et des coûts supposés |
| Prop Lab, zone de récupération | mesuré ici, synthétique (`PROP_RECOVERY.md`, branche `review/prop-recovery-diagnostic`) | signaux gagnants 50 % → 73 %, aucun gain brut | rejetée comme avantage |
| Consensus de 200 comptes Hyperliquid | rapporté : classement officiel gelé, rangs 31 à 230 | 105 comptes sur 200 sans volume sur 30 jours ; 2 pilotes sur 10 avec une position sur les perps principaux | consensus naïf non probant |
| Consensus, moteur de poches | rapporté : prototype de 200 poches de 500 $, données synthétiques | 2,76 paris effectifs sur 200 ; rotation 163 k$ après compensation, 213 k$ avant | mécanique seulement, aucun résultat de marché |
| Idées tirées de vidéos | rapporté : 40 idées, 24 admises, 16 en quarantaine | 0 éligible à un test | hypothèses ; extraction faite hors de ce dépôt |
| Prix de sortie des ligues | mesuré ici (`AUDIT_SORTIES.md`) | stops inscrits 43 pb trop favorablement | défaut de simulation, pas une piste |

## À lire avec prudence

- **Prop.** Une espérance positive sans dérive vient sans doute de la perte limitée au prix d'achat, pas d'un signal : environ 95 % des achats
  ne paient rien, et 20 % de coûts en plus suffisent à la rendre négative. Les règles contre l'empilement de comptes s'appliquent.
- **Consensus.** Choisir aujourd'hui les comptes d'un classement déjà connu, c'est choisir des gagnants passés : seule compte la suite,
  à partir d'un instantané gelé. Un compte illisible est « inconnu », jamais « sans position ».

## Tâche suivante, une seule

**Table canonique des actifs Hyperliquid (spot ↔ perp), à partir des métadonnées publiques, sans aucun portefeuille.**

Pourquoi : sans elle, un compte qui tient l'actif au comptant et vend le perp compte pour deux paris opposés ou deux paris
identiques. Le consensus, la compensation et le nombre de paris effectifs en dépendent.

Livrable : module pur, fixtures, test ; branche isolée ; aucune interface, aucun branchement au moteur.

1. Chaque actif a une clé, une unité (`kPEPE` = 1 000 PEPE) et une place (perp principal, perp HIP-3, comptant).
2. Un nom ambigu, absent ou enveloppé sans preuve reste « inconnu » et compte à part, jamais à zéro.
3. L'instantané porte son heure de lecture ; une position antérieure n'utilise pas une table postérieure.
4. Cas à passer : comptant + perp opposé = exposition nette nulle ; même nom sur deux places = deux instruments, un seul risque ;
   actif retiré de la cote ; deux jetons au même nom.

Ensuite seulement : cohorte de comptes gelée à une date, levier plafonné, comparaison à BTC et à un panier équipondéré, coûts simples
et doublés.
