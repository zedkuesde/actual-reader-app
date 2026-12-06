# AGENTS.md

Lis d'abord : docs/CAHIER_DES_CHARGES.md (section 0), docs/SECURITY.md, docs/TESTING.md, docs/OPERATIONS.md, docs/PROGRESS.md, docs/api-capabilities.md.

## Porte d'entree
Si docs/api-capabilities.md est absent ou n'a pas la ligne STATUS: VALIDATED : ecris-le dans docs/PROGRESS.md et arrete-toi.

## Regles absolues
1. Depot public : jamais de secret, .env, donnee bancaire, nom de beneficiaire reel, fichier de budget. Fixtures synthetiques uniquement.
2. Actual en lecture seule jusqu'a J13.
3. Jamais de push sur main. Integration par la branche dev (voir ci-dessous).
4. Montants en centimes entiers. Aucun calcul d'argent par le LLM.
5. Decision absente du cahier des charges : choisis l'option la plus simple et la plus sure, note-la dans PROGRESS.md (Decisions). N'ajoute pas de fonctionnalite.

## Branches et PR
- Cree la branche dev depuis main si elle n'existe pas.
- Chaque jalon : branche feat/jN-slug depuis dev, une PR vers dev.
- Tu peux fusionner (squash) ta PR dans dev quand la CI est verte et que tous les criteres [AUTO] sont coches. Passe ensuite au jalon suivant depuis dev a jour.
- Seul l'humain fusionne dev dans main.

## Workflow d'un jalon
1. Ecris le plan (cases a cocher) dans docs/PROGRESS.md.
2. Code par petits commits conventionnels (feat:, fix:, test:, docs:, chore:).
3. Ecris les tests en meme temps que le code (voir docs/TESTING.md). Lance : npm run lint, typecheck, test, build, et docker build.
4. Verifie chaque critere [AUTO], un par un. Liste les criteres [HUMAIN] dans PROGRESS.md (tableau Validations humaines).
5. Mets a jour PROGRESS.md (statut, date, resume, decisions, points ouverts, commandes de verification).
6. PR : titre 'Jn - titre', description avec resume, criteres coches, risques, comment tester. Verifie qu'aucun secret n'est dans le diff.

## Limites de l'environnement
Tu n'as pas acces a Actual, au LLM ni au VPS. Utilise FakeActualClient, FakeLlm, fixtures et conteneurs jetables. Ne tente jamais d'appeler un service reel. Tout ce qui demande un vrai service est un critere [HUMAIN].

## Echecs
Un test qui echoue apres 3 tentatives de correction : arrete-toi, note le blocage et ce que tu as essaye dans PROGRESS.md, ne passe pas au jalon suivant. Ne desactive jamais un test, ne baisse jamais un seuil de couverture pour passer.

## Qualite
- TypeScript strict, pas de any non justifie. Zod pour toute entree ou sortie externe (HTTP, LLM, Actual).
- Le LLM produit du JSON valide par schema ; le code execute et calcule.
- Dependance nouvelle : justifie-la dans la PR.
- Erreurs claires pour l'utilisateur, sans details internes. Journaux sans libelles ni montants.

## Commandes (creees en J1)
npm run dev | lint | typecheck | test | test:e2e | build | docker compose -f deploy/docker-compose.yml up --build

## Definition of done
Criteres [AUTO] coches, CI verte, PROGRESS.md a jour, PR ouverte ou fusionnee dans dev, aucun secret dans le diff.
