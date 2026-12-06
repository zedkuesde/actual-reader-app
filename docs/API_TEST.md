# Jalon J0 - Test de l'API Actual

Objectif : verifier, sur ton vrai budget et en lecture seule, ce que l'API expose avant de coder l'application.

## 1. Preparation
1. Mets Actual a jour (serveur et client) et exporte une sauvegarde du budget (Parametres, Exporter les donnees).
2. Verifie la version de Node demandee par le paquet @actual-app/api (champ engines de son package.json, ou la page https://actualbudget.org/docs/api/). Utilise une version compatible, Node 22 LTS en general.
3. Recupere l'URL du serveur (celle servie par Caddy en HTTPS) et le mot de passe du serveur.
4. Recupere l'identifiant de synchronisation : Parametres, Afficher les parametres avances, ID de synchronisation. Si le budget a un chiffrement de bout en bout, note aussi son mot de passe.
5. Cree un fichier .env a la racine du dossier de test (jamais committe) :
```text
ACTUAL_SERVER_URL=https://actual.example.com
ACTUAL_PASSWORD=...
ACTUAL_SYNC_ID=...
ACTUAL_E2E_PASSWORD=
ACTUAL_DATA_DIR=./.actual-cache
```
6. Verifie que .env et .actual-cache sont dans .gitignore. Le depot est public.

## 2. Lancement
```text
cd scripts/api-test
npm install
npm run api-test
```
Options : --bank-sync (lance runBankSync), --write (test d'ecriture reversible sur une transaction : renseigne TEST_TRANSACTION_ID dans .env). Ne lance --write qu'apres la sauvegarde.

## 3. Lecture du rapport
Le script genere docs/api-test-report.md (valeurs sensibles masquees). Questions a trancher :
- getTags existe-t-il et renvoie-t-il tes tags ?
- Les #tags des notes sont-ils retrouves ?
- runQuery permet-il de sommer par mois et par tag ?
- runBankSync fonctionne-t-il avec Enable Banking ?
- Temps de telechargement du budget ? L'ecriture de test est-elle reversible ?
Reporte les reponses dans docs/PROGRESS.md (Points ouverts).

## 4. Prompt Codex pour creer le script de test
```text
Dans le depot zedkuesde/actual-reader-app, cree un script de test de l'API Actual dans scripts/api-test/ sur une branche chore/j0-api-test, puis ouvre une PR. Lis AGENTS.md avant de commencer.

Contraintes : Node + TypeScript (ESM), paquet @actual-app/api, dotenv. Lecture seule par defaut. Variables : ACTUAL_SERVER_URL, ACTUAL_PASSWORD, ACTUAL_SYNC_ID, ACTUAL_E2E_PASSWORD (optionnel), ACTUAL_DATA_DIR. Fournis .env.example et ajoute .env et .actual-cache au .gitignore. Aucune donnee reelle dans le depot.

Le script execute ces verifications, chacune isolee dans un try/catch, avec statut PASS / FAIL / SKIP et duree :
1. Connexion (init) et telechargement du budget (downloadBudget), avec mesure du temps.
2. Liste des comptes (nombre, on budget / off budget, fermes).
3. Categories et groupes.
4. Beneficiaires (nombre uniquement).
5. Tags : appelle getTags s'il existe ; sinon SKIP avec explication.
6. Transactions des 90 derniers jours par compte (nombre) et exemple de champs disponibles (liste des cles, sans valeurs).
7. Extraction des #tags dans les notes (liste des tags distincts avec leur nombre d'occurrences).
8. runQuery avec le builder q : somme des montants par mois pour un tag donne (TEST_TAG, optionnel) et pour une categorie donnee.
9. Transactions fractionnees (split) : comment elles apparaissent dans getTransactions et runQuery.
10. Appel sync apres lecture.
11. Avec --bank-sync uniquement : runBankSync, resultat resume (comptes traites, transactions ajoutees) ; note le fournisseur utilise.
12. Avec --write uniquement : sur TEST_TRANSACTION_ID, ajoute ' #apitest' aux notes via updateTransaction, relit, puis restaure les notes d'origine et verifie la restauration. Refuse de s'executer sans TEST_TRANSACTION_ID.
13. Toujours terminer par shutdown.

Sortie : un rapport Markdown docs/api-test-report.md. Masque les montants individuels, les noms de beneficiaires et les notes : n'affiche que des comptages, des cles et des durees. Ajoute en fin de rapport une section 'Conclusions pour l'app' repondant a : tags lisibles via l'API ? runQuery suffisant ? runBankSync compatible Enable Banking ? Ajoute docs/API_TEST.md dans le README du script. Pas de commit du rapport genere (ajoute-le au .gitignore) : je le relirai en local.
```
