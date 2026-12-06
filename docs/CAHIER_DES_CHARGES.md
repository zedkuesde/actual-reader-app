# Cahier des charges v2 - actual-reader-app

## 0. Mode d'emploi pour un agent
- Ordre : J0 (humain) puis J1 a J12. J13 seulement sur demande explicite.
- Porte d'entree : ne pas demarrer J1 si docs/api-capabilities.md est absent ou si sa ligne STATUS n'est pas VALIDATED. Dans ce cas : l'ecrire dans docs/PROGRESS.md et s'arreter.
- Chaque jalon a des criteres [AUTO] (verifiables par l'agent : tests, CI, build) et [HUMAIN] (verifies plus tard par l'utilisateur, non bloquants). L'agent coche les [AUTO] et liste les [HUMAIN] dans docs/PROGRESS.md.
- L'agent n'a acces a aucun service reel (Actual, LLM, VPS). Tout est simule par des fakes et des fixtures synthetiques.
- Les hypotheses sur l'API Actual viennent de docs/api-capabilities.md, pas de la memoire de l'agent.

## 1. Contexte
Couple utilisant Actual Budget auto-heberge (Docker Compose + Caddy sur un VPS). Actual reste la source de donnees et gere la synchronisation bancaire (Enable Banking). L'application lit, calcule et affiche. Elle ne remplace pas Actual.

## 2. Objectifs
- Dashboard de cartes personnalisables (stat, barres, courbe, anneau, tableau).
- Onglet Prompt guide : # tags, @ periode, / categories, + comptes, > beneficiaires. Un LLM traduit la phrase en specification de carte.
- Questions libres via outils, avec bouton Epingler.
- Cartes interactives : clic = liste des transactions du meme filtre.
- Fonctions couple : contribution au compte commun, depenses communes, remboursements de tiers.
- Synchronisation bancaire automatique (si supportee, voir J0) et alerte avant expiration du consentement (90 jours).

## 3. Hors perimetre
Remplacer Actual, saisie complete des transactions, utilisateurs publics, application mobile native.

## 4. Contraintes
- Stack : Node (version fixee par J0), TypeScript strict, Fastify, Zod, SQLite (better-sqlite3), React + Vite, Recharts, Vitest, Playwright, ESLint, Prettier.
- LLM : endpoint compatible OpenAI (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL), sortie JSON structuree. L'envoi de libelles au LLM est accepte par les utilisateurs, avec la minimisation de docs/SECURITY.md.
- Actual en lecture seule. Ecriture uniquement en J13 avec ENABLE_WRITE=true.
- Montants en centimes entiers. Le LLM ne calcule jamais un montant.
- Depot public : aucun secret ni donnee reelle.

## 5. Structure du depot
```text
shared/        types, schemas Zod, calculs purs (periodes, agregats, contribution)
server/        Fastify : src/{actual,query,cards,auth,llm,couple,sync,db}, migrations/
web/           React : onglets Dashboard et Prompt
fixtures/      donnees synthetiques et generateur
deploy/        docker-compose.yml, Caddyfile.example, .env.example
scripts/ops/   deploy.sh, update.sh, backup.sh, restore.sh, rollback.sh
tools/api-test/ script J0 (package independant, hors workspaces)
docs/          documentation
```
L'API @actual-app/api travaille sur une copie locale : sync avant lecture. Un seul acces a la fois (file d'attente).

## 6. Modele de donnees (SQLite, migrations versionnees)
- cards(id, title, prompt_json, spec_json, position, created_at, updated_at)
- shared_expenses(transaction_id, share_ratio, payer, third_party, settled_at, note)
- contributions(id, month, computed_json, created_at)
- sync_log(id, started_at, finished_at, status, details)
- users(id, name, password_hash, created_at)
- settings(key, value)

## 7. QuerySpec
```json
{
  "kind": "stat",
  "measure": "sum",
  "filters": { "tags": ["abo-ia"], "categories": [], "payees": [], "accounts": [] },
  "period": { "type": "relative", "value": "last_month" },
  "groupBy": null
}
```
kind : stat | bar | line | donut | table. measure : sum | avg | count. groupBy : category | payee | tag | account | month | null. Periodes : this_month, last_month, last_3_months, ytd, custom(start,end). Fuseau Europe/Paris.

## 8. Jalons
Un jalon = une branche, une PR vers dev, des tests, une mise a jour de docs/PROGRESS.md.

### J0 - Acces et test de l'API (humain, avant tout dev)
Voir docs/API_TEST.md. Valide l'acces a Actual, au LLM, et ce que l'API expose. Livrable : docs/api-capabilities.md avec STATUS: VALIDATED.

### J1 - Squelette, CI et Docker
[AUTO] npm workspaces (shared, server, web), .nvmrc selon J0, lint, typecheck, test, build passent. Dockerfile multi-stage, utilisateur non root. GET /healthz renvoie 200 (test). CI GitHub Actions : lint, typecheck, test, build, npm audit (niveau high), gitleaks, docker build.
[HUMAIN] aucun.

### J2 - Couche Actual (lecture seule)
[AUTO] interface ActualClient limitee a la lecture, implementation reelle et FakeActualClient alimente par fixtures. File d'attente (test de concurrence), sync avant lecture, cache avec invalidation. Endpoints /api/accounts, /api/categories, /api/payees, /api/tags. Mode DEMO=true. Test statique : aucune methode d'ecriture de l'API Actual n'est importee.
[HUMAIN] lancer sur le vrai budget, comparer les nombres de comptes et de categories.

### J3 - Moteur de requetes
[AUTO] QuerySpec valide par Zod. Resolution des periodes avec tests aux limites (fin de mois, changement d'annee, passage heure d'ete/hiver Europe/Paris). Agregats sum/avg/count et groupBy. Extraction des #tags dans les notes (regles de syntaxe testees). Tests de proprietes : somme des groupes egale total. Fixtures avec splits, montants negatifs, remboursements.
[HUMAIN] comparer le total d'un tag avec la Summary card d'Actual.

### J4 - Cartes et dashboard
[AUTO] systeme de migrations SQLite (transaction, sauvegarde avant migration), CRUD cartes, 5 types de cartes, reordonner, supprimer, modifier la spec (JSON visible). Tests d'integration sur SQLite temporaire, test e2e Playwright creer-modifier-supprimer, persistance apres redemarrage.
[HUMAIN] avis sur l'affichage.

### J5 - Securite applicative
[AUTO] tout ce que docs/SECURITY.md exige pour l'application : authentification, sessions, CSRF, limitation de debit, en-tetes, creation des utilisateurs par CLI (npm run user:create, aucun identifiant par defaut). Test qui enumere toutes les routes et verifie 401 sans session (sauf /healthz). Tests des cookies, du verrouillage, des en-tetes.
[HUMAIN] connexion depuis le navigateur sur le VPS.

### J6 - Exploitation et deploiement VPS
[AUTO] deploy/ (compose avec reseau interne, Caddyfile.example), scripts/ops/*.sh conformes a docs/OPERATIONS.md et valides par shellcheck. Tests automatises : aller-retour backup puis restore donne une base identique ; update avec healthcheck en echec declenche le rollback (simule) ; migrations appliquees avec sauvegarde prealable ; /healthz et /readyz. docs/OPERATIONS.md complet.
[HUMAIN] premier deploiement sur le VPS, restauration reelle testee, timer ou cron installe.

### J7 - Editeur de prompt guide (sans LLM)
[AUTO] editeur a mentions (TipTap) : # tags, @ periode (raccourcis + calendrier), / categories, + comptes, > beneficiaires, sources fournies par les endpoints. Serialisation texte + references, aller-retour teste. Une QuerySpec valide est produite depuis les seules references. Test e2e : taper # affiche les tags des fixtures.
[HUMAIN] ergonomie.

### J8 - Prompt vers carte (LLM)
[AUTO] interface LlmClient, FakeLlm, sortie structuree validee par Zod, une seule reprise si invalide, erreur claire si un tag est inconnu. Modifier une carte restitue le prompt initial avec ses pastilles. Phrase decrivant la spec affichee. Tests d'injection : une note de transaction contenant des instructions ne change ni la spec ni les outils disponibles.
[HUMAIN] qualite avec le vrai modele sur 10 prompts, resultats notes dans PROGRESS.md.

### J9 - Questions libres
[AUTO] outils fixes (query_transactions, list_categories, list_tags, list_payees), 200 lignes maximum par resultat, spec utilisee affichee, bouton Epingler. Les montants affiches viennent des donnees structurees, jamais du texte du LLM (test).
[HUMAIN] verification de 5 questions reelles.

### J10 - Cartes interactives
[AUTO] clic sur une carte ou un segment : panneau de transactions du meme filtre, tri, total. Test de propriete : total de la liste egale la valeur de la carte. Test e2e.
[HUMAIN] ergonomie.

### J11 - Fonctions couple
[AUTO] parametrage des salaires et de la regle (prorata, ou parts egales du reste a vivre). Depenses communes (part, payeur), remboursements de tiers, historique des versements. Exemples chiffres a reproduire en tests :
- Prorata : salaires 2500 et 1500, charges communes 2000 : contributions 1250 et 750.
- Depense commune : A avance 60 sur une depense commune a 50 % : B doit 30, ajoutes a sa prochaine contribution.
- Arrondi : les centimes restants sont attribues a la premiere personne ; la somme des parts egale toujours le total (test de propriete).
[HUMAIN] valider la regle avec Mathilde.

### J12 - Synchronisation bancaire automatique
[AUTO] planificateur avec client simule ; si docs/api-capabilities.md indique runBankSync incompatible avec Enable Banking, implementer seulement le controle de fraicheur et documenter l'alternative. Journal sync_log. Alerte : avertissement 14 jours avant l'expiration (date de consentement saisie dans settings, 90 jours) et si la derniere sync date de plus de 36 h. /readyz reflete cet etat.
[HUMAIN] une vraie synchronisation.

### J13 - Ecriture controlee (optionnel)
Derriere ENABLE_WRITE=true : suggestion de tags ou categories, validation manuelle, export de sauvegarde avant chaque lot, journal d'audit, annulation. [AUTO] aucune ecriture sans validation explicite (test).

## 9. Exigences transverses
Securite : docs/SECURITY.md. Tests : docs/TESTING.md. Exploitation : docs/OPERATIONS.md. Journaux sans libelles ni montants. Documentation a jour a chaque jalon.
