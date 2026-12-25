# Semi-conducteurs : les données suffisent-elles ?

**Non. Pas de backtest.** Relevé du 25/12/2026. Il manque trois choses : les documents N-PORT, les cours des titres disparus et le coût d'emprunt passé.

## Ce que chaque source permet

| Besoin | Source essayée | Constat | État |
|---|---|---|---|
| Liste et dates des dépôts | `data.sec.gov`, iShares Trust (CIK 1100663) | répond ; heure d'acceptation à la seconde, date du portefeuille séparée | **bon** |
| Rattacher un dépôt à SOXX (S000004354) | même source | la série n'y figure pas ; elle est dans le document | bloqué |
| Composition du fonds | `www.sec.gov/Archives` | **403** : la SEC demande un contact dans l'en-tête des requêtes automatiques | bloqué |
| Jeux de données N-PORT de la SEC | `www.sec.gov` | **403**, même raison | bloqué |
| Identifiants (CUSIP vers symbole) | OpenFIGI | trois CUSIP essayés, trois retrouvés : Xilinx et Maxim, disparus, et Nvidia | **bon** |
| Cours ajustés, titres disparus | Stooq | page de contrôle du navigateur | bloqué |
| | Tiingo | compte gratuit requis ; couverture des titres disparus non confirmée | à vérifier |
| Scissions | données XBRL de `data.sec.gov` | rapport de 10 pour 1 de Nvidia (2024) retrouvé avec sa date de dépôt ; prévoir les doublons entre rapports | **bon** |
| Date de sortie de cote | dépôts de `data.sec.gov` | Xilinx : avis de retrait (25-NSE) du 14/02/2022 | **bon** |
| Dividendes, valeur payée lors d'un rachat | dépôts de `data.sec.gov` | non vérifié | à vérifier |
| Positions vendeuses | FINRA, relevés bimensuels et volumes quotidiens | sans clé ; Xilinx présent en 2020 | **bon** |
| **Coût d'emprunt passé** | QuantConnect, QuantRocket, S&P, Cboe | archives commerciales ; aucune archive gratuite trouvée | **manquant** |

Je n'ai pas contourné les refus, ni envoyé d'adresse à la SEC.

## Ce que l'on sait déjà

- **Le retard compte.** Sur les 1 629 dépôts N-PORT du fonds iShares visibles dans la page récente, le délai entre la date du portefeuille et le dépôt est de 52 jours au minimum et de 54 en médiane. Utiliser la date du portefeuille donnerait près de deux mois d'avance au test.
- **Quatre listes publiques par an.** Seul le troisième mois de chaque trimestre fiscal est public. Depuis 2019, cela fait une trentaine de listes : assez pour dater l'univers, pas pour en tirer un signal.
- **Une vente à découvert sans coût d'emprunt daté serait inventée.** FINRA donne les positions, pas leur prix.

## Autre voie pour les ventes

Hyperliquid cote plusieurs semi-conducteurs (Micron, AMD, Intel, Marvell, Sandisk, Broadcom, TSMC). Le financement y remplace le coût d'emprunt, et il est daté. Mais l'historique d'une heure commence fin mai 2026, soit deux ou trois listes N-PORT. C'est trop court pour un backtest, et une partie de cette période est réservée par B5.

## Ce qui débloquerait

1. **Un contact pour la SEC**, choisi par Lin, envoyé seulement à `sec.gov`. C'est la règle du site.
2. **Une source de cours avec les titres disparus**, compte gratuit ou licence, vérifiée sur des cas connus : Xilinx, Maxim, Cree/Wolfspeed.
3. **Le coût d'emprunt** : soit une archive payante, soit renoncer aux ventes et comparer un choix de titres acheteur au fonds SOXX. La seconde voie est gratuite, mais elle répond à une autre question.

Le point 1 seul ne suffit pas.
