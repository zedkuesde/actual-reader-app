# Strategie de tests

## Niveaux
- Unitaires (Vitest) : calculs purs de shared/ (periodes, agregats, contribution, extraction de tags).
- Proprietes (fast-check) : somme des groupes egale total ; somme des parts egale total ; liste de transactions d'une carte egale sa valeur ; aller-retour de serialisation.
- Integration : server avec SQLite temporaire, FakeActualClient et FakeLlm.
- E2E (Playwright) : creer, modifier, supprimer une carte ; # affiche les tags ; clic sur carte ouvre le detail ; connexion et verrouillage.
- Securite : routes sans session (401), CSRF, cookies, en-tetes, injection de prompt, sorties LLM malformees.
- Scripts d'exploitation : shellcheck et tests de bout en bout dans des conteneurs jetables.

## Fixtures
Dossier fixtures/ avec un generateur deterministe de donnees inventees. Cas obligatoires : transactions fractionnees, montants negatifs, remboursements, fin de mois et fin d'annee, changement d'heure, tags multiples dans une note, bénéficiaires accentues, notes avec instructions hostiles, compte off budget, compte ferme.

## Seuils (la CI echoue en dessous)
- 90 % des lignes sur shared/ et server/src/query, server/src/couple.
- 70 % global.
- Aucun test ne depend du reseau ni de l'heure reelle (horloge injectee).

## Regles
- Un bug corrige = un test de non-regression.
- Ne jamais desactiver un test ni baisser un seuil pour faire passer la CI.
- Les verifications avec de vrais services sont listees comme [HUMAIN] dans PROGRESS.md.
