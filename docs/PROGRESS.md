# Suivi d'avancement

Statuts : A faire / En cours / PR ouverte / Fusionne dans dev / Bloque.

<!-- prettier-ignore -->
| Jalon | Titre | Statut | PR | Date | Notes |
|---|---|---|---|---|---|
| J0 | Acces et test de l'API (humain) | A faire | - | - | docs/API_TEST.md |
| J1 | Squelette, CI, Docker | Fusionne dans dev | #4 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J2 | Couche Actual (lecture) | Fusionne dans dev | #5 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J3 | Moteur de requetes | Fusionne dans dev | #6 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J4 | Cartes et dashboard | Fusionne dans dev | #7 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J5 | Securite applicative | Fusionne dans dev | #8 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J6 | Exploitation et deploiement | Fusionne dans dev | #9 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J7 | Editeur de prompt guide | Fusionne dans dev | #10 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J8 | Prompt vers carte (LLM) | Fusionne dans dev | #11 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J9 | Questions libres | Fusionne dans dev | #12 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J10 | Cartes interactives | Fusionne dans dev | #13 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J11 | Fonctions couple | Fusionne dans dev | #14 | 2026-12-06 | Contrôles locaux et CI GitHub réussis. |
| J12 | Synchro bancaire auto | Fusionne dans dev | #15 | 2026-12-06 | CI GitHub verte; validation humaine à faire. |
| J13 | Ecriture controlee (optionnel) | A faire | - | - | Sur demande |
| J14 | Apports du couple | Fusionne dans dev | #21 | 2026-12-11 | CI GitHub verte; fusion squash prévue après validation de cette mise à jour. |
| J15 | Correctifs après test réel | Fusionné dans dev | #22 | 2026-12-11 | PR #22 fusionnée en squash après réussite de la CI GitHub. |
| J16 | Apports simplifiés | Fusionné dans dev | #26 | 2026-12-25 | PR fusionnée en squash après réussite de la CI. |
| J17 | Confirmation des virements | Fusionné dans dev | #27 | 2026-12-25 | PR fusionnée en squash après réussite de la CI. |
| J18 | Préparation du déploiement sous /reader | Fusionné dans dev | #28 | 2026-12-25 | PR fusionnée en squash après réussite de la CI. |
| J19 | Clé API Actual dédiée | Fusionné dans dev | #29 | 2026-12-25 | PR fusionnée en squash après réussite de la CI. |
| J20 | Permissions de l’image Docker | Fusionné dans dev | #30 | 2026-12-25 | PR fusionnée en squash après réussite de la CI. |
| J21 | Masquer le suivi historique | PR ouverte | #31 | 2026-12-27 | CI GitHub verte. |

## J21 - Masquer le suivi historique

- [x] [AUTO] Masquer le suivi historique dans Couple et son accès depuis les transactions.
- [x] [AUTO] Conserver les avances personnelles dans Apports et les données existantes.
- [x] [AUTO] Lint, types, 92 tests avec couverture, build, 3 parcours navigateur et Docker réussis.
- [x] [AUTO] CI GitHub verte sur la PR #31.

## J20 - Permissions de l’image Docker

- [x] [AUTO] Rendre les fichiers de démarrage et migrations lisibles par l’utilisateur non privilégié.
- [x] [AUTO] Vérifier le démarrage de l’image dans un conteneur isolé en CI.
- [x] [AUTO] Lint, types, 92 tests avec couverture, build, 3 parcours navigateur et démarrage Docker isolé réussis.
- [x] [AUTO] Vérifier la CI GitHub sur la PR #30.

## J19 - Clé API Actual dédiée

- [x] [AUTO] Accepter une clé API Actual comme authentification du SDK.
- [x] [AUTO] Conserver la compatibilité avec le mot de passe serveur.
- [x] [AUTO] Tester les deux modes avec le SDK simulé et vérifier la construction.
- [x] [AUTO] Lint, types, 92 tests avec couverture, build, 3 parcours navigateur et Docker réussis.
- [x] [AUTO] Vérifier la CI GitHub sur la PR #29.
- [ ] [HUMAIN] Créer la clé du budget dans Actual et renseigner le Sync ID dans le fichier privé.

## J18 - Déploiement sous /reader

- [x] [AUTO] Rendre les ressources et appels API compatibles avec un préfixe Caddy.
- [x] [AUTO] Fournir un exemple Caddy et les commandes de préparation du dossier Compose.
- [x] [AUTO] Vérifier le parcours navigateur derrière un proxy local simulé.
- [x] [AUTO] Lint, types, 90 tests, 3 parcours navigateur, Compose et Docker réussis.
- [x] [AUTO] CI GitHub verte sur la PR #28.
- [ ] [HUMAIN] Configurer le réseau Caddy, les secrets et vérifier le déploiement réel.

## J17 - Confirmation des virements

- [x] [AUTO] Enregistrer et annuler une confirmation par personne et mois.
- [x] [AUTO] Afficher le montant confirmé et tout écart après modification des apports.
- [x] [AUTO] Vérifier la synchronisation à l’ouverture avec les clients simulés.
- [x] [AUTO] Lint, types, 89 tests avec couverture, build, 3 parcours navigateur et Docker réussis.
- [x] [AUTO] CI GitHub verte sur la PR #27.
- [ ] [HUMAIN] Vérifier la synchronisation et le déploiement sur le VPS.

## J16 - Apports simplifiés

- [x] [AUTO] Calculer les apports du mois civil suivant sans solde bancaire.
- [x] [AUTO] Conserver la moyenne des dépenses modifiable et le détail par catégorie.
- [x] [AUTO] Enregistrer les avances personnelles ponctuelles du mois et appliquer le ratio salarial.
- [x] [AUTO] Afficher le ratio et modifier les salaires enregistrés dans une fenêtre.
- [x] [AUTO] Déclencher la synchronisation à l’ouverture si les données sont anciennes, avec le consentement bancaire existant.
- [x] [AUTO] Lint, types, 88 tests, couverture, build, 3 parcours navigateur et build Docker réussis localement.
- [x] [AUTO] CI GitHub verte sur la PR #26.
- [ ] [HUMAIN] Vérifier la répartition et la synchronisation bancaire sur le budget réel.

## J15 - Correctifs après test réel

- [x] [AUTO] Couple unifié sur les paramètres Apports, prénoms dynamiques et lien de suivi des dépenses; parcours Playwright et docs à jour.
- [x] [AUTO] SDK Actual: catalogues complets sans filtres implicites, catégories dédupliquées et groupées; tests SDK synthétiques.
- [x] [AUTO] `direction` rétrocompatible et identique dans cartes et listes; alias des prénoms vers les catégories d'apport sans transmettre les prénoms au LLM.
- [x] [AUTO] Périmètre facultatif `ACTUAL_ACCOUNT_IDS`, lectures concurrentes bornées, cache cinq minutes, journaux de durée et délai/reprise LLM bornés.
- [x] [AUTO] `user:create` expose la cause précise d'échec sans révéler le mot de passe.
- [x] [AUTO] Lint, typecheck, 90 tests avec couverture (97,71 % lignes), build, 4 e2e et build Docker réussis.
- [x] [AUTO] CI GitHub verte sur la PR vers `dev`.
- [ ] [HUMAIN] Sur `/`, vérifier les catégories, entrées et sorties par catégorie avec les données réelles.
- [ ] [HUMAIN] Mesurer la durée d'une question libre sur les données réelles.
- [ ] [HUMAIN] Créer un utilisateur et confirmer les messages d'erreur attendus.

## J14 - Apports du couple

- [x] [AUTO] Contrats Zod, calculs BigInt et tests purs (ratio, moyennes, cycle, apports, surplus, solde).
- [x] [AUTO] Lecture de solde Actual autorisée explicitement et couverte par le test statique read-only.
- [x] [AUTO] Paramètres persistants et routes `/api/apports/*` protégées, validées et testées.
- [x] [AUTO] Section Apports en tête de Couple, détail, déduction, paramètres et parcours DEMO.
- [x] [AUTO] Couverture ≥80 % sur `shared/`, `server/src/query/`, `server/src/couple/` et `server/src/apports/`; lint, types, tests, build, e2e et Docker réussis.
- [x] [AUTO] Documentation des règles et validations humaines J14.
- [ ] [HUMAIN] Comparer la moyenne par catégorie avec Actual sur les trois derniers mois.
- [ ] [HUMAIN] Vérifier les virements Income Lucas/Mathilde sur le compte commun réel.
- [ ] [HUMAIN] Vérifier le reste avec le solde réel avant et après un virement.
- [ ] [HUMAIN] Valider le ratio, l’arrondi et la répartition avec Mathilde.
- [ ] [HUMAIN] Valider le jour de début du cycle sur un mois complet.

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
- [x] [AUTO] CI GitHub verte sur la PR.

## J5 - Sécurité applicative

- [x] [AUTO] Création interactive des utilisateurs, mots de passe Argon2id, aucun compte par défaut.
- [x] [AUTO] Connexion, déconnexion, rotation et expiration des sessions, cookie sécurisé.
- [x] [AUTO] Jeton CSRF et test d'énumération des routes protégées.
- [x] [AUTO] Verrouillage des connexions, limitation générale et en-têtes.
- [x] [AUTO] Écran de connexion et parcours Playwright authentifié.
- [x] [AUTO] Configuration Dependabot et audit npm high bloquant dans la CI.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [x] [AUTO] CI GitHub verte sur la PR.

## J6 - Exploitation et déploiement

- [x] [AUTO] Configurations Compose et Caddy adaptées.
- [x] [AUTO] Scripts de déploiement, sauvegarde, restauration, mise à jour et rollback validés par ShellCheck.
- [x] [AUTO] Test synthétique de sauvegarde puis restauration à l'identique, dont le contrôle sans restauration.
- [x] [AUTO] `/healthz` public et `/readyz` authentifié au format contractuel.
- [x] [AUTO] Documentation d'exploitation et vérifications locales à jour.
- [x] [AUTO] CI GitHub verte sur la PR.

## J7 - Éditeur de prompt guidé

- [x] [AUTO] Éditeur TipTap avec les cinq mentions, suggestions filtrées et calendrier.
- [x] [AUTO] Aller-retour PromptDoc sans perte de texte ni de mentions.
- [x] [AUTO] QuerySpec Zod produite depuis les seules mentions et conservation de la spec existante en édition.
- [x] [AUTO] Tests de l'éditeur et parcours navigateur avec des données synthétiques.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [x] [AUTO] CI GitHub verte sur la PR.

## J8 - Prompt vers carte

- [x] [AUTO] Client LLM compatible OpenAI et client simulé pour la démo.
- [x] [AUTO] Compilation sous session et CSRF, mentions bornées, réponse Zod et une reprise maximum.
- [x] [AUTO] Refus explicites et description déterministe, avec conservation du PromptDoc.
- [x] [AUTO] Tests de l'adaptateur et d'isolation des notes de transaction.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [x] [AUTO] CI GitHub verte sur la PR.

## J9 - Questions libres

- [x] [AUTO] Quatre outils de lecture validés, exécution bornée et réponse au format contractuel.
- [x] [AUTO] Montants calculés et affichés par le code, distinction du vide et du zéro, limite de 200 lignes de détail.
- [x] [AUTO] Protection contre les instructions présentes dans les notes et refus des outils inconnus.
- [x] [AUTO] Écran questions, spec exécutée affichée et carte épinglable.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [x] [AUTO] CI GitHub verte sur la PR.

## J10 - Cartes interactives

- [x] [AUTO] Endpoint paginé, tri stable et clés de segment exactes.
- [x] [AUTO] Propriété du total de la liste égal à la valeur de la carte ou du segment.
- [x] [AUTO] Panneau latéral accessible, tri, pagination et ouverture depuis la carte ou un segment.
- [x] [AUTO] Commandes locales et construction Docker réussies.
- [x] [AUTO] CI GitHub verte sur la PR.

## J11 - Fonctions couple

- [x] [AUTO] Salaires, charges, règle, exemples chiffrés et propriété d’arrondi.
- [x] [AUTO] Dépenses enregistrées depuis une transaction existante, part et payeur.
- [x] [AUTO] Remboursements tiers suivis séparément jusqu’à réception.
- [x] [AUTO] Report appliqué une fois, confirmation et historique persistants.
- [x] [AUTO] Authentification, CSRF, commandes locales et construction Docker.
- [x] [AUTO] CI GitHub verte sur la PR.

## J12 - Synchronisation bancaire automatique

- [x] [AUTO] Planificateur quotidien, client simulé et exécution sérialisée avec les lectures Actual; arrêt attend la synchronisation active.
- [x] [AUTO] Journal `sync_log` sans données financières et date de consentement ISO enregistrable par commande admin.
- [x] [AUTO] Synchronisation bancaire activée uniquement par `BANK_SYNC_ENABLED=true`; `sync()` et le journal restent quotidiens quand le flag est désactivé.
- [x] [AUTO] Journal enrichi avec `added_count` et `duration_ms`; `runBankSync` est l'unique action bancaire autorisée à J12.
- [x] [AUTO] Fraîcheur à 36 h, avertissement de consentement à 14 jours et contrat `/readyz` testé avec horloge injectée.
- [x] [AUTO] Pastille et avertissements français dans le tableau de bord.
- [x] [AUTO] Tests ciblés, lint, typecheck, suite, build et construction Docker.
- [x] [AUTO] CI GitHub verte sur la PR.

## Validations humaines

| Jalon | Verification                                                              | Fait |
| ----- | ------------------------------------------------------------------------- | ---- |
| J1    | Aucune                                                                    | -    |
| J2    | Sur le vrai budget, comparer les nombres de comptes et de catégories.     | Non  |
| J3    | Comparer le total d'un tag avec la Summary card d'Actual.                 | Non  |
| J4    | Donner un avis sur l'affichage du dashboard.                              | Non  |
| J5    | Se connecter depuis un navigateur sur le VPS.                             | Non  |
| J6    | Effectuer le premier déploiement sur le VPS.                              | Non  |
| J6    | Tester une restauration complète dans un dossier de test.                 | Non  |
| J6    | Effectuer une mise à jour d'essai puis forcer un rollback.                | Non  |
| J6    | Activer le timer et vérifier la première sauvegarde.                      | Non  |
| J7    | Donner un avis sur l'ergonomie de la saisie guidée.                       | Non  |
| J8    | Essayer dix prompts avec le vrai modèle et noter les résultats.           | Non  |
| J9    | Vérifier cinq questions libres sur les données réelles.                   | Non  |
| J10   | Vérifier l'ergonomie du panneau de transactions sur mobile et bureau.     | Non  |
| J11   | Valider la règle de répartition avec Mathilde.                            | Non  |
| J12   | Activer `BANK_SYNC_ENABLED=true` sur le VPS, synchroniser et vérifier les transactions dans Actual. | Non  |
| J14   | Comparer la moyenne par catégorie avec Actual sur les trois derniers mois. | Non  |
| J14   | Vérifier les virements Income Lucas/Mathilde sur le compte commun réel. | Non  |
| J14   | Vérifier le reste avec le solde réel avant et après un virement. | Non  |
| J14   | Valider le ratio, l’arrondi et la répartition avec Mathilde. | Non  |
| J14   | Valider le jour de début du cycle sur un mois complet. | Non  |
| J15   | Vérifier sur `/` que les catégories et les entrées/sorties par catégorie correspondent au budget réel. | Non  |
| J15   | Mesurer la durée d'une question libre sur les données réelles. | Non  |
| J15   | Créer un utilisateur et vérifier les messages des cas d'échec. | Non  |

## Decisions

- J17 : conserver le montant total confirmé par personne et mois. Une modification ultérieure affiche l’écart à régulariser et permet de confirmer le nouveau total.

- J16 : cibler toujours le mois civil suivant à Paris. Une avance personnelle du mois courant transfère la part de l'autre personne vers le payeur dans les virements suivants. Aucun solde ni versement passé ne réduit le budget.
- J16 : conserver la moyenne sur les mois disponibles des trois derniers mois civils et enregistrer le budget manuel par mois cible. La synchronisation bancaire reste soumise à BANK_SYNC_ENABLED.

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
- J5 : `/healthz`, la connexion et les fichiers statiques de l'écran de connexion restent publics. Ils ne contiennent aucune donnée du budget.
- J5 : la connexion navigateur vérifie Origin et Host sans en-tête transféré. En production, Caddy termine HTTPS et constitue l'unique proxy devant l'application.
- J5 : générer `SESSION_SECRET` avec `openssl rand -hex 32`. Le remplacer puis redémarrer invalide les sessions existantes.
- J5 : après construction, exécuter `npm run user:create` deux fois pour créer les comptes. La saisie du mot de passe est masquée.
- J6 : sauvegarder `app.sqlite` avec `.backup`, en excluant le cache Actual reconstructible. Tout export nécessite le chiffrement `age`.
- J6 : les scripts de mise à jour et de rollback se connectent depuis l'application avec un compte existant, fourni par le fichier d'environnement privé.
- J7 : le texte d'un PromptDoc à mentions commence par `[[actual-reader-mentions:v1]]` et un saut de ligne. `[[n]]` représente la mention d'indice n. Les antislashs et crochets ouvrants littéraux sont échappés.
- J7 : la dernière mention de période l'emporte. Un calendrier utilise l'identifiant `custom:YYYY-MM-DD:YYYY-MM-DD`. La mesure locale par défaut est la somme.
- J7 : l'ouverture d'une carte conserve le prompt et le JSON enregistrés. Le bouton Générer remplace la spec à partir des mentions seules.
- J8 : utiliser `response_format: json_object`, le format vérifié au J0, et valider QuerySpec avec Zod dans l'application.
- J8 : n'envoyer que le texte masqué et les mentions autorisées. Les identifiants sont remplacés par des alias, et le modèle ne reçoit ni catalogue, ni note, ni outil.
- J8 : une sortie `UNSUPPORTED` renvoie `VALIDATION` sans reprise. Une réponse hors schéma ou hors mentions a droit à une reprise avec l'erreur de validation.
- J9 : une seule action JSON parmi quatre outils fixes par question. Le modèle reçoit le texte masqué et jusqu'à 32 alias des filtres cités. Le serveur lit les métadonnées et exécute l'action sans lui retransmettre les résultats.
- J9 : quatre traitements simultanés et 45 secondes de délai HTTP. Le total porte sur toutes les transactions retenues, avec 200 lignes de détail au maximum.
- J10 : `segment` et `sort` sont des paramètres d'URL optionnels. Le corps et la réponse de `POST /api/transactions` gardent leur format contractuel. Une clé de segment vide sélectionne le groupe sans valeur.
- J10 : la liste utilise la mesure de la carte avant pagination. L'interface affiche 50 lignes et demande une ligne supplémentaire pour déterminer si une autre page existe.
- J11 enregistre les charges mensuelles avec les salaires et la règle. Le prorata exige au moins un salaire positif. La part saisie est celle de A et les centimes résiduels lui reviennent.
- J11 reporte uniquement les dépenses antérieures au premier jour du mois, dans l'ordre des mois confirmés. Un montant final négatif indique un crédit. L'API bloque la confirmation des mois futurs et renvoie le même résultat si le mois est déjà confirmé.
- J11 associe une seule dépense à chaque débit Actual, enfant de fractionnement compris. Une créance envers un tiers est suivie jusqu'à réception et reste hors des reports du couple.
- J12 désactive `BANK_SYNC_ENABLED` par défaut; l'humain active la synchro bancaire après validation du consentement.
- J14 partage les salaires par la configuration `apports`; la vue J11 conserve charges et règle et lit les salaires partagés.
- J14 interprète le jour de cutoff du solde dans `Europe/Paris`; les débits du mois courant sont ajoutés pour reconstruire le reste antérieur.
- J14 moyenne les mois civils complets précédents contenant des transactions du compte commun; les remboursements réduisent le net de leur catégorie.
- J15 retire la contribution mensuelle J11 de l'interface Couple; les paramètres et salaires affichés proviennent uniquement de la configuration Apports, sans supprimer les endpoints J11.
- J15 conserve les catégories masquées et imbrique les groupes du SDK; `ACTUAL_ACCOUNT_IDS` vide garde le comportement existant, non vide limite les comptes autorisés.
- J15 traite les montants nuls comme ni entrée ni sortie; les anciennes QuerySpec sans direction restent en `all`.
- J15 synchronise Actual une fois par fenêtre de cinq minutes, invalide les lectures mises en cache après une synchronisation, et borne à quatre les lectures simultanées par compte.

## Points ouverts

- J1 : `npm test` avant le jalon échouait faute de script initial ; la suite est créée et la CI est verte.
- J4 : Vite signale un bundle initial de 782 Ko (227 Ko gzip). Le build aboutit.
- J5 : les mises à jour Dependabot commenceront après l'arrivée de sa configuration sur la branche par défaut, lors de la fusion humaine vers `main`.
- J8 : la qualité du vrai modèle reste à mesurer sur les dix prompts de la validation humaine.
- J9 : la pertinence des questions libres sur données réelles reste à valider avec cinq exemples.
