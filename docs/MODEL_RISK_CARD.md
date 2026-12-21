# Carte de risque de modèle : hypothèse → cohorte → coûts → décision

Audit reproductible d'une hypothèse de stratégie sur un journal de trades **papier**. Aucun réseau, aucune clé, aucun ordre.
Par défaut, la carte est **descriptive**. Elle donne le PF brut, le PF net et les coûts sur une cohorte figée à l'avance, avec
des avertissements. Elle ne promeut jamais rien. Quand les données ne permettent même pas de décrire honnêtement la cohorte,
elle s'abstient.

- Code : `lib/model_risk_card.mjs` (fonctions pures), CLI `scripts/model_risk_card.mjs`
- Tests : `test/model_risk_card.test.mjs`
- Fixtures synthétiques : `test/fixtures/model_risk/`, dont `qa/` (un défaut par fichier), régénérées par
  `node scripts/gen_model_risk_fixtures.mjs` (graine fixe)
- Le verdict existant (`lib/paper/verdict.mjs`) et l'application ne sont pas modifiés.

```sh
npm run risk-card -- --demo
node scripts/model_risk_card.mjs --trades=journal.json --hypothesis=hypothese.json --out=carte.md --json=carte.json
node scripts/model_risk_card.mjs --demo --diagnostic-sequence     # diagnostic exploratoire, voir § 4
```

Code de sortie 0 si la carte est produite, quelle que soit la décision. Code 2 si l'entrée est illisible ou si l'hypothèse est
invalide : rien n'est alors écrit sur la sortie standard.

## Pourquoi descriptive

Le journal est un **historique non contrôlé**. Les trades n'ont pas été collectés sous un protocole pré-enregistré, ils
peuvent se chevaucher ou partager une exposition, et la même cohorte a pu être regardée plusieurs fois. Sur un tel
historique, un intervalle de confiance n'est pas une preuve, et une projection du type « encore ~k trades pour trancher »
n'a pas de sens. La carte n'affiche donc ni certification ni projection. Les seules décisions possibles sont :

| décision | sens |
|---|---|
| `NON_CONCLUANT` | abstention : la cohorte ne peut pas être décrite sans biais (voir § 2 et § 3), ou elle est trop petite |
| `DESCRIPTIF_SANS_PROMOTION` | PF et coûts décrits sur la cohorte entière, avec un constat ; jamais une promotion |

Le verdict existant écarte en silence les trades dont les coûts sont inconnus. La carte, elle, ne retire et ne déduplique
jamais une ligne douteuse de la cohorte : elle s'abstient.

## 1. Hypothèse déclarée

| champ | rôle | contrainte |
|---|---|---|
| `id`, `statement` | identifiant et énoncé falsifiable | chaînes non vides |
| `filter` | objet, ou `null` (normalisé en « aucun filtre ») | toute autre valeur est refusée |
| `filter.symbols`, `filter.side` | actifs et sens (optionnels) | liste non vide de chaînes ; `long` ou `short` |
| `filter.from`, `filter.to` | fenêtre sur la **clôture normalisée**, `[from ; to[` | mêmes formats qu'une clôture (§ 2), `from < to` |
| `minNetPF` | seuil descriptif de PF net (défaut 1) | nombre fini > 0 |
| `minTrades` | taille minimale de cohorte (défaut 30) | entier ≥ 1 |
| `capital` | capital du livre, pour le diagnostic en points de base (défaut 10 000 $) | nombre fini > 0 |

Les types sont vérifiés strictement : `"30"`, `true`, `NaN`, `Infinity`, `0` et les valeurs négatives sont refusés.

## 2. Cohorte

**Clôture normalisée.** `tClose` et `closedAt` sont convertis en millisecondes UTC. Formats acceptés : un nombre fini (ms),
une date civile `AAAA-MM-JJ` (minuit UTC), ou une date-heure ISO avec fuseau explicite (`Z` ou `±hh:mm`). Une date-heure sans
fuseau est refusée (fuseau implicite), tout comme les autres formats. Si les deux champs sont présents, ils doivent désigner
le même instant. Sinon, la ligne est contradictoire. La même valeur numérique sert au filtre de fenêtre, au tri et au
diagnostic éventuel.

Chaque ligne du journal est classée dans cet ordre :

1. **ouverte** (ni `tClose`, ni `closedAt`, ni PnL) : exclue (`non clos`) ;
2. autre actif, puis autre sens : exclue ;
3. clôture absente, illisible, à fuseau implicite ou contradictoire : *malformée* ;
4. hors fenêtre : exclue ;
5. PnL qui n'est pas un nombre fini : *malformée* ;
6. sinon : dans la cohorte.

La présence des coûts ne joue aucun rôle à cette étape. L'empreinte de cohorte est formée des 16 premiers caractères
hexadécimaux du SHA-256 des identifiants triés.

La carte s'abstient (`NON_CONCLUANT`, aucune métrique) dans chacun de ces cas :

- **ligne malformée** dans la cohorte ;
- **identifiant manquant** (aucun identifiant de substitution n'est fabriqué) ou **en double** ;
- **signature économique dupliquée** : deux lignes ou plus partagent l'actif, le sens, la clôture normalisée, l'entrée, la
  sortie, la quantité et le PnL. Elles décrivent vraisemblablement le même trade, sous des identifiants différents. La carte
  ne déduplique pas en silence : elle s'abstient. Quand le journal ne donne ni prix ni quantité, la signature se réduit à
  actif, sens, clôture et PnL. Le contrôle est alors plus strict, et c'est voulu.

Plusieurs trades économiquement distincts à la **même clôture** ne sont pas des doublons, mais ce ne sont pas non plus des
observations indépendantes. La carte les décrit, affiche le nombre de clôtures distinctes, liste les clôtures partagées et
refuse le diagnostic séquentiel.

## 3. Coûts

| provenance | règle |
|---|---|
| `journal` | `fees` et `exec` tous deux présents, nombres finis ≥ 0 |
| `estimé (simulateur hl)` | aucun coût journalisé, ligne déclarée perp Hyperliquid (`venue: "hl"`) avec prix et quantité exploitables : `tradeCost` (`SIM.fee`, `SIM.slippage`) |
| **invalide** | coût négatif, non fini ou non numérique → abstention |
| **manquant** | coût partiel, ou provenance inconnue → abstention |

Un actif qui n'est pas Polymarket n'est **pas** supposé être un perp : sans `venue: "hl"`, il faut des coûts journalisés.

Le PnL du journal est **net** (convention du simulateur), donc `brut = net + frais + exécution`. Invariants :

- **PF brut et PF net sont calculés sur la même liste de lignes, la cohorte entière, ou pas du tout.**
- `PF = Σ gains / Σ |pertes|`. Sans perte, il est **non estimable** (pas ∞). Sans gain ni perte, il l'est aussi.
- Le tableau rapporte aussi le PnL brut et net, les frais, l'exécution et la part du brut absorbée par les coûts.

## 4. Décision

Abstention, dans cet ordre : ligne malformée, cohorte vide, identifiant manquant, identifiant en double, signature
dupliquée, coût invalide, coût manquant, moins de `minTrades` trades.

Sinon `DESCRIPTIF_SANS_PROMOTION`, avec le premier constat qui s'applique :

| condition | constat |
|---|---|
| PnL brut cumulé nul | « flat, sans évidence » (jamais « perd avant coûts ») |
| PF brut ou net non estimable | « PF … non estimable » |
| PF brut < 1 | « perd avant coûts sur la cohorte » |
| PF net < 1 | « gagne avant coûts, perd après » |
| PF net < `minNetPF` | « sous le seuil déclaré » |
| sinon | « PF net ≥ seuil sur cette cohorte (description, pas une preuve) » |

**Diagnostic séquentiel (facultatif).** L'option `--diagnostic-sequence` (ou `diagnosticSequence: true`) appelle la
porte existante (`pocketVerdict`, séquence de confiance de `lib/sequential_gate.mjs`) sur la cohorte, avec les clôtures
normalisées. Elle affiche seulement le net moyen et l'intervalle, étiquetés « exploratoire, sans garantie nominative sur un
historique non contrôlé ». Il n'y a ni statut « certifié », ni e-valeur, ni projection de trades restants, et la décision
reste inchangée. Le diagnostic n'est pas calculé si la carte est non concluante ou si des clôtures sont partagées.

Exemple de la démo : 70 trades, PF net 2,03. La carte est `DESCRIPTIF_SANS_PROMOTION`, et l'intervalle exploratoire du net
moyen contient encore 0.

## Avertissements (imprimés sur chaque carte)

- **Pas de performance live.** La carte décrit les données fournies. Ce n'est ni un signal d'exécution, ni une preuve hors
  échantillon, et elle ne promeut jamais rien.
- **Historique non contrôlé.** Aucun intervalle ni seuil calculé sur cette cohorte ne vaut certification.
- **Cohorte répétée.** Rejouer la carte sur une cohorte déjà regardée, ou essayer plusieurs filtres et garder le meilleur,
  fabrique des résultats flatteurs.
- **Dépendance.** Plusieurs trades à la même clôture, ou sur une exposition commune, ne sont pas autant d'observations
  indépendantes. Seules les clôtures identiques sont détectées ; les expositions communes ne le sont pas.
- **Faux positifs.** Un PF net au-dessus du seuil peut apparaître par chance, d'autant plus que les hypothèses essayées sont
  nombreuses.

## Défauts couverts par les fixtures `qa/`

| fichier | défaut | attendu |
|---|---|---|
| `dup_signature.json` | 100 copies d'un même trade (identifiants distincts) + une petite perte, que la version précédente classait `FILTRE_PAPIER_INDICATIF` | `NON_CONCLUANT` (signatures dupliquées) |
| `shared_close.json` | 3 trades distincts à la même clôture | descriptif, clôtures partagées listées, diagnostic refusé |
| `close_conflict.json` | `tClose` ISO ≠ `closedAt` | `NON_CONCLUANT` (contradiction) |
| `implicit_zone.json` | `tClose` sans fuseau | `NON_CONCLUANT` (fuseau implicite) |
| `iso_close.json` | clôtures ISO à fuseau explicite, `closedAt` cohérent | même carte et même diagnostic qu'en millisecondes |
| `hypothesis_null_filter.json` | `filter: null` (TypeError auparavant) | normalisé en « aucun filtre » |

## Autres limites

- Les coûts reconstitués d'un perp `hl` reposent sur un glissement moyen fixe (`SIM.slippage`). La carte indique leur part
  (`estimé` ou `journal`), sans corriger un éventuel biais.
- La carte ne lit que les fichiers passés en argument et n'écrit que `--out` et `--json`.
