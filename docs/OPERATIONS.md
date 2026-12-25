# Exploitation : déploiement, sauvegarde et mise à jour

## Disposition sur le VPS

```text
/opt/actual-reader/
  repo/            dépôt cloné
  deploy/.env      configuration privée (droits 600)
  data/            app.sqlite et cache Actual, montés sur /data (UID et GID 1000)
  backups/         sauvegardes privées (dossiers 700, fichiers 600)
```

Le seul service exposé est le Caddy existant. Ajouter le bloc de
`deploy/Caddyfile.example` à sa configuration, remplacer le domaine et
vérifier le réseau externe `caddy_net`. Si son nom diffère, renseigner
`CADDY_NETWORK` dans le fichier d'environnement. Caddy relaie vers
`actual-reader-app:3000`.

## Installation sous `/reader` dans une stack

Cet exemple suppose que le Caddy existant dessert `budget.zedbot.fr` et
partage un réseau Docker avec l'application. Vérifier le nom du réseau avec
`docker inspect caddy --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}'`.
Adapter le nom du conteneur Caddy si nécessaire.

Après fusion de la version souhaitée dans `dev`, préparer le dossier sur le VPS.
Adapter `root` si les stacks se trouvent ailleurs.

```bash
root="$HOME/stacks/actual-reader"
install -d -m 700 "$root"
git clone --branch dev https://github.com/zedkuesde/actual-reader-app.git "$root/repo"
sudo install -d -o 1000 -g 1000 -m 700 "$root/data"
install -m 600 "$root/repo/deploy/.env.example" "$root/.env"
sed -i 's|^SESSION_COOKIE_PATH=.*|SESSION_COOKIE_PATH=/reader|' "$root/.env"
openssl rand -hex 32
```

Modifier `$root/.env` avec un éditeur privé. Renseigner les accès Actual et
LLM, le secret généré, `DEMO=false` et `CADDY_NETWORK` avec le réseau partagé.
Laisser `BANK_SYNC_ENABLED=false` jusqu'à validation du consentement bancaire.
Ne jamais committer ce fichier. La commande OpenSSL affiche un secret à copier
dans `SESSION_SECRET`.

Actual accepte `ACTUAL_API_KEY` à la place de `ACTUAL_PASSWORD`. Dans le
budget, créer une clé depuis Paramètres → Général → Sécurité → Clés API, puis
conserver la clé dans le fichier privé. Le `ACTUAL_SYNC_ID` se trouve dans
les paramètres avancés du budget. Pour utiliser la clé, laisser
`ACTUAL_PASSWORD` vide. Si le budget est chiffré, renseigner aussi
`ACTUAL_E2E_PASSWORD`.

Lancer Compose depuis le même terminal, avec les chemins absolus suivants.

```bash
APP_ENV_FILE="$root/.env" APP_DATA_DIR="$root/data" \
  docker compose --env-file "$root/.env" \
  -f "$root/repo/deploy/docker-compose.yml" up -d --build
APP_ENV_FILE="$root/.env" APP_DATA_DIR="$root/data" \
  docker compose --env-file "$root/.env" \
  -f "$root/repo/deploy/docker-compose.yml" exec app npm run user:create
```

Créer un deuxième utilisateur avec la même commande `exec`. Ajouter les
directives de `deploy/Caddyfile.reader.example` dans le bloc existant de
`budget.zedbot.fr`, avant son éventuel bloc de traitement par défaut.
Valider la configuration puis recharger Caddy selon son installation. Le
chemin public est `https://budget.zedbot.fr/reader/`. Le proxy retire le
préfixe avant de transmettre les requêtes à l'application.

Le cookie est limité au chemin `/reader`. Les applications sous un même
domaine partagent toutefois la même origine dans le navigateur. Réserver ce
montage à des applications de confiance. Un sous-domaine dédié offre une
isolation supplémentaire.

Pour mettre à jour le code, exécuter `git -C "$root/repo" pull --ff-only origin dev`,
puis relancer la commande Compose ci-dessus. Vérifier le conteneur avec
`docker compose ... ps` en utilisant les mêmes options et variables.

## Première installation

Prérequis sur le VPS : Bash, Docker avec Compose, Git, la commande `sqlite3`
et un outil SHA-256 (`sha256sum` ou `shasum`). Exécuter les scripts avec un
compte qui peut accéder aux dossiers et à Docker. Les exemples utilisent
`sudo` pour l'installation et la restauration.

```bash
cd /opt/actual-reader/repo
sudo install -d -m 700 /opt/actual-reader/deploy
sudo install -m 600 deploy/.env.example /opt/actual-reader/deploy/.env
sudoedit /opt/actual-reader/deploy/.env
sudo scripts/ops/deploy.sh
```

Renseigner les paramètres dans `deploy/.env` et générer un secret de session
avec `openssl rand -hex 32`. Les fichiers d'environnement ne sont pas
chargés comme scripts Shell. Une fois le service démarré, créer les deux
comptes :

`ACTUAL_ACCOUNT_IDS` est facultatif; s'il est renseigné, saisir les identifiants
de comptes Actual séparés par des virgules pour borner les comptes et les
transactions visibles dans l'application. `LLM_TIMEOUT_MS` règle le délai des
appels au modèle en millisecondes (défaut : 30000). Les lectures Actual sont
mises en cache cinq minutes. Les journaux de durée indiquent les temps de
lecture Actual, d'appel LLM et de requête sans données financières.

```bash
reader_env=/opt/actual-reader/deploy/.env
sudo APP_ENV_FILE="$reader_env" docker compose --env-file "$reader_env" \
  -f deploy/docker-compose.yml exec app npm run user:create
sudo APP_ENV_FILE="$reader_env" docker compose --env-file "$reader_env" \
  -f deploy/docker-compose.yml exec app npm run user:create
```

Renseigner `OPS_AUTH_NAME` et `OPS_AUTH_PASSWORD` avec un compte existant,
puis recréer le service avant la première mise à jour. Ces identifiants
servent à vérifier `/readyz` dans le conteneur. Ils sont conservés dans le
même fichier privé et n'apparaissent pas dans les arguments des commandes.

```bash
sudoedit "$reader_env"
sudo APP_ENV_FILE="$reader_env" docker compose --env-file "$reader_env" \
  -f deploy/docker-compose.yml up -d --no-build --force-recreate app
```

## Sauvegarde et restauration

`backup.sh` crée un instantané de `app.sqlite` avec `.backup`, vérifie
SQLite, puis publie l'archive et son empreinte SHA-256. Le cache Actual
est exclu car il peut être reconstruit. Les sept derniers jours sauvegardés
et quatre semaines sont conservés.

```bash
sudo scripts/ops/backup.sh
sudo scripts/ops/restore.sh --dry-run "$reader_archive"
sudo scripts/ops/restore.sh "$reader_archive"
```

Définir `reader_archive` avec le chemin affiché par la sauvegarde. La
restauration contrôle l'empreinte, le contenu de l'archive et SQLite avant
tout arrêt. Elle remplace ensuite la base sur le même système de fichiers
et vérifie `/healthz` après redémarrage. Le mode `--dry-run` ne change ni la
base ni le service.

Pour chiffrer les archives avec `age`, renseigner `BACKUP_AGE_RECIPIENT`.
Pour restaurer une archive chiffrée, configurer `BACKUP_AGE_IDENTITY_FILE`
avec le chemin de la clé privée (droits 600). Pour une copie hors VPS,
utiliser `backup.sh --export distant:chemin` avec `rclone` et un
destinataire `age`. Le script refuse tout export sans chiffrement.
`NTFY_URL` peut recevoir une alerte HTTPS générique en cas d'échec.

## Mise à jour et rollback

```bash
sudo scripts/ops/update.sh "$reader_version"
sudo scripts/ops/rollback.sh
```

Définir `reader_version` avec le tag Git cible. La mise à jour part d'un
service sain, conserve l'image précédente et vérifie la sauvegarde avant
de changer de version. Les migrations s'exécutent au démarrage depuis
`server/migrations/`. Si `/healthz` ou `/readyz` échoue, le rollback restaure
l'image et la base précédentes. Les mêmes contrôles s'appliquent au
rollback manuel. Les scripts sérialisent les opérations qui touchent à
la base ou au déploiement.

## Planification et surveillance

Le planificateur appelle quotidiennement `sync()` pour actualiser les données et le journal `sync_log`, même avec la synchronisation bancaire désactivée. `BANK_SYNC_ENABLED` vaut `false` par défaut. Après validation du consentement, le définir explicitement à `true` pour appeler `runBankSync`, puis `sync()`. Le journal conserve le statut, le nombre de nouveaux éléments et la durée, sans détail bancaire.

L'application lit également le solde d'un compte Actual avec `getAccountBalance` pour le calcul des apports. Cette méthode est en lecture seule et ne journalise aucun montant.

```bash
sudo install -m 644 deploy/actual-reader-backup.service /etc/systemd/system/
sudo install -m 644 deploy/actual-reader-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now actual-reader-backup.timer
sudo systemctl start actual-reader-backup.service
```

- `/healthz` est public et confirme que le processus répond.
- `/readyz` exige une session et renvoie la disponibilité SQLite, l'âge de la
  dernière synchronisation réussie en heures et les jours restants au
  consentement. Une synchronisation âgée de plus de 36 h est signalée dans
  l'application; le consentement est averti dans ses 14 derniers jours.
- Après saisie ou renouvellement du consentement par un administrateur,
  enregistrer sa date ISO avec `npm run consent:set -- YYYY-MM-DD` dans le
  conteneur app. La synchronisation planifiée est quotidienne; son déclenchement
  réel dépend de la validation humaine de l'accès bancaire.
- Pour renouveler le mot de passe Actual ou la clé LLM, changer la
  valeur côté fournisseur, remplacer la valeur dans `deploy/.env` et
  recréer le service. Pour les sessions, générer un nouveau secret
  puis recréer le service. Les sessions existantes seront invalidées.

## Vérification humaine

1. Effectuer le premier déploiement sur le VPS.
2. Tester une restauration complète dans un dossier de test.
3. Effectuer une mise à jour d'essai puis forcer un rollback.
4. Vérifier que le timer est actif et que la première sauvegarde est présente.
5. Valider le déclenchement d'une synchronisation bancaire réelle et le renouvellement du consentement.

À l'ouverture, l'application vérifie la dernière synchronisation bancaire réussie. Après 36 heures, elle la relance si `BANK_SYNC_ENABLED=true`. La date bancaire est enregistrée séparément de la synchronisation locale. En cas d'échec ou de désactivation, l'interface le signale.
