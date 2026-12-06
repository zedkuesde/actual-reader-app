# Suivi d'avancement

Statuts : A faire / En cours / PR ouverte / Fusionne dans dev / Bloque.

<!-- prettier-ignore -->
| Jalon | Titre | Statut | PR | Date | Notes |
|---|---|---|---|---|---|
| J0 | Acces et test de l'API (humain) | A faire | - | - | docs/API_TEST.md |
| J1 | Squelette, CI, Docker | Fusionne dans dev | #4 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J2 | Couche Actual (lecture) | Fusionne dans dev | #5 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J3 | Moteur de requetes | Fusionne dans dev | #6 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J4 | Cartes et dashboard | En cours | - | 2026-12-06 | Contrôles locaux réussis, CI GitHub à exécuter. |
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
- [x] [AUTO] CI GitHub verte sur la PR.

## J3 - Moteur de requêtes

- [x] [AUTO] Schémas Zod QuerySpec et QueryResult, route `POST /api/query`.
- [x] [AUTO] Périodes civiles en Europe/Paris et tests aux limites.
- [x] [AUTO] Filtres, agrégats sum/avg/count, cinq regroupements et extraction des tags.
- [x] [AUTO] Fixtures inventées avec fractionnement, montant négatif et remboursement.
- [x] [AUTO] Invariant : somme des groupes égale au total pour sum et count.
- [x] [AUTO] Couverture minimale de 80 % des lignes sur `shared/` et `server/src/query/`.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [x] [AUTO] CI GitHub verte sur la PR.

## J4 - Cartes et dashboard

- [x] [AUTO] Migrations SQLite versionnées, chacune appliquée en transaction.
- [x] [AUTO] Routes des cartes : création, lecture, modification, suppression et réorganisation.
- [x] [AUTO] Dashboard en français, responsive, avec cinq types de cartes et édition de la spec JSON.
- [x] [AUTO] Tests d'intégration sur SQLite temporaire et parcours Playwright création/modification/suppression.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [ ] [AUTO] CI GitHub verte sur la PR.

## Validations humaines

| Jalon | Verification                                                          | Fait |
| ----- | --------------------------------------------------------------------- | ---- |
| J1    | Aucune                                                                | -    |
| J2    | Sur le vrai budget, comparer les nombres de comptes et de catégories. | Non  |
| J3    | Comparer le total d'un tag avec la Summary card d'Actual.             | Non  |
| J4    | Donner un avis sur l'affichage du dashboard.                          | Non  |

## Decisions

- J1 : audit npm non bloquant selon le cahier des charges du jalon. Le niveau high devient bloquant au J5 selon SECURITY.md.
- J1 : la commande Playwright cible `web/e2e`, où les parcours seront ajoutés au J4.
- J2 : le rapport de capacités ne contient aucun fractionnement observé. L'adaptateur conserve les enfants renvoyés par le SDK 26.12.0.
- J2 : les catégories et groupes masqués sont inclus, comme lors du test J0.
- J2 : une entrée de cache par lecture, valable 60 secondes. Les tags sont comptés une fois par transaction, à partir de ses notes.
- J3 : `last_3_months` couvre les trois mois civils complets précédents, `ytd` va jusqu'au jour civil à Paris.
- J3 : une transaction est affectée au premier de ses tags en ordre alphabétique, parmi les tags filtrés s'il y en a.
- J3 : la moyenne est arrondie au centime le plus proche, à mi-chemin loin de zéro. Les moyennes des groupes ne s'additionnent pas.
- J3 : seuls les enfants d'une transaction fractionnée sont agrégés, avec leurs propres tags. Le rapport d'API ne contient aucun fractionnement observé, les cas testés sont synthétiques.
- J3 : `tsx` permet au mode dev de démarrer sous Node 26 avec le TypeScript des adaptateurs.
- J4 : les cartes sont stockées dans `app.sqlite` sous `DATA_DIR` (`/data` par défaut en production). Le parcours Playwright utilise une base et des ressources temporaires.
- J4 : la réorganisation doit contenir exactement les identifiants des cartes existantes. Les anneaux utilisent la valeur absolue pour les parts et conservent les montants signés dans la légende.

## Points ouverts

- J1 : `npm test` avant le jalon échouait faute de script initial ; la suite est créée et la CI est verte.
- J4 : Vite signale un bundle initial de 782 Ko (227 Ko gzip). Le build aboutit.
