# Registre de recherche

Une ligne par piste, résultats agrégés seulement : ni adresse de portefeuille, ni vidéo, ni export brut. Aucune piste n'a les cinq
oui ; aucune n'autorise une promotion ou un ordre réel. « Rapporté » : chiffres transmis par Boussole, non rejoués dans ce dépôt.

| Piste | Source | Résultat au 23/12/2026 | Statut |
|---|---|---|---|
| Prop Lab, évaluation puis paiements | rapporté : 600 000 trajectoires synthétiques, 64 relevés | sans dérive : +13,76 $ par achat, 5,075 % obtiennent un paiement ; dérive −25 par jour : −12,68 $ ; coûts +20 % : le signe s'inverse | pas un avantage : dépend des règles et des coûts supposés |
| Prop Lab, zone de récupération | mesuré ici, synthétique (`PROP_RECOVERY.md`, branche `review/prop-recovery-diagnostic`) | signaux gagnants 50 % → 73 %, aucun gain brut | rejetée comme avantage |
| Consensus de 200 comptes Hyperliquid | rapporté : classement officiel gelé, rangs 31 à 230 | 105 comptes sur 200 sans volume sur 30 jours ; 2 pilotes sur 10 avec une position sur les perps principaux | consensus naïf non probant |
| Consensus, moteur de poches | rapporté : prototype de 200 poches de 500 $, données synthétiques | 2,76 paris effectifs sur 200 ; rotation 163 k$ après compensation, 213 k$ avant | mécanique seulement, aucun résultat de marché |
| Consensus, durée du test | mesuré ici, synthétique (`PUISSANCE_CONSENSUS.md`) | en un an, seul un taux de 62 % de paris gagnants serait visible ; environ 14 ans à 55 % | test non concluant dans sa forme actuelle : ne pas l'ouvrir pour un verdict |
| Table des actifs Hyperliquid | mesuré ici, métadonnées publiques (`HL_ACTIFS.md`) | 12 jetons au comptant reliés à un perp, 31 risques partagés entre deux places HIP-3 | outil, pas une piste |
| Idées tirées de vidéos | rapporté : 40 idées, 24 admises, 16 en quarantaine | 0 éligible à un test | hypothèses ; extraction faite hors de ce dépôt |
| Agentic, décisions de modèles | rapporté : Boussole, données synthétiques | Dot −0,38 %, Claude −1,32 %, fusion −1,47 % ; achat simple +0,65 %, tendance fixe +2,25 % | aucun avantage |
| Agentic, tendance 24 h sur BTC | collecte prospective ici (`AGENTIC_FORWARD.md`) | aucun résultat ; premier créneau le 23/12 à 20 h UTC | pré-enregistrée, collecte ouverte |
| Agentic, financement BTC et ETH | mesuré ici, données publiques passées (`PUISSANCE_FINANCEMENT.md`) | portage : +0,45 pb par jour au-delà du Trésor au mieux, 1,25 nécessaire pour le voir en un an | non enregistrée : aucun verdict possible |
| Paris croisés sur 39 perps liquides | mesuré ici, bougies publiques, sans signal (`LIMITE_UN_AN.md`) | 25 paris effectifs, marché retiré ; seuil fixé d'avance : 30 | non ouverte |
| Limite de tout test sur un an | mesuré ici (`LIMITE_UN_AN.md`) | seul un Sharpe annuel d'environ 5 serait certifié ; Sharpe 2 : plus de cinq ans | contrainte à connaître avant toute hypothèse |
| Agentic, agent sentiment sur dépêches BTC | collecte prospective ici (`agentic_h2.json`) | aucun résultat ; premier créneau le 24/12 à 0 h UTC | pré-enregistrée, prioritaire |
| Agentic, quatre bras (chiffres, officiel, réseaux, ensemble) sur BTC | collecte prospective ici (`agentic_h3.json`) | aucun résultat ; premier créneau le 24/12 à 0 h UTC | pré-enregistrée, collecte ouverte |
| Agentic, ablation de quatre sources sur sept actifs | mesuré ici, rejeu (`ABLATION_A1.md`) | poids égaux perdants partout ; 28 mesures, aucune sous 0,05 après correction (minimum 0,76) | aucun avantage ; réserve non ouverte |
| Test nul de l'ablation A1 | mesuré ici, 600 mondes sans signal (`NULL_N1.md`) | A1 pas mieux que la même recherche sans signal ; p corrigé minimal 0,067 sur BTC ; Sharpe corrigé au mieux 0,18 pour 0,95 exigé | aucun avantage ; réserve non ouverte |
| Agentic, influence des sources sur un modèle | mesuré ici, 192 réponses masquées (`ABLATION_A1.md`) | abstention à 100 % ; score déplacé de 0,02 à 0,04 pour 0,01 de bruit | influence réelle mais sans effet sur la décision |
| Prix de sortie des ligues | mesuré ici (`AUDIT_SORTIES.md`) | stops inscrits 43 pb trop favorablement | défaut de simulation, pas une piste |

Nombre d'essais de chaque recherche : `essais.jsonl`, ajout seul. Un test échoue si une hypothèse enregistrée y manque ou a changé.

## À lire avec prudence

- **Prop.** Une espérance positive sans dérive vient sans doute de la perte limitée au prix d'achat, pas d'un signal : environ 95 % des achats
  ne paient rien, et 20 % de coûts en plus suffisent à la rendre négative. Les règles contre l'empilement de comptes s'appliquent.
- **Consensus.** Choisir aujourd'hui les comptes d'un classement déjà connu, c'est choisir des gagnants passés : seule compte la suite,
  à partir d'un instantané gelé. Un compte illisible est « inconnu », jamais « sans position ».

## Tâche suivante, une seule

**Tenir H2 et H3 à chaque créneau de 4 h**, publier le résumé, un reçu par jour. Premier contrôle : part des abstentions et score de Brier par
bras. En ligne depuis `8692a06` : tableau comparatif, rejeu d'ablation, santé des sources. Mécanismes candidats : `THEORIE_DECISION.md`.
