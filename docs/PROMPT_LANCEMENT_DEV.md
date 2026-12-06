# Prompt de lancement du developpement (a coller dans Codex)

```text
Tu travailles sur le depot zedkuesde/actual-reader-app (depot public).

Avant toute chose, lis integralement : AGENTS.md, docs/CAHIER_DES_CHARGES.md, docs/PROGRESS.md, docs/API_TEST.md et le rapport du test d'API s'il est present (docs/api-test-report.md).

Mission : realiser les jalons J1 a J11 du cahier des charges, dans l'ordre, un apres l'autre. Ne fais pas J12 sauf si je le demande. Ne modifie pas le jalon J0.

Pour chaque jalon, applique strictement le workflow de AGENTS.md : branche dediee, plan dans PROGRESS.md, developpement par petits commits, tests (lint, typecheck, tests, build Docker), verification des criteres d'acceptation, mise a jour de docs/PROGRESS.md, puis ouverture d'une PR. N'attends pas la fusion pour continuer : empile les branches comme indique dans AGENTS.md.

Regles importantes :
- Actual reste en lecture seule.
- Aucun secret ni donnee reelle dans le depot. Utilise des fixtures inventees et un mode demo.
- Si le rapport de test d'API contredit une hypothese du cahier des charges (tags, requetes, runBankSync), adapte l'implementation, documente la decision dans PROGRESS.md et signale-la dans la PR.
- Si tu es bloque ou si une decision structurante manque, note-la dans PROGRESS.md, choisis l'option la plus simple et la plus sure, et continue sauf impossibilite.

A la fin : donne un resume des PR ouvertes, des decisions prises, des points ouverts et des commandes pour deployer sur mon VPS avec Docker Compose.
```
