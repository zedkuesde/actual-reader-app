# Securite

## Modele de menace
Actifs : donnees financieres du couple, identifiants Actual, cle du LLM, acces au VPS, sauvegardes.
Menaces : acces non authentifie, vol de session, fuite de secrets (depot public, logs, image Docker), injection de prompt via des libelles ou notes de transactions, exfiltration vers le LLM, dependances compromises, perte de donnees, vol d'une sauvegarde.

## Controles obligatoires
### Acces
- Toutes les routes exigent une session, sauf /healthz. Test automatique d'enumeration des routes.
- Deux utilisateurs crees par CLI, aucun identifiant par defaut. Mots de passe haches avec argon2id (12 caracteres minimum).
- Session : cookie httpOnly, Secure, SameSite=Strict, duree 12 h, rotation a la connexion. Jeton CSRF sur toute requete modifiant l'etat.
- Limitation : 5 echecs de connexion par 15 minutes et par IP/utilisateur, puis verrouillage temporaire. Limitation de debit generale.
- En-tetes : CSP stricte, X-Content-Type-Options, Referrer-Policy, frame-ancestors none. HSTS via Caddy.

### Reseau et conteneurs
- Reseau Docker interne. Seul Caddy publie les ports 80 et 443. L'app et Actual ne sont pas exposes directement.
- Si Caddy sert deja Actual : ajouter un bloc pour l'app dans le meme Caddy, sous un sous-domaine dedie. L'app garde sa propre authentification et n'est jamais protegee seulement par l'obscurite de l'URL. Un seul Caddy gere les certificats.
- Journaux d'acces Caddy : ne pas consigner les corps ni les parametres de requete sensibles (format sans query string).
- Conteneur non root, systeme de fichiers en lecture seule sauf /data et /tmp, capacites retirees (cap_drop ALL), no-new-privileges.
- Images epinglees (tag ou digest). Pas de secret dans l'image.

### Secrets
- Variables d'environnement via deploy/.env (chmod 600), jamais committe. .env.example sans valeur reelle.
- Le mot de passe Actual et la cle LLM ne sont lisibles que par le compte qui execute le conteneur ; jamais renvoyes par une route ni journalises.
- gitleaks en CI. En cas de fuite : revoquer et renouveler immediatement.
- Rotation documentee : mot de passe Actual, cle LLM, secret de session.

### LLM et donnees
- Minimisation : envoyer uniquement ce qui est utile a la requete (libelles, montants, dates). Masquer IBAN, numeros de carte et identifiants longs par expression reguliere avant l'envoi.
- Les textes de transactions sont non fiables : delimites comme donnees, jamais comme instructions.
- Le LLM n'a que des outils de lecture, liste fixe, 200 lignes maximum par appel. Toute sortie est validee par Zod avant execution. Aucune ecriture n'est possible avant J13, sauf `runBankSync` à J12 si `BANK_SYNC_ENABLED=true`.
- Tests d'injection obligatoires (J8, J9).

### Sauvegardes
- Une sauvegarde contient toutes les donnees : droits 600, dossier 700.
- Toute copie hors du VPS est chiffree (age) ; backup.sh refuse d'exporter hors VPS sans cle de chiffrement configuree.

### Supply chain et journaux
- package-lock commite, npm ci en CI, npm audit (high) bloquant, Dependabot active.
- Journaux : pas de libelles, montants, mots de passe ni cookies. Identifiants techniques seulement.

## Checklist avant mise en production (humain)
- Depot passe en prive ou verifie sans donnees reelles.
- Acces HTTPS verifie, ports internes non joignables de l'exterieur.
- Mots de passe forts, utilisateurs crees, secrets en chmod 600.
- Sauvegarde et restauration testees, copie hors VPS chiffree.
