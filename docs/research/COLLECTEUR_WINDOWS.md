# Collecteur Windows

Autorisé par Lin le 24/12/2026 à 10 h 32 (heure de Paris), installé à 9 h 36 UTC. Papier seulement : aucun modèle, aucun ordre, aucun frais.

## La tâche

| | |
|---|---|
| Nom | `0xHarpoon collecteur papier` (racine du Planificateur de tâches) |
| Commande | `C:\WINDOWS\System32\wscript.exe //B //E:JScript "%USERPROFILE%\.harpoon-lab\collecteur\scripts\collecteur_windows.js" "C:\Program Files\nodejs\node.exe"` |
| Effet | lance `node scripts/agentic_lab.mjs collect` sans fenêtre et rend son code de sortie au Planificateur |
| Code exécuté | `%USERPROFILE%\.harpoon-lab\collecteur`, copie du dépôt figée sur un commit, distincte des dossiers de travail |
| Fréquence | toutes les 15 min, à la minute 0, 15, 30 et 45, seconde 5 |
| Droits | compte de session de Lin, niveau normal (`Limited`), sans élévation, sans mot de passe enregistré |
| Conditions | PC allumé et session ouverte (verrouillée convient) ; fonctionne sur batterie ; ne réveille pas le PC |
| Limites | une seule instance à la fois, arrêt forcé après 5 min |

Session fermée, PC éteint ou en veille : pas de relevé. Au retour, un seul relevé est fait, à l'heure réelle. Aucun relevé n'est antidaté.
Sur batterie, le PC se met en veille après 3 min sans activité : la collecte s'arrête alors.

## Qui fait quoi

| | Collecteur Windows, `collect` | Relève T3, `creneau` puis `brief` et `decide` |
|---|---|---|
| Relevé, bougies, financement, macro, sources | oui | seulement si aucun relevé depuis 20 min, ou depuis l'ouverture du créneau |
| H1, règle fixe calculée sur les relevés | oui | non |
| H2 et les quatre bras de H3 | jamais | oui, dans les 30 min du créneau |
| Carnet de veille (CARNET_VEILLE.md) | oui, registre et verrou à part | non |
| Résumé public | après chaque relevé | après une décision |

Sans la relève T3, H2 et H3 passent en maintien. Le collecteur ne décide jamais à leur place.

## Pas de doublon

- Un verrou exclusif protège le journal. Un second passage attend son tour, au plus 150 s.
- Une fois son tour venu, il trouve un relevé de moins de 4 min et n'écrit rien (`skipped`).
- Chaque relevé porte son auteur (`by`), scellé dans la chaîne ; le résumé public le donne dans `collector.by`.
- L'envoi public a son propre verrou et ne force jamais.
- Le moteur de rejeu est inchangé (empreinte `3746b7574b725355`, notée dans chaque relevé).

## Contrôler

- Exécutions : `%USERPROFILE%\.harpoon-lab\collecteur.log`, une ligne JSON par passage, heures UTC. Code 0 : fait ou déjà fait ; 1 : relevé
  impossible, rien n'est réparé ; 2 : relevé fait, envoi public refusé, repris au passage suivant.
- Signe de vie public : `collector.lastTick` et `collector.by` dans
  https://raw.githubusercontent.com/eclin-hub/0xHarpoon/agentic-public/agentic-status.json

## Arrêter ou reprendre (PowerShell, sans élévation)

```powershell
Disable-ScheduledTask    -TaskName '0xHarpoon collecteur papier'   # pause réversible
Enable-ScheduledTask     -TaskName '0xHarpoon collecteur papier'   # reprise
Unregister-ScheduledTask -TaskName '0xHarpoon collecteur papier'   # suppression ; le journal est conservé
```

## Mettre à jour le code

La copie ne suit aucune branche. Entre deux passages : `git fetch`, puis `git checkout --detach <commit testé>` dans le dossier du collecteur.
Ne jamais mettre à jour dans les 30 min qui suivent l'ouverture d'un créneau.

## Vérifications du 24/12/2026

| Heure UTC | Passage | Résultat |
|---|---|---|
| 9 h 35 | deux `collect` et un `creneau` simultanés, sur une copie du journal | un seul relevé ajouté (80 → 81 lignes), chaîne intacte |
| 9 h 36 min 17 s | tâche, lancée à la main | code 0, relevé scellé, résumé public `e49245e6` |
| 9 h 36 min 39 s | tâche, relancée aussitôt | code 0, `skipped`, journal identique à l'octet |
| 9 h 37 min 01 s | tâche avec le lanceur définitif | code 0, `skipped` ; un code 1 provoqué à part est bien rendu |
| 9 h 45 min 05 s | tâche, déclenchée seule | code 0, relevé scellé, résumé public `499974d3`, signe de vie public à 9 h 45 min 07 s |
| 10 h 00 min 06 s | tâche, déclenchée seule, 15 min plus tard | code 0, relevé scellé, résumé public `52d85105` |

Le premier lanceur (`conhost --headless`) rendait toujours 0, même en échec. Il a été remplacé avant le premier déclenchement automatique.
