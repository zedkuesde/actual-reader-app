# Exploitation : deploiement, sauvegarde, mise a jour

## Disposition sur le VPS
```text
/opt/actual-reader/
  repo/            depot clone
  deploy/.env      secrets (chmod 600)
  data/            base SQLite et cache (volume monte sur /data)
  backups/         sauvegardes
```
Caddy : ajouter un bloc depuis deploy/Caddyfile.example vers le service de l'app, sur le reseau Docker interne. Seul Caddy publie 80 et 443.

## Scripts (scripts/ops/, bash, set -euo pipefail, verifies par shellcheck)
- deploy.sh : premiere installation. Verifie .env et les prerequis, construit l'image, demarre, attend /healthz.
- backup.sh : sauvegarde coherente de /data (commande .backup de SQLite, jamais une copie a chaud), archive datee, empreinte SHA-256, chiffrement age optionnel, retention 7 quotidiennes et 4 hebdomadaires, journal.
- restore.sh : arrete l'app, verifie l'empreinte, restaure, redemarre, controle /healthz. Option --dry-run. Fait d'abord une sauvegarde de l'etat courant.
- update.sh : sauvegarde, recupere la version cible (tag), construit, applique les migrations, redemarre, controle /healthz et /readyz. Si le controle echoue : appelle rollback.sh automatiquement.
- rollback.sh : revient a l'image precedente et restaure la sauvegarde de pre-mise a jour si une migration a eu lieu.

## Planification
Timer systemd (ou cron) quotidien pour backup.sh. Exemple fourni dans deploy/. Copie hors VPS optionnelle (rclone) pour au moins une sauvegarde chiffree.

## Migrations
Fichiers SQL versionnes dans server/migrations/, appliques au demarrage dans une transaction, avec sauvegarde prealable. Jamais de migration destructive sans etape de retour documentee.

## Surveillance
- /healthz : le processus repond.
- /readyz : base accessible et derniere synchronisation recente (moins de 36 h). Utilisable par un moniteur externe (par exemple Uptime Kuma).
- Alerte optionnelle par webhook (ntfy) en cas d'echec de sauvegarde ou de synchronisation.

## Verification humaine
1. Deploiement initial sur le VPS.
2. Restauration complete sur une machine ou un dossier de test.
3. Mise a jour d'essai puis rollback force.
4. Timer de sauvegarde actif, premiere sauvegarde presente.
