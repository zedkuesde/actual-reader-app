# AGENTS.md

Lis d'abord : docs/CAHIER_DES_CHARGES.md (section 0), docs/CONTRATS.md, docs/UI.md, docs/SECURITY.md, docs/TESTING.md, docs/OPERATIONS.md, docs/PROGRESS.md, docs/api-capabilities.md.
En cas de difference de format ou de nom entre documents, docs/CONTRATS.md fait foi.

## Porte d'entree
- Jalons J1 a J13 : si docs/api-capabilities.md est absent ou n'a pas la ligne STATUS: VALIDATED, ecris-le dans docs/PROGRESS.md et arrete-toi.
- Exception J0 : pour creer tools/api-test/, la porte ne s'applique pas. Le script ecrit le fichier docs/api-capabilities.md a la racine du depot (chemin relatif depuis tools/api-test : ../../docs/api-capabilities.md) avec STATUS: NOT_VALIDATED. Seul l'humain le passe a VALIDATED.

## Regles absolues
1. Depot public : jamais de secret, .env, donnee bancaire, nom de beneficiaire reel, fichier de budget. Fixtures synthetiques uniquement.
2. Actual en lecture seule jusqu'a J13, sauf `runBankSync` à J12 si `BANK_SYNC_ENABLED=true`; `getAccountBalance` est autorisée en lecture à J14.
3. Jamais de push sur main. Integration par la branche dev.
4. Montants en centimes entiers. Aucun calcul d'argent par le LLM.
5. Decision absente des documents : choisis l'option la plus simple et la plus sure, note-la en une ligne dans PROGRESS.md (Decisions). N'ajoute pas de fonctionnalite.
6. Contradiction entre documents : applique CONTRATS.md, puis le cahier des charges, note-la dans PROGRESS.md (Points ouverts). Ne t'arrete que si elle bloque le jalon.

## Sobriete
Environnement de test, sans donnees critiques. Pas de copies, sauvegardes ou branches de precaution. Pas de refactor hors du jalon. Ne relis pas des fichiers deja connus. Tests proportionnes (docs/TESTING.md). Documentation brave : une ligne par decision.

## Branches et PR
- Cree la branche dev depuis main si elle n'existe pas.
- Chaque jalon : branche feat/jN-slug depuis dev, une PR vers dev.
- Fusion (squash) de ta PR dans dev autorisee quand la CI est verte et que tous les criteres [AUTO] sont coches. Si la fusion est refusee (protection de branche, CI absente ou en echec), laisse la PR ouverte, note-le dans PROGRESS.md et enchaine sur le jalon suivant depuis la branche du jalon precedent, en l'indiquant dans la PR.
- Avant de commencer un jalon, lance la suite de tests complete : si elle echoue, corrige d'abord.
- Seul l'humain fusionne dev dans main.

## Workflow d'un jalon
1. Ecris le plan (cases a cocher) dans docs/PROGRESS.md.
2. Code par petits commits conventionnels (feat:, fix:, test:, docs:, chore:).
3. Ecris les tests en meme temps que le code. Lance : npm run lint, typecheck, test, build, et docker build.
4. Verifie chaque critere [AUTO]. Liste les criteres [HUMAIN] dans PROGRESS.md (tableau Validations humaines).
5. Mets a jour PROGRESS.md (statut, date, decisions, points ouverts).
6. PR : titre 'Jn - titre', description courte (resume, criteres coches, comment tester). Verifie qu'aucun secret n'est dans le diff.

## Conventions
- Arborescence : celle du cahier des charges (section 5). Pas de nouveau dossier racine sans decision notee.
- Fichiers en kebab-case, types et composants en PascalCase, variables en camelCase. Un fichier de test a cote du fichier teste (nom.test.ts).
- Messages d'interface en francais. Code, commentaires et noms en anglais.
- Prettier et ESLint font foi pour le style.
- Fichiers prets a l'emploi dans deploy/ : adapte-les, ne les reecris pas de zero.

## Limites de l'environnement
Tu n'as pas acces a Actual, au LLM ni au VPS. Utilise FakeActualClient, FakeLlm, fixtures et conteneurs jetables. Ne tente jamais d'appeler un service reel. Tout ce qui demande un vrai service est un critere [HUMAIN].

## Echecs
Un test qui echoue apres 3 tentatives de correction : arrete-toi, note le blocage et ce que tu as essaye dans PROGRESS.md, ne passe pas au jalon suivant. Ne desactive jamais un test, ne baisse jamais un seuil de couverture pour passer.

## Qualite
- TypeScript strict, pas de any non justifie. Zod pour toute entree ou sortie externe (HTTP, LLM, Actual).
- Le LLM produit du JSON valide par schema ; le code execute et calcule.
- Dependance nouvelle : justifie-la en une ligne dans la PR.
- J15 : conserver Actual strictement en lecture seule; valider les filtres de direction de façon identique pour agrégats et transactions, et ne jamais journaliser de données financières.
- Erreurs claires pour l'utilisateur, sans details internes. Journaux sans libelles ni montants.

## Commandes (creees en J1)
npm run dev | lint | typecheck | test | test:e2e | build | docker compose -f deploy/docker-compose.yml up --build

## Definition of done
Criteres [AUTO] coches, CI verte, PROGRESS.md a jour, PR ouverte ou fusionnee dans dev, aucun secret dans le diff.
