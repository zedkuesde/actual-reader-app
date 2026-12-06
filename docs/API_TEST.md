# Jalon J0 - Acces et test de l'API (humain)

Objectif : valider les acces et ce que l'API expose avant de lancer les jalons de dev. Ce jalon s'execute sur ta machine, pas dans l'environnement de l'agent : il doit atteindre ton VPS et ton endpoint LLM.

## 1. Preparation
1. Verifie la version de Node demandee par @actual-app/api (champ engines ou https://actualbudget.org/docs/api/). Note-la.
2. Recupere : URL du serveur (HTTPS), mot de passe du serveur, ID de synchronisation (Parametres, parametres avances), mot de passe de chiffrement de bout en bout s'il existe.
3. Pour le LLM : LLM_BASE_URL, LLM_API_KEY, LLM_MODEL.
4. Cree tools/api-test/.env (jamais committe) :
```text
ACTUAL_SERVER_URL=https://actual.example.com
ACTUAL_PASSWORD=...
ACTUAL_SYNC_ID=...
ACTUAL_E2E_PASSWORD=
ACTUAL_DATA_DIR=./.actual-cache
LLM_BASE_URL=
LLM_API_KEY=
LLM_MODEL=
TEST_TAG=
TEST_TRANSACTION_ID=
```
Environnement de test : pas de sauvegarde ni de copie prealable necessaire.

## 2. Prompt Codex pour creer le script (branche chore/j0-api-test, PR vers main)
```text
Dans zedkuesde/actual-reader-app, lis AGENTS.md (exception J0) puis cree tools/api-test/ (package Node + TypeScript ESM independant, hors workspaces) avec @actual-app/api et dotenv. Lecture seule par defaut. Fournis .env.example et ajoute .env, .actual-cache et api-test-raw/ au .gitignore. Aucune donnee reelle dans le depot.

Verifications (chacune isolee en try/catch, statut PASS / FAIL / SKIP, duree) :
0. Acces : serveur joignable en HTTPS, authentification acceptee.
1. init et downloadBudget (temps mesure).
2. Comptes (nombre, on/off budget, fermes).
3. Categories et groupes (nombres).
4. Beneficiaires (nombre).
5. Tags : getTags s'il existe, sinon SKIP avec explication.
6. Transactions des 90 derniers jours : nombre par compte, liste des cles disponibles (sans valeurs).
7. #tags dans les notes : tags distincts et occurrences.
8. runQuery avec le builder q : somme par mois pour TEST_TAG et pour une categorie ; verifie si groupBy mois est possible.
9. Transactions fractionnees : representation dans getTransactions et runQuery.
10. sync apres lecture.
11. Option --bank-sync : runBankSync, resume (comptes traites, transactions ajoutees), fournisseur utilise.
12. Option --write (exige TEST_TRANSACTION_ID) : ajoute ' #apitest' aux notes, relit, retire le tag, verifie le retour a l'etat initial.
13. LLM : un appel de test avec un texte fixe sans donnee personnelle ; verifie qu'une reponse JSON structuree est possible.
14. shutdown dans tous les cas.

Sortie : ../../docs/api-capabilities.md (depuis tools/api-test), sans aucun montant, beneficiaire ni note, avec ce format :
STATUS: NOT_VALIDATED
NODE_VERSION, ACTUAL_API_VERSION, DOWNLOAD_SECONDS, GETTAGS, TAGS_IN_NOTES, RUNQUERY_GROUP_BY_MONTH, SPLITS_BEHAVIOR (texte court), RUNBANKSYNC_ENABLE_BANKING (yes/no/untested), WRITE_REVERSIBLE (yes/no/untested), LLM_STRUCTURED_OUTPUT (yes/no), ACCESS_ACTUAL (ok/ko), ACCESS_LLM (ok/ko), puis une section Conclusions pour l'app.
Le rapport detaille brut va dans api-test-raw/ (ignore par git).
```

## 3. Execution et validation
```text
cd tools/api-test
npm install
npm run api-test
npm run api-test -- --bank-sync
npm run api-test -- --write
```
1. Relis docs/api-capabilities.md. Verifie qu'il ne contient aucune donnee personnelle.
2. Si ACCESS_ACTUAL et ACCESS_LLM sont ok, remplace la premiere ligne par STATUS: VALIDATED.
3. Commit et fusionne dans main (PR). Mets a jour docs/PROGRESS.md (J0).
4. Lance ensuite docs/PROMPT_LANCEMENT_DEV.md.

Si un point est ko : corrige l'acces (URL, mot de passe, reseau, cle) et relance. Ne lance pas le dev tant que STATUS n'est pas VALIDATED.
