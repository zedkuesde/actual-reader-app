#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/ops/common.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"

export_to=
case $# in
  0) ;;
  2) [[ $1 == --export && -n $2 && $2 != -* ]] || die 'Usage : backup.sh [--export distant:chemin]'
     export_to=$2 ;;
  *) die 'Usage : backup.sh [--export distant:chemin]' ;;
esac
require_commands sqlite3 tar
require_env
recipient=$(setting BACKUP_AGE_RECIPIENT)
if [[ -n "$export_to" ]]; then
  [[ -n "$recipient" ]] || die "L'export exige un destinataire age."
  require_commands rclone
fi
if [[ -n "$recipient" ]]; then require_commands age; fi

stage=
pending=
cleanup() {
  local result=$?
  if [[ -n "$stage" ]]; then
    rm -f -- "$stage/app.sqlite" "$stage/snapshot.tar.gz" "$stage/snapshot.tar.gz.age" || true
    rmdir -- "$stage" || true
  fi
  if [[ -n "$pending" ]]; then rm -f -- "$pending" "$pending.sha256" || true; fi
  release_lock
  if ((result != 0)); then notify_backup_failure; fi
}
trap cleanup EXIT
acquire_lock
database=$(database_path)
[[ -f "$database" && ! -L "$database" ]] || die 'Base SQLite introuvable.'
private_dir "$ops_backups"
daily="$ops_backups/daily"
weekly="$ops_backups/weekly"
private_dir "$daily"
private_dir "$weekly"
stage=$(mktemp -d "$ops_backups/.backup.XXXXXXXX")

(cd -- "$stage" && sqlite3 -batch -bail "$database" '.timeout 5000' '.backup app.sqlite')
sqlite_ok "$stage/app.sqlite" || die 'Le contrôle SQLite de la sauvegarde a échoué.'
tar -czf "$stage/snapshot.tar.gz" -C "$stage" app.sqlite
snapshot="$stage/snapshot.tar.gz"
extension=tar.gz
if [[ -n "$recipient" ]]; then
  age --recipient "$recipient" --output "$snapshot.age" "$snapshot"
  snapshot="$snapshot.age"
  extension=tar.gz.age
fi

publish() {
  local destination=$1
  pending=$(mktemp "${destination%/*}/.publish.XXXXXXXX")
  cp -- "$snapshot" "$pending"
  checksum "$pending" > "$pending.sha256"
  mv -f -- "$pending" "$destination"
  mv -f -- "$pending.sha256" "$destination.sha256"
  pending=''
}

prune() {
  local directory=$1 width=$2 limit=$3 current=$4 i file period last='' keep=1 current_period
  current_period=${current##*/actual-reader-}
  current_period=${current_period:0:width}
  local files=("$directory"/actual-reader-*.tar.gz "$directory"/actual-reader-*.tar.gz.age)
  local ordered=()
  while IFS= read -r file; do ordered+=("$file"); done < <(printf '%s\n' "${files[@]}" | LC_ALL=C sort -r)
  for ((i=0; i<${#ordered[@]}; i++)); do
    file=${ordered[i]}
    [[ -f "$file" && ! -L "$file" && "$file" != "$current" ]] || continue
    period=${file##*/actual-reader-}
    period=${period:0:width}
    if [[ "$period" == "$current_period" || "$period" == "$last" ]] || ((keep >= limit)); then
      rm -f -- "$file" "$file.sha256"
    else
      last=$period
      ((++keep))
    fi
  done
}

stamp=$(date -u '+%Y-%m-%dT%H%M%SZ')
week=$(date -u '+%G-W%V')
archive="$daily/actual-reader-$stamp-${stage##*.}.$extension"
weekly_archive="$weekly/actual-reader-$week.$extension"
publish "$archive"
publish "$weekly_archive"
prune "$daily" 10 7 "$archive"
prune "$weekly" 8 4 "$weekly_archive"

if [[ -n "$export_to" ]]; then
  rclone copy -- "$archive" "$export_to"
  rclone copy -- "$archive.sha256" "$export_to"
fi
log 'Sauvegarde SQLite terminée.'
printf '%s\n' "$archive"
