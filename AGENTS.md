# AGENTS.md - regles pour les agents de developpement

Lis d'abord : docs/CAHIER_DES_CHARGES.md, docs/PROGRESS.md et ce fichier. Ne sors pas du perimetre du jalon en cours.

## Regles absolues
1. Depot public : ne jamais committer de secret, de .env, de donnees bancaires, de noms de beneficiaires reels ni de fichiers de budget. Les fixtures sont inventees.
2. Actual est en lecture seule. Aucune ecriture dans Actual avant le jalon J12 et seulement avec ENABLE_WRITE=true.
3. Jamais de commit direct sur main. Tu ne fusionnes pas les PR toi-meme.
4. Montants en entiers (centimes). Aucun calcul d'argent dans le LLM.
5. Si une decision n'est pas dans le cahier des charges, choisis l'option la plus simple et la plus sure, puis note-la dans docs/PROGRESS.md (section Decisions). N'invente pas de fonctionnalite.

## Workflow par jalon (a repeter pour J1, J2, ...)
1. Branche : feat/jN-slug-court. Pars de main si la PR precedente est fusionnee, sinon de la branche du jalon precedent (PR empilees) et indique-le dans la PR.
2. Plan : ecris dans docs/PROGRESS.md les taches du jalon (cases a cocher) avant de coder.
3. Developpement : petits commits au format conventionnel (feat:, fix:, test:, docs:, chore:).
4. Tests : ajoute des tests pour chaque comportement nouveau. Execute npm run lint, npm run typecheck, npm test, et docker build. Tout doit passer. Ne desactive jamais un test pour le faire passer.
5. Verification : confirme chaque critere d'acceptation du jalon, un par un.
6. Suivi : mets a jour docs/PROGRESS.md (statut, date, resume, decisions, points ouverts, commandes de verification).
7. PR : titre 'Jn - titre du jalon'. Description : resume, captures ou sorties de test, criteres d'acceptation coches, risques, comment tester. Etiquette le jalon.
8. Passe au jalon suivant seulement si les tests passent et que la PR est ouverte. Si tu es bloque, note le blocage dans PROGRESS.md et arrete-toi.

## Qualite
- TypeScript strict, pas de any non justifie.
- Valide toutes les entrees et sorties externes avec Zod (requetes HTTP, sorties LLM).
- Le LLM produit uniquement du JSON conforme a un schema. Le code execute et calcule.
- Pas de dependance lourde sans raison. Justifie chaque ajout dans la PR.
- Erreurs explicites cote utilisateur, sans fuite de details internes.

## Commandes attendues (a creer en J1)
npm run dev | npm run lint | npm run typecheck | npm test | npm run build | docker compose up --build

## Definition of done d'un jalon
Criteres d'acceptation valides, CI verte, PROGRESS.md a jour, PR ouverte, aucun secret dans le diff.
