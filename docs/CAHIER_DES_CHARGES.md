# Cahier des charges - actual-reader-app

## 1. Contexte
Couple utilisant Actual Budget auto-heberge (Docker Compose + Caddy sur un VPS). Actual reste la source de donnees et gere la synchronisation bancaire (Enable Banking). L'application est une couche de lecture, de calcul et d'affichage a cote d'Actual. Elle ne remplace pas Actual.

## 2. Objectifs
- Dashboard de cartes personnalisables (total, barres, courbe, anneau, tableau).
- Onglet Prompt avec editeur guide : # tags, @ periode, / categories, + comptes, > beneficiaires. Un LLM traduit la phrase en specification de carte.
- Questions libres : le LLM interroge les donnees via des outils et affiche la reponse, avec bouton Epingler au dashboard.
- Cartes interactives : clic = liste des transactions du filtre.
- Fonctions couple : contribution au compte commun calculee selon les salaires, depenses personnelles declarees communes, remboursements de tiers.
- Synchronisation bancaire automatique et alerte avant expiration du consentement (90 jours).

## 3. Hors perimetre
Remplacer Actual, saisie complete des transactions, multi-utilisateurs publics, application mobile native.

## 4. Contraintes
- Stack : Node 22 LTS, TypeScript strict, Fastify, Zod, SQLite (better-sqlite3), React + Vite, Recharts, Vitest, ESLint, Prettier.
- LLM : endpoint compatible OpenAI configurable (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL), sortie JSON structuree. La confidentialite des donnees envoyees au LLM est acceptee par les utilisateurs.
- Acces a Actual en lecture seule par defaut. Toute ecriture est derriere le flag ENABLE_WRITE=true et limitee au jalon 12.
- Secrets uniquement par variables d'environnement. Depot public : aucun secret, aucune donnee reelle dans le code, les tests ou les fixtures.
- Deploiement : image Docker unique, docker-compose.yml, volume /data, exemple de Caddyfile. Healthcheck /healthz.
- Le LLM ne calcule jamais un montant : tous les calculs sont faits par le code.

## 5. Architecture
- server/ : Fastify. Services : actualClient (acces unique, file d'attente, sync avant lecture), cache, queryEngine, cardsRepo, llmService, scheduler.
- web/ : React. Onglets Dashboard et Prompt.
- shared/ : types et schemas Zod (QuerySpec, CardSpec).
- /data : app.sqlite et dossier de cache de l'API Actual.
- L'API @actual-app/api travaille sur une copie locale du budget : appeler sync avant lecture et apres ecriture.

## 6. Modele de donnees (SQLite)
- cards(id, title, prompt_json, spec_json, position, created_at, updated_at)
- shared_expenses(transaction_id, share_ratio, payer, third_party, settled_at, note)
- contributions(id, month, computed_json, created_at)
- settings(key, value)

## 7. QuerySpec (extrait)
```json
{
  "kind": "stat",
  "measure": "sum",
  "filters": { "tags": ["abo-ia"], "categories": [], "payees": [], "accounts": [] },
  "period": { "type": "relative", "value": "last_month" },
  "groupBy": null
}
```
kind : stat | bar | line | donut | table. measure : sum | avg | count. groupBy : category | payee | tag | account | month | null. Les periodes relatives sont resolues par le code (fuseau Europe/Paris).

## 8. Jalons
Chaque jalon = une branche, une PR, des tests, une mise a jour de docs/PROGRESS.md.

### J0 - Test de l'API (manuel, avant le dev)
Voir docs/API_TEST.md. Livrable : rapport indiquant ce que l'API expose (tags, requetes, runBankSync avec Enable Banking). Les resultats peuvent modifier les jalons suivants.

### J1 - Squelette et Docker
Monorepo npm workspaces, TypeScript, lint, tests, CI GitHub Actions, Dockerfile multi-stage, docker-compose.yml, /healthz.
Criteres : docker compose up demarre l'app, la CI passe.

### J2 - Couche Actual (lecture seule)
actualClient : init, download, sync, shutdown, file d'attente. Endpoints /api/accounts, /api/categories, /api/payees, /api/tags (tags lus via l'API ou extraits des notes selon J0). Cache avec invalidation. Mode demo avec fixtures anonymes si Actual est injoignable.
Criteres : tests avec client mocke, endpoints fonctionnels sur le vrai budget.

### J3 - Moteur de requetes
Schemas Zod QuerySpec, resolution des periodes, execution (somme, moyenne, nombre, regroupements), filtre par tag dans les notes. Tests unitaires etendus.
Criteres : le total des abonnements IA du mois dernier est correct et verifiable a la main.

### J4 - Cartes et dashboard
Table cards, CRUD, grille de cartes (stat, bar, line, donut, table), reordonner, supprimer, modifier la spec a la main (JSON visible sous chaque carte).
Criteres : les cartes survivent a un redemarrage.

### J5 - Acces securise et deploiement VPS
Authentification (deux comptes, mots de passe haches, sessions cookie httpOnly), limitation de debit, Caddyfile d'exemple, script de sauvegarde de /data, guide docs/DEPLOY.md.
Criteres : application accessible en HTTPS derriere Caddy, aucune route sans authentification sauf /healthz.

### J6 - Editeur de prompt guide (sans LLM)
Editeur a mentions (TipTap) : # tags, @ periode (raccourcis + calendrier), / categories, + comptes, > beneficiaires. Le prompt est stocke en structure (texte + references). Une carte peut etre creee a partir des seules references.
Criteres : un prompt avec references produit une QuerySpec valide sans appel LLM.

### J7 - Prompt vers carte (LLM)
llmService avec sortie structuree, validation Zod, une reprise en cas de sortie invalide. Ajout au dashboard. Modification d'une carte : le prompt initial reapparait avec ses pastilles, relance possible. Affichage d'une phrase decrivant la spec (somme, tag abo-ia, mois dernier).
Criteres : tests avec LLM mocke, erreur claire si tag inconnu.

### J8 - Questions libres
Outils exposes au LLM : query_transactions, list_categories, list_tags, list_payees. Reponse affichee avec la spec utilisee. Bouton Epingler.
Criteres : une question produit une reponse verifiable ; aucun calcul fait par le LLM.

### J9 - Cartes interactives
Clic sur une carte ou un segment : panneau avec la liste des transactions correspondant au meme filtre (date, categorie, beneficiaire, montant, notes). Tri et total.
Criteres : le total de la liste egale la valeur de la carte.

### J10 - Fonctions couple
Parametrage des salaires et de la regle de repartition (prorata ou parts egales du reste a vivre). Marquage d'une depense comme commune (part, payeur), remboursements de tiers, calcul de la contribution du prochain versement, historique des versements.
Criteres : tests sur des cas chiffres ; carte Contribution du mois sur le dashboard.

### J11 - Synchronisation bancaire automatique
Tache planifiee (cron interne) : runBankSync si l'API le permet avec Enable Banking (voir J0), sinon documentation de l'alternative. Alerte a l'approche de l'expiration du consentement (90 jours). Journal des synchronisations.
Criteres : une sync quotidienne est tracee, l'alerte s'affiche.

### J12 - Ecriture controlee (optionnel)
Derriere ENABLE_WRITE=true : suggestion de tags ou categories (regles + LLM), validation manuelle avant ecriture, sauvegarde exportee avant chaque lot, journal d'audit, annulation.
Criteres : aucune ecriture sans validation explicite.

## 9. Exigences transverses
- Tests : Vitest, couverture des calculs d'argent. Aucun test ne depend du reseau.
- Montants en centimes (entiers). Conversion centralisee.
- Journaux sans donnees personnelles.
- Documentation a jour : README, DEPLOY.md, PROGRESS.md.
