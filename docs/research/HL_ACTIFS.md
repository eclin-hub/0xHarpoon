# Table des actifs Hyperliquid (branche `review/hl-asset-map`)

But : savoir quel risque porte chaque instrument, pour que « comptant acheté, perp vendu » compte zéro et non deux paris. Module pur
`lib/research/hl_assets.mjs`, relié ni au moteur, ni aux pages, ni aux workflows. Aucun portefeuille interrogé.

## Règle

Deux instruments portent le même risque si leur nom le suggère **et** si, dans le même instantané, leurs prix sont à 1 % près avec au
moins 1 000 $ échangés sur 24 h. Sinon l'instrument est « inconnu », avec un motif. Un inconnu est listé à part et l'exposition du
compte est déclarée incomplète ; il ne vaut jamais « sans position ». Une position n'utilise jamais une table lue après elle.

## Relevé du 23/12/2026, 19 h 17 UTC

| Instruments | Reliés ou uniques | Inconnus |
|---|---|---|
| Perps principaux (235) | 177 | 58 retirés de la cote |
| Perps HIP-3, dix places (355) | 200 | 151 retirés, 3 homonymes à un autre prix, 1 homonyme sans volume |
| Jetons au comptant (526) | 13, dont l'USDC | 323 sans perp du même nom, 180 sans paire USDC cotée, 10 sans volume suffisant |

- Reliés à un perp : `UBTC`, `UETH`, `USOL`, `UPUMP`, `UENA`, `UXPL`, `UMON`, `UZEC`, `UAVAX`, `HYPE`, `PURR`, `STABLE`, à 35 pb près au plus.
- **Le nom trompe.** Les jetons au comptant `PUMP`, `BERA` et `TRUMP` cotent 96 à 99,9 % sous le perp du même nom, et `PEPE` environ
  100 fois au-dessus, sans volume ce jour-là : inconnus, donc jamais confondus avec le perp. `xyz:STX` et `para:STX` ne sont pas au prix du perp `STX`.
- 31 actifs sont cotés sur deux places HIP-3 (`xyz:NVDA` et `io:NVDA`) : un consensus naïf y verrait deux paris.

## Limites

- Un même risque sous deux noms différents n'est pas relié : ETF et action, indice et son levier (`SMH`, `SOXL`), deux tickers de pétrole.
- Un jeton relié reste un certificat émis par un tiers : le risque d'émetteur n'est pas mesuré.
- Le statut dépend du volume du jour : geler la table avec la cohorte, ne pas la recalculer après coup.
- Les seuils (1 %, 1 000 $) sont des choix, pas des estimations.

```sh
node scripts/hl_asset_map.mjs        # 2 s, sans clé, n'écrit rien
node --test test/hl_assets.test.mjs  # fixtures inventées
```
