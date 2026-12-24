# Laboratoire agentic : collecte prospective et registre de reprise

Papier seulement. Aucun ordre, aucune clé, aucune dépense ajoutée, aucun branchement à `main`, aux ligues ou aux pages.
La page et la trace du modèle appartiennent à Boussole (`AGENTIC_TRADING.md`) ; ce document couvre la collecte et la preuve.

## Reprise (à lire en premier à chaque cycle)

```sh
node scripts/agentic_lab.mjs tick      # d'abord, à chaque cycle : quelques secondes ; lance aussi les quatre bras de H3 à l'ouverture du créneau
node scripts/agentic_lab.mjs brief     # si tick annonce agentAttendu : dépêches scellées du créneau
node scripts/agentic_lab.mjs decide <score> <confiance> "<raison>"   # 30 min au plus après l'ouverture du créneau
node scripts/agentic_lab.mjs publish   # résumé public, branche agentic-public, lu par la page en ligne
node scripts/agentic_lab.mjs verify    # chaîne intacte, décisions identiques au rejeu
node scripts/agentic_lab.mjs report    # témoins, coûts ×1 et ×2, verdict
node scripts/agentic_lab.mjs receipt   # à ajouter à agentic_receipts.jsonl une fois par jour
```

- Journal : `~/.harpoon-lab/agentic/journal.jsonl`, hors de Git, ajout seul. Chaque ligne porte l'empreinte de la précédente.
- Reçus publics : `agentic_receipts.jsonl`, empreinte de tête et couverture, sans donnée. Un reçu poussé date le journal.
- Si `verify` échoue : ne rien réparer, ne rien réécrire, le signaler.
- Une hypothèse enregistrée ne se modifie plus : le programme refuse un fichier changé. Nouvelle idée, nouvel identifiant, rang suivant.

## Ce qui est enregistré

| Source | État au 23/12/2026 |
|---|---|
| Marché BTC et ETH : carnet (10 niveaux), marque, oracle, volume, bougies horaires closes, financement réglé | actif, API publique Hyperliquid |
| Macro : DGS2, DGS10, DFII10, VIX, communiqués monétaires de la Fed | actif. Première lecture horodatée, seule preuve de disponibilité ; les révisions antérieures sont inconnues |
| Algorithmes maison : positions réelles D2 / D3 sur BTC et ETH | actif, état public publié, refusé au-delà de 90 min |
| X : première réception, engagement et son heure de mesure | **manquant** : ni accès payant ni cookies. Format prêt (`socialItem`) |
| Comptes Hyperliquid gelés, net comptant + perp et inconnus | **manquant** : la liste gelée n'est pas sur ce poste. Agrégat prêt (`cohortNet`, `HL_ACTIFS.md`) |
| Polymarket | **exclu** tant que l'exécution bid / ask / frais n'est pas validée |

À la première lecture, 200 bougies horaires réelles servent à amorcer le calcul de volatilité. Elles ne comptent dans aucun résultat.

Sources lues une fois par heure (`source_registry.mjs`) : Fed, BCE (communiqués et taux), BoJ, BoK, BEA, ALFRED, CFTC or, SEC Nvidia, contrats perpétuels
or, pétrole, indices et Nvidia (observation seule), titres des comptes
Bluesky vérifiés de Reuters, Bloomberg, NYT et WSJ (observation, hors H3). Refusent les lectures automatiques et restent absentes : BLS, EIA, USDA. Sans accès : X, TikTok,
fils complets Bloomberg et Reuters, contrats à terme CME. Format d'accueil des posts : `social_observation.mjs`, aucune observation reçue à ce jour.

H3 appelle le modèle par sessions neuves (`claude -p`, sans outil) : environ 13 000 jetons par créneau. Un échec technique ou un quota laisse le bras sans
décision ; le relevé suivant réessaie dans les 30 minutes, puis la position est gardée.

`tick` n'affiche ni score ni cible de H3 : l'agent de H2 lit cette sortie avant de décider. Ne pas lancer `report` entre `tick` et `decide`.

## Hypothèse n° 1 (`agentic_h1.json`, enregistrée le 23/12 à 19 h 31 UTC, premier créneau à 20 h UTC)

Sur BTC, toutes les 4 h : acheteur si la hausse des 24 dernières heures dépasse la moitié de sa volatilité habituelle, vendeur si la
baisse la dépasse, sinon liquidités. Moitié du capital de 10 000 $ fictifs. Aucun paramètre ajusté.

- **Causalité** : la décision lit ce qui était enregistré avant elle et s'exécute au carnet du relevé suivant. Relevé en retard de plus de 30 min, bougie absente ou marché illisible : maintien, avec son motif.
- **Coûts** : frais preneur 4,5 pb (barème public lu à la source), écart et profondeur du carnet observé, financement réglé. Frais et écart doublés en second calcul.
- **Témoins** : liquidités ; toujours acheteur ; acheteur aux mêmes heures ; signal inversé ; tendance 4 h ; mêmes positions décalées dans le temps.
- **Ablations** : sans zone neutre ; sans vente. La macro et les algorithmes maison sont lus, pas utilisés : aucune ablation possible à ce stade.
- **Condition de réussite** : trois fenêtres successives de 28 jours, inédites et chacune positive ; bornes basses au-dessus de zéro face aux liquidités, à l'acheteur aux mêmes heures et au signal inversé ; tout cela à coûts simples et doublés. Réussite = réplication sur ETH, pas promotion.
- **Essais multiples** : alpha de 2,5 % ici, puis 0,05 / (rang × (rang + 1)). Le total reste sous 5 % quel que soit le nombre d'hypothèses.
- **Abandon** : après trois fenêtres, écart nul ou négatif à l'acheteur aux mêmes heures. La suivante devra reposer sur une autre source que le prix.

## Ce qu'il faut attendre

Avec une variation quotidienne de 120 pb, il faudrait environ 81 jours pour certifier 50 pb nets par jour, 218 jours pour 30 et 505
jours pour 20. **Un avantage réaliste demandera donc plus d'un an.** Les premières semaines ne prouveront rien, dans un sens ou l'autre.

Un relevé dépend du poste allumé, session ouverte. Un trou de plus d'une heure retire la journée de l'évaluation.

### Incidents de collecte

| Date | Constat | Effet |
|---|---|---|
| 23/12/2026 | aucun relevé de 19 h 46 à 21 h 16 UTC : limite d'usage de 5 h atteinte (19 h 48, levée à 21 h 10) | premier créneau (20 h) en maintien pour retard ; journée d'ouverture, de toute façon incomplète |
| 24/12/2026 | aucun relevé de 0 h 01 à 2 h 16 UTC : neuf relèves T3 livrées d'un coup ; limite d'usage de 5 h atteinte, levée à 2 h 10 | décisions de 0 h de H1 (vendeur) et H2 (acheteur) expirées sans exécution, les deux restent hors marché ; le 24/12 ne comptera pas comme jour valide |
| 24/12/2026 | aucun relevé de 5 h 01 à 7 h 16 UTC : huit relèves livrées d'un coup ; limite d'usage de 5 h atteinte, levée à 7 h 10 | aucun créneau manqué, aucun ordre en attente ; journée déjà non valide |
| 24/12/2026 | créneau de 12 h UTC sans relève d'agent : limite d'usage atteinte dès 10 h, levée à 12 h 10 ; la collecte Windows n'a pas cessé | H2 et les quatre bras de H3 en maintien ; H1 décidée normalement |
| 24/12/2026 | créneau de 16 h UTC sans relève d'agent : limite d'usage atteinte, levée à 17 h 10 ; quota consommé en partie par les travaux de fond de 14 h 16 à 14 h 32 | H2 et les quatre bras de H3 en maintien ; H1 décidée normalement |

**Cause établie le 24/12 à 7 h 20 UTC** : les trois trous suivent le même message, « You've hit your 5-hour limit », relevé dans l'historique
du fil. Les premières versions de ce tableau disaient « cause non établie ». Ni le poste ni T3 ne sont en faute : chaque relève passe par
un modèle, donc un quota épuisé arrête aussi la collecte.

Depuis le 24/12 à 9 h 36 UTC, le relevé est fait par une tâche planifiée du poste, autorisée par Lin et indépendante du quota
(COLLECTEUR_WINDOWS.md). H2 et H3 attendent toujours la relève d'un agent : quota épuisé au créneau, c'est un maintien.
- Reçu du 24/12 à 0 h 01 UTC : `modelCalls` y vaut 0, valeur écrite en dur ; il y a eu 4 appels pour H3. Reçu laissé tel quel, compteur corrigé pour les suivants.

### Corrections de lecture du 24/12/2026 (journal et moteur de rejeu inchangés)

- **Taux sans risque daté.** La page appliquait le dernier taux à toute l'histoire : un taux de 5 % reçu à la fin changeait « Devant » en
  « Derrière » pour un même gain. Chaque taux vaut maintenant à partir du relevé qui l'a reçu (DGS3MO, intérêt simple, jours sur 365).
  Le premier taux date du 24/12 à 2 h 16 UTC, après le départ des trois essais : gain et taux partent donc de ce relevé, aucun taux n'est
  supposé avant. Période non couverte, ou aucune lecture depuis 7 jours : ND.
- **Sort des ordres.** Chaque décision publiée porte son sort (exécuté, expiré, inchangé, maintien, en attente), tiré du rejeu.
- **Sources.** Trois faits séparés : flux lu, éléments éligibles au dernier créneau, éléments remis à un décideur qui a répondu.
- **Horaires par lieu** (`lib/research/venue_hours.mjs`) : NYSE fermé à 18 h UTC le 24/12 et toute la journée du 25/12, d'après
  https://www.nyse.com/trade/hours-calendars ; hors de ces deux dates, « inconnu ». Module testé, pas encore branché.
- **Liste Hyperliquid 31–230** (figée le 23/12 à 18:57:39 UTC, empreinte `e9d60518…eb22a4`) : ni la liste ni son reçu ne sont sur ce poste.
  Rien n'est importé ni recréé ; H3 est inchangée.

## Résultats déjà connus, à ne pas confondre

Décisions de modèles sur données synthétiques, rapportées par Boussole : Dot −0,38 %, Claude Opus 5.6 −1,32 %, fusion de cinq
signaux fictifs −1,47 %, contre +0,65 % pour l'achat simple et +2,25 % pour la tendance fixe. Aucun avantage.

## Registre des hypothèses

| Rang | Hypothèse | Alpha | État |
|---|---|---|---|
| 1 | Tendance 24 h sur BTC | 2,5 % | collecte ouverte |
| 2 | Agent sentiment sur dépêches, BTC (`agentic_h2.json`) | 0,83 % | enregistrée le 23/12 à 22 h 17 UTC, premier créneau le 24/12 à 0 h UTC |
| 3 | Quatre bras sur BTC : chiffres, officiel, réseaux, ensemble (`agentic_h3.json`) | 0,42 %, partagé entre trois comparaisons | enregistrée le 23/12 à 22 h 55 UTC, premier créneau le 24/12 à 0 h UTC |

## Suite

1. Laisser courir la collecte ; un reçu par jour.
2. Fournir la liste gelée des comptes dans un fichier privé, hors Git, pour ouvrir cette source.
3. L'hypothèse n° 2 est enregistrée à la demande de Lin (sentiment d'abord), en sachant qu'un an ne suffira pas à la certifier (`LIMITE_UN_AN.md`). Sa valeur proche : dire si l'agent fait mieux qu'un lexique fixe sur les mêmes dépêches.
