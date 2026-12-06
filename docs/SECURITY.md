# Securite

## Modele de menace
Actifs : donnees financieres du couple, identifiants Actual, cle du LLM, acces au VPS.
Menaces : acces non authentifie, vol de session, fuite de secrets (depot public, logs, image Docker), injection de prompt via des libelles ou notes de transactions, exfiltration vers le LLM, dependances compromises, perte de donnees.

## Controles obligatoires
### Acces
- Toutes les routes exigent une session, sauf /healthz. Test automatique d'enumeration des routes.
- Deux utilisateurs crees par CLI, aucun identifiant par defaut. Mots de passe hachees avec argon2id (12 caracteres minimum).
- Session : cookie httpOnly, Secure, SameSite=Strict, duree 12 h, rotation a la connexion. Jeton CSRF sur toute requete modifiant l'etat.
- Limitation : 5 echecs de connexion par 15 minutes et par IP/utilisateur, puis verrouillage temporaire. Limitation de debit generale.
- En-tetes : CSP stricte, HSTS (via Caddy), X-Content-Type-Options, Referrer-Policy, frame-ancestors none.

### Reseau et conteneurs
- Reseau Docker interne. Seul Caddy publie les ports 80 et 443. L'app et Actual ne sont pas exposes directement.
- Conteneur non root, systeme de fichiers en lecture seule sauf /data et /tmp, capacites retirees (cap_drop ALL), pas de privileges ajoutes.
- Images epinglees (tag ou digest). Pas de secret dans l'image.

### Secrets
- Variables d'environnement via deploy/.env (chmod 600), jamais committe. .env.example sans valeur reelle.
- gitleaks en CI. En cas de fuite : revoquer et renouveler immediatement.
- Rotation documentee : mot de passe Actual, cle LLM, secret de session.

### LLM et donnees
- Minimisation : envoyer uniquement ce qui est utile a la requete (libelles, montants, dates). Masquer IBAN, numeros de carte et identifiants longs par expression reguliere avant l'envoi.
- Les textes de transactions sont non fiables : delimites comme donnees, jamais comme instructions.
- Le LLM n'a que des outils de lecture, liste fixe, 200 lignes maximum par appel. Toute sortie est validee par Zod avant execution. Aucune ecriture possible avant J13.
- Tests d'injection obligatoires (J8, J9).

### Supply chain et journaux
- package-lock commite, npm ci en CI, npm audit (high) bloquant, Dependabot active.
- Journaux : pas de libelles, montants, mots de passe ni cookies. Identifiants techniques seulement.
- Sauvegardes chiffrees si copiees hors du VPS (age ou equivalent).

## Checklist avant mise en production (humain)
- Depot passe en prive ou verifie sans donnees reelles.
- Acces HTTPS verifie, ports internes non joignables de l'exterieur.
- Mots de passe forts, utilisateurs crees, secrets en chmod 600.
- Sauvegarde et restauration testees.
