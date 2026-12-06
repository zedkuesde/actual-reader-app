#!/usr/bin/env bash
set -euo pipefail

scratch=$(mktemp -d)
scratch=$(cd "$scratch" && pwd -P)
export OPS_ROOT="$scratch"
export OPS_ENV_FILE="$scratch/fixture.env"
export OPS_COMPOSE_FILE="$scratch/compose.yml"
export OPS_DATA_DIR="$scratch/data"
export OPS_BACKUP_DIR="$scratch/backups"
COMPOSE_PROJECT_NAME="actualreaderops$(printf '%s' "${scratch##*.}" | tr '[:upper:]' '[:lower:]')"
export COMPOSE_PROJECT_NAME
export OPS_TEST_IMAGE=${OPS_TEST_IMAGE:-actual-reader:ops-test}
OPS_TEST_USER="$(id -u):$(id -g)"
export OPS_TEST_USER
export NTFY_URL='' BACKUP_AGE_RECIPIENT='' BACKUP_AGE_IDENTITY_FILE=''

# shellcheck source=scripts/ops/common.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
database=$(database_path)
require_commands docker sqlite3 openssl
cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf -- "${scratch:?}"
}
trap cleanup EXIT

private_dir "$ops_data"
(
  printf 'DEMO=true\nSESSION_SECRET=%s\n' "$(openssl rand -hex 32)"
  printf 'OPS_AUTH_NAME=compte-ops-fictif\nOPS_AUTH_PASSWORD=%s %s\n' 'Phrase fictive' 'du test ops'
) > "$ops_env"
cat > "$ops_compose_file" <<'YAML'
services:
  app:
    image: ${OPS_TEST_IMAGE:?}
    user: "${OPS_TEST_USER:?}"
    env_file: ${APP_ENV_FILE:?}
    environment:
      DATA_DIR: /data
    volumes:
      - ${APP_DATA_DIR:?}:/data
    read_only: true
    tmpfs:
      - /tmp
    networks:
      - internal
networks:
  internal:
    internal: true
YAML

if ! docker image inspect "$OPS_TEST_IMAGE" >/dev/null 2>&1; then
  docker build --tag "$OPS_TEST_IMAGE" "$repo"
fi
compose up -d --no-build app
wait_health || die 'Le conteneur de test ne démarre pas.'
compose exec -T app node --input-type=module -e '
  import {openAppDatabase} from "./dist/server/src/cards/card-routes.js";
  import {createUser} from "./dist/server/src/auth/auth.js";
  const db = openAppDatabase("/data/app.sqlite");
  try { await createUser(db, process.env.OPS_AUTH_NAME, process.env.OPS_AUTH_PASSWORD); }
  finally { db.close(); }
'
check_ready || die 'La vérification interne authentifiée de /readyz a échoué.'

sqlite3 -batch -bail "$database" \
  "CREATE TABLE ops_fixture (id INTEGER PRIMARY KEY, label TEXT); INSERT INTO ops_fixture VALUES (1, 'fictif');"
expected_dump=$(sqlite3 -batch -bail "$database" .dump)
if "$repo/scripts/ops/backup.sh" --export 'fictif:interdit'; then
  die 'Un export non chiffré a été accepté.'
fi
archive=$("$repo/scripts/ops/backup.sh")
[[ $(file_mode "$archive") == 600 && $(file_mode "$archive.sha256") == 600 ]] ||
  die 'La sauvegarde doit être privée.'

sqlite3 -batch -bail "$database" "UPDATE ops_fixture SET label = 'autre valeur fictive';"
changed_dump=$(sqlite3 -batch -bail "$database" .dump)
container=$(compose ps -q app)
"$repo/scripts/ops/restore.sh" --dry-run "$archive"
[[ $(sqlite3 -batch -bail "$database" .dump) == "$changed_dump" && $(compose ps -q app) == "$container" ]] ||
  die 'Le contrôle sans restauration a modifié le service ou la base.'

cp -- "$archive" "$scratch/corrompue.tar.gz"
cp -- "$archive.sha256" "$scratch/corrompue.tar.gz.sha256"
printf 'octet invalide' >> "$scratch/corrompue.tar.gz"
if "$repo/scripts/ops/restore.sh" --dry-run "$scratch/corrompue.tar.gz"; then
  die 'Une sauvegarde corrompue a été acceptée.'
fi

"$repo/scripts/ops/restore.sh" "$archive"
[[ $(sqlite3 -batch -bail "$database" .dump) == "$expected_dump" ]] ||
  die 'La base restaurée ne correspond pas à la sauvegarde.'
log "Sauvegarde et restauration à l'identique validées."
