# Contrat `paper/pm_book_tape.json` — carnets publics Polymarket, collecte prospective

Producteur : `lib/paper/pm_book_tape.mjs`, appelé par le cycle horaire `scripts/paper.mjs` sur le runner GitHub Actions
(lecture seule de `clob.polymarket.com/book`, aucun secret, aucun ordre). Publié tel quel par `scripts/snapshot.mjs`.

- Chemin servi (GitHub Pages) : `paper/pm_book_tape.json` (relatif à la racine du site, comme `paper/leagues.json`)
- Chemin d'état : `data/paper/pm_book_tape.json` sur la branche `state`
- Fréquence : un relevé par cycle horaire ; un second relevé dans la même heure UTC remplace le premier
- Taille visée : < 1,5 Mo (14 jours × 12 marchés × 24 h, historique en colonnes numériques)

Conventions : prix = probabilité en dollars par part (0 < p < 1) ; tailles = nombre de parts ; montants en USD ;
horodatages ISO 8601 UTC (`at`) ou millisecondes Unix (`bookTs`) ; `null` = inconnu ou carnet trop mince, jamais 0.

```jsonc
{
  "version": 1,
  "updatedAt": "2026-12-13T10:05:12.000Z",       // fin du dernier relevé
  "source": "clob.polymarket.com/book (runner GitHub Actions, lecture seule)",
  "budgetsUsd": [10, 25, 50],                     // budgets simulés, dans cet ordre partout
  "depthLevels": 10,                              // niveaux gardés par côté dans `latest`
  "retentionDays": 14,
  "histColumns": [                                // ordre des colonnes de `markets[].hist`
    "t",                                          // secondes Unix de l'heure du relevé
    "yesBid", "yesAsk", "noBid", "noAsk",         // meilleurs prix
    "yesBuy10", "yesBuy25", "yesBuy50",           // prix moyen d'achat au marché du budget (null si carnet trop mince)
    "noBuy10", "noBuy25", "noBuy50",
    "yesSell10", "yesSell25", "yesSell50",        // prix moyen de vente de budget/mid parts (null si trop mince)
    "noSell10", "noSell25", "noSell50"
  ],
  "universe": {                                   // biais de sélection : ce qui a été vu, éligible, retenu
    "catalogAt": "2026-12-13T10:00:02Z", "catalogRows": 100, "catalogMarkets": 92, "yesNoEligible": 64, "selected": 12,
    "rule": "Oui / Non, liquidité ≥ 1000 $, suivis d'abord puis volume 24 h décroissant, 12 au plus"
  },
  "markets": [
    {
      "rank": 1, "selectedBy": "volume",           // "suivi" (déjà dans le journal) ou "volume" (nouveau, par volume 24 h)
      "cid": "0x…",                               // conditionId (identifiant du marché)
      "q": "Will …?",                             // intitulé
      "slug": "…", "end": "2026-12-31T00:00:00Z", "vol24": 1234567,
      "yes": { "name": "Yes", "token": "123…" },  // première issue du marché (YES)
      "no":  { "name": "No",  "token": "456…" },  // seconde issue du MÊME marché (NO)
      "latest": {
        "at": "2026-12-13T10:05:11.000Z",
        "yes": {
          "bookTs": 1797156311000,                // horodatage du carnet renvoyé par le CLOB (ms ; secondes converties)
          "lagMs": 1200,                          // heure du relevé (latest.at) − bookTs : âge du carnet vu par le runner
          "levels": { "bid": 37, "ask": 41 },     // nombre de niveaux reçus (avant troncature à depthLevels)
          "depthUsd": { "bid": 18250.4, "ask": 9120.0 },   // Σ prix × taille sur TOUS les niveaux reçus
          "bids": [[0.61, 1520.5], …],            // [prix, taille], du meilleur au pire, ≤ depthLevels
          "asks": [[0.62, 830], …],
          "bestBid": 0.61, "bestAsk": 0.62, "mid": 0.615, "spread": 0.01,
          "tick": 0.01, "minSize": 5,
          "buy":  { "10": { "avgPx": 0.6200, "shares": 16.13, "slip": 0.005, "full": true }, "25": {…}, "50": {…} },
          "sell": { "10": { "avgPx": 0.6100, "shares": 16.26, "slip": 0.005, "full": true }, … }
          // slip = |avgPx − mid| en points de probabilité ; full = false si le carnet entier ne suffit pas (avgPx null)
        },
        "no": { … même forme … },
        "parity": { "askSum": 1.01, "bidSum": 0.99 }   // yesAsk + noAsk et yesBid + noBid (null si un côté manque)
      },
      "hist": [[1797156000, 0.61, 0.62, 0.38, 0.39, 0.62, 0.6204, 0.621, …]]
    }
  ],
  "errors": ["0x…|Yes : HTTP 404"]                // erreurs du dernier relevé (marché gardé, côté manquant → null)
}
```

Sélection des marchés : marchés Oui / Non (issues « Yes » puis « No », chacune avec jeton ; marchés à deux équipes écartés),
un par `cid`, de `paper/pm_catalog.json` ; ceux déjà suivis
et toujours actifs d'abord (continuité de l'historique), puis les plus gros volumes 24 h, liquidité ≥ 1 000 $, 12 au plus.
Un marché qui quitte le catalogue garde son historique jusqu'à expiration de la rétention, sans `latest` mis à jour.

Usage prévu : comparer le coût d'exécution journalisé des trades Polymarket (champ `exec`) au coût mesuré ici pour le même
budget, et à la règle du simulateur. Aucun relèvement de `grossEdge`, aucun changement de la règle D3 sur cette base.
