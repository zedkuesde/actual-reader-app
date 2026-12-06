# Suivi d'avancement

Statuts : A faire / En cours / PR ouverte / Fusionne dans dev / Bloque.

<!-- prettier-ignore -->
| Jalon | Titre | Statut | PR | Date | Notes |
|---|---|---|---|---|---|
| J0 | Acces et test de l'API (humain) | A faire | - | - | docs/API_TEST.md |
| J1 | Squelette, CI, Docker | Fusionne dans dev | #4 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J2 | Couche Actual (lecture) | En cours | - | 2026-12-06 | Contrôles locaux réussis, CI GitHub à exécuter. |
| J3 | Moteur de requetes | A faire | - | - | |
| J4 | Cartes et dashboard | A faire | - | - | |
| J5 | Securite applicative | A faire | - | - | |
| J6 | Exploitation et deploiement | A faire | - | - | |
| J7 | Editeur de prompt guide | A faire | - | - | |
| J8 | Prompt vers carte (LLM) | A faire | - | - | |
| J9 | Questions libres | A faire | - | - | |
| J10 | Cartes interactives | A faire | - | - | |
| J11 | Fonctions couple | A faire | - | - | |
| J12 | Synchro bancaire auto | A faire | - | - | |
| J13 | Ecriture controlee (optionnel) | A faire | - | - | Sur demande |

## J1 - Squelette, CI et Docker

- [x] [AUTO] Workspaces `shared`, `server` et `web`, version Node de J0.
- [x] [AUTO] `npm run lint`, `npm run typecheck`, `npm test` et `npm run build`.
- [x] [AUTO] `GET /healthz` renvoie 200 et le corps contractuel (test).
- [x] [AUTO] Construction Docker en plusieurs étapes, utilisateur non root.
- [x] [AUTO] Workflow GitHub Actions : lint, types, test, build, gitleaks, Docker, audit non bloquant.
- [x] [AUTO] CI GitHub verte sur la PR.

## J2 - Couche Actual en lecture seule

- [x] [AUTO] Contrat `ActualClient` et adaptateur SDK limités à la lecture.
- [x] [AUTO] Client simulé sur données inventées en mode DEMO.
- [x] [AUTO] File unique, synchronisation avant lecture et cache (test de concurrence).
- [x] [AUTO] Routes `/api/meta/*` conformes aux contrats.
- [x] [AUTO] Test statique bloquant les imports d'écriture du SDK Actual.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [ ] [AUTO] CI GitHub verte sur la PR.

## Validations humaines

| Jalon | Verification                                                          | Fait |
| ----- | --------------------------------------------------------------------- | ---- |
| J1    | Aucune                                                                | -    |
| J2    | Sur le vrai budget, comparer les nombres de comptes et de catégories. | Non  |

## Decisions

- J1 : audit npm non bloquant selon le cahier des charges du jalon. Le niveau high devient bloquant au J5 selon SECURITY.md.
- J1 : la commande Playwright cible `web/e2e`, où les parcours seront ajoutés au J4.
- J2 : le rapport de capacités ne contient aucun fractionnement observé. L'adaptateur conserve les enfants renvoyés par le SDK 26.12.0.
- J2 : les catégories et groupes masqués sont inclus, comme lors du test J0.
- J2 : une entrée de cache par lecture, valable 60 secondes. Les tags sont comptés une fois par transaction, à partir de ses notes.

## Points ouverts

- J1 : `npm test` avant le jalon échouait faute de script initial ; la suite est créée et la CI est verte.
