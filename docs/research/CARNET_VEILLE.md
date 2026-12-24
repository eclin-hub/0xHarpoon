# Carnet de veille

Un état des informations publiques, scellé toutes les 15 min par le collecteur Windows existant. Aucun modèle, aucun ordre, aucun frais.
Il ne sert à aucune décision en cours : H2 et H3 ne le lisent pas. Il est réservé à H4, encore à l'état de brouillon (`agentic_h4.json`).

## Ajouter un lien (Lin)

1. Ouvrir `C:\Users\PC\.harpoon-lab\veille\a-ajouter.txt` avec le Bloc-notes.
2. Écrire une ligne, puis enregistrer :

```
lien | actif | fait ou opinion | langue | résumé dans tes mots
https://x.com/compte/status/1234567890123456789 | BTC | opinion | en | pense que le bitcoin va monter avant la fin de semaine
```

3. La ligne est prise au passage suivant, 15 min au plus. Une ligne refusée est expliquée dans `a-corriger.txt`, à côté.

Facultatif, à la suite : l'heure de publication en UTC (`2026-12-24 13:05`), puis la durée de validité en heures (24 par défaut, 336 au plus).
Pour un lien X, l'heure est lue dans le numéro du post. Tu peux aussi envoyer la même ligne dans le fil : elle sera ajoutée par
`node scripts/agentic_lab.mjs noter "<ligne>"`.

Seulement des pages publiques, avec un résumé personnel. Refusés : messages privés, espaces sur invitation, adresse e-mail, téléphone,
adresse de portefeuille. Le programme n'ouvre pas le lien : c'est toi qui confirmes que la page est publique.

## Sources

| Source | Voie | État |
|---|---|---|
| X | lignes de Lin seulement | « manquant » tant qu'aucune ligne valide n'est en cours de validité |
| Fed, BCE, BoJ, BoK, BEA | flux publiés par ces institutions | lus toutes les 15 min |
| Reuters, Bloomberg, NYT, WSJ | interface publique de Bluesky, comptes vérifiés, titres liés à un actif | lus toutes les 15 min |
| TikTok, YouTube, autres sites | lignes de Lin seulement | aucune lecture automatique |
| Telegram, Truth Social, Google Actualités, SEC | non repris ici | accès automatisé autorisé non établi, ou contact exigé |

Aucune automatisation du site X : ses [règles](https://help.x.com/en/rules-and-policies/x-automation) l'interdisent hors API. Budget X : zéro, ni compte
développeur, ni crédits, ni cookies.

## Deux registres

Dans `~/.harpoon-lab/veille`, hors de Git, en ajout seul, chaque ligne portant l'empreinte de la précédente.

- `observations.jsonl` : lien, provenance, éditeur, heure de publication, heure d'observation, actifs, fait ou opinion et sur quelle base,
  langue, résumé, expiration ; aussi l'état de chaque lecture et les lignes refusées, sans leur texte.
- `carnets.jsonl` : la synthèse. Numéros des observations valables à cette heure, comptes par actif et par provenance. Aucun texte.

Le site public ne reçoit que des comptes : ni lien, ni résumé, ni auteur.

## Règles

- Une observation compte à partir de l'heure où le système l'a reçue, jamais avant, même si le post est plus ancien.
- Un même post compte une fois, quel que soit le nombre de lignes. Expiration : 3 jours pour une institution, 12 h pour un titre d'agence.
- « Rapproché » : un autre éditeur emploie des mots proches sur le même actif, à 12 h près. C'est un indice, pas une vérification.
- « Fait » veut dire « présenté comme un fait par sa source ». Un titre d'agence reste noté « non vérifié ».
- Les actifs sont trouvés par mots-clés : des erreurs restent possibles.

## Avant chaque décision

Le carnet est scellé dans les 20 premières secondes du créneau, la relève passe vers la seconde 51. `creneau` affiche l'heure et l'empreinte du carnet, pas son
contenu. `node scripts/agentic_lab.mjs carnet` l'affiche, mais refuse tant que la décision de H2 est attendue, pour ne pas la contaminer.
