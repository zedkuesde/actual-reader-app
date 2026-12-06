#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/ops/common.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"

dry_run=false
if [[ ${1:-} == --dry-run ]]; then dry_run=true; shift; fi
[[ $# == 1 ]] || die 'Usage : restore.sh [--dry-run] <archive>'
archive=$1
[[ -f "$archive" && ! -L "$archive" && -f "$archive.sha256" && ! -L "$archive.sha256" ]] ||
  die 'Archive ou empreinte SHA-256 introuvable.'
require_commands sqlite3 tar
require_env

stage=$(mktemp -d)
replacement=
cleanup() {
  rm -f -- "$stage/archive" "$stage/snapshot.tar.gz" "$stage/app.sqlite" || true
  rmdir -- "$stage" || true
  if [[ -n "$replacement" ]]; then rm -f -- "$replacement" || true; fi
  release_lock
}
trap cleanup EXIT

read -r expected < "$archive.sha256"
cp -- "$archive" "$stage/archive"
[[ "$expected" =~ ^[0-9a-f]{64}$ && $(checksum "$stage/archive") == "$expected" ]] ||
  die 'Empreinte de sauvegarde invalide.'

snapshot="$stage/archive"
if [[ "$archive" == *.age ]]; then
  require_commands age
  identity=$(setting BACKUP_AGE_IDENTITY_FILE)
  [[ -f "$identity" && ! -L "$identity" && $(file_mode "$identity") == 600 ]] ||
    die 'Clé age introuvable ou droits différents de 600.'
  snapshot="$stage/snapshot.tar.gz"
  age --decrypt --identity "$identity" --output "$snapshot" "$stage/archive"
fi

[[ $(tar -tzf "$snapshot") == app.sqlite ]] || die 'Contenu inattendu dans la sauvegarde.'
archive_detail=$(tar -tvzf "$snapshot")
[[ "$archive_detail" == -* ]] || die "L'archive doit contenir un fichier SQLite ordinaire."
tar -xOzf "$snapshot" app.sqlite > "$stage/app.sqlite"
sqlite_ok "$stage/app.sqlite" || die 'Le contrôle SQLite de la sauvegarde a échoué.'
if $dry_run; then
  log 'Archive valide. Aucune restauration effectuée.'
  exit 0
fi

require_commands docker
acquire_lock
database=$(database_path)
[[ -d "$ops_data" && ! -L "$ops_data" ]] || die 'Dossier de données introuvable.'
[[ ! -L "$database" ]] || die 'Le fichier de base est un lien symbolique.'
replacement=$(mktemp "$ops_data/.restore.XXXXXXXX")
cp -- "$stage/app.sqlite" "$replacement"
owner=$(file_owner "$ops_data")
if [[ -f "$database" ]]; then owner=$(file_owner "$database"); fi
if [[ $(file_owner "$replacement") != "$owner" ]]; then chown "$owner" "$replacement"; fi

compose stop app
rm -f -- "$database-wal" "$database-shm" "$database-journal"
mv -f -- "$replacement" "$database"
replacement=
compose up -d --no-build --force-recreate app
wait_health || die 'La base est restaurée mais le service ne répond pas.'
log 'Restauration terminée.'
