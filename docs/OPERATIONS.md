# Exploitation : deploiement, sauvegarde, mise a jour

## Disposition sur le VPS
```text
/opt/actual-reader/
  repo/            depot clone
  deploy/.env      secrets (chmod 600), copie de repo/deploy/.env.example
  data/            base SQLite et cache (volume monte sur /data)
  backups/         sauvegardes
```
Caddy : ajouter un bloc depuis deploy/Caddyfile.example vers le service de l'app, sur le reseau Docker externe caddy_net (a faire correspondre au reseau reel de ton Caddy). Seul Caddy publie 80 et 443.

## Scripts (scripts/ops/, bash, set -euo pipefail, verifies par shellcheck)
- deploy.sh : premiere installation. Verifie .env et les prerequis, construit l'image, demarre, attend /healthz.
- backup.sh : sauvegarde coherente de /data (commande .backup de SQLite, jamais une copie a chaud), archive datee, empreinte SHA-256, chiffrement age si BACKUP_AGE_RECIPIENT est defini (obligatoire pour toute copie hors VPS), retention 7 quotidiennes et 4 hebdomadaires, journal.
- restore.sh : arrete l'app, verifie l'empreinte, restaure, redemarre, controle /healthz. Option --dry-run.
- update.sh : sauvegarde, recupere la version cible (tag), construit, redemarre (les migrations s'appliquent au demarrage), controle /healthz et /readyz. Si le controle echoue : appelle rollback.sh.
- rollback.sh : revient a l'image precedente et restaure la sauvegarde de pre-mise a jour.

## Planification
Timer systemd quotidien pour backup.sh : deploy/actual-reader-backup.service et deploy/actual-reader-backup.timer (a copier dans /etc/systemd/system puis systemctl enable --now actual-reader-backup.timer). Copie hors VPS optionnelle (rclone), chiffree.

## Migrations
Fichiers SQL versionnes dans server/migrations/, appliques au demarrage dans une transaction. La sauvegarde de securite est faite par update.sh, pas a chaque demarrage.

## Surveillance
- /healthz : le processus repond.
- /readyz : base accessible et derniere synchronisation recente (moins de 36 h). Utilisable par un moniteur externe (par exemple Uptime Kuma).
- Alerte optionnelle par webhook (NTFY_URL) en cas d'echec de sauvegarde ou de synchronisation.

## Verification humaine
1. Deploiement initial sur le VPS.
2. Restauration complete dans un dossier de test.
3. Mise a jour d'essai puis rollback force.
4. Timer de sauvegarde actif, premiere sauvegarde presente.
