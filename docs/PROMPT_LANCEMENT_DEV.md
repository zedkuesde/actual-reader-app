# Prompt de lancement du developpement (Codex)

Prerequis : J0 termine et docs/api-capabilities.md avec STATUS: VALIDATED, fusionne dans main.

```text
Tu travailles sur le depot zedkuesde/actual-reader-app (depot public).

Lis integralement, dans cet ordre : AGENTS.md, docs/CAHIER_DES_CHARGES.md, docs/CONTRATS.md, docs/UI.md, docs/SECURITY.md, docs/TESTING.md, docs/OPERATIONS.md, docs/PROGRESS.md, docs/api-capabilities.md.

Verifie la porte d'entree : si docs/api-capabilities.md n'a pas la ligne STATUS: VALIDATED, ecris-le dans docs/PROGRESS.md et arrete-toi.

Mission : realiser les jalons J1 a J12 dans l'ordre, sans intervention humaine. Ne fais pas J13. Ne touche pas a J0.

Applique strictement AGENTS.md : branche dev, une branche et une PR par jalon vers dev, tests selon docs/TESTING.md, criteres [AUTO] coches un par un, [HUMAIN] listes dans PROGRESS.md, fusion de ta PR dans dev seulement si la CI est verte. Les formats et signatures de docs/CONTRATS.md font foi. Aucun service reel n'est accessible : utilise fakes et fixtures. Apres 3 tentatives echouees sur un meme probleme, arrete-toi et documente le blocage.

Si docs/api-capabilities.md contredit une hypothese du cahier des charges, suis api-capabilities.md, documente la decision dans PROGRESS.md et dans la PR.

A la fin : resume des jalons termines, decisions, blocages, liste des verifications [HUMAIN] restantes, et commandes pour deployer sur le VPS (docs/OPERATIONS.md).
```
