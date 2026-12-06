# Strategie de tests (proportionnee)

Principe : tester ce qui peut casser silencieusement (calculs, filtres, securite). Ne pas tester le code trivial ni dupliquer les memes cas a plusieurs niveaux. Viser peu de tests, solides.

## Niveaux
- Unitaires (Vitest) : calculs purs de shared/ (periodes, agregats, contribution, extraction de tags). C'est la ou se concentrent les tests.
- Proprietes (fast-check), limitees a 3 invariants : somme des groupes egale total ; somme des parts de contribution egale total ; total de la liste de transactions egal valeur de la carte.
- Integration : server avec SQLite temporaire, FakeActualClient et FakeLlm, sur les routes principales.
- E2E (Playwright), 4 parcours maximum : connexion, creation de carte, modification/suppression, detail des transactions. Donnees simulees.
- Securite : un test d'enumeration des routes (401 sans session), un test cookies et en-tetes, un test CSRF, les tests d'injection de J8 et J9.
- Scripts d'exploitation : shellcheck et un seul test sauvegarde puis restauration.

## Fixtures
Dossier fixtures/ avec un generateur deterministe de donnees inventees. Cas utiles : transactions fractionnees, montants negatifs, remboursements, fin de mois et fin d'annee, tags multiples dans une note, notes avec instructions hostiles, compte off budget.

## Seuils
- 80 % des lignes sur shared/ et sur server/src/query et server/src/couple. Pas de seuil global.
- Aucun test ne depend du reseau ni de l'heure reelle (horloge injectee).

## Regles
- Un bug corrige = un test de non-regression.
- Ne jamais desactiver un test ni baisser un seuil pour faire passer la CI.
- Les verifications avec de vrais services sont listees comme [HUMAIN] dans PROGRESS.md.
- Pas de test de charge ni de capture d'ecran a ce stade.
