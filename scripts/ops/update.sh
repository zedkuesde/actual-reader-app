#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/ops/common.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"

[[ $# == 1 && $1 != -* ]] || die 'Usage : update.sh <tag>'
target=$1
require_commands git docker
require_env
require_ready_credentials
git check-ref-format "refs/tags/$target" || die 'Tag de version invalide.'
[[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || die 'Le dépôt contient des modifications locales.'
acquire_lock
trap release_lock EXIT
if ! wait_health || ! check_ready; then
  die 'Le service doit répondre à /healthz et /readyz avant la mise à jour.'
fi

container=$(compose ps -q app)
[[ -n "$container" ]] || die 'Le service à mettre à jour doit être démarré.'
previous_image=$(docker inspect --format '{{.Image}}' "$container")
previous_commit=$(git -C "$repo" rev-parse HEAD)
archive=$("$repo/scripts/ops/backup.sh")
"$repo/scripts/ops/restore.sh" --dry-run "$archive"
git -C "$repo" fetch --tags origin
commit=$(git -C "$repo" rev-parse --verify "refs/tags/$target^{commit}")

rollback_dir=$(rollback_path)
private_dir "$rollback_dir"
snapshot=$(mktemp -d "$rollback_dir/snapshot.XXXXXXXX")
name=app.tar.gz
if [[ "$archive" == *.age ]]; then name=$name.age; fi
cp -- "$archive" "$snapshot/$name"
cp -- "$archive.sha256" "$snapshot/$name.sha256"
printf '%s\n' "$previous_commit" "$previous_image" "$name" > "$snapshot/state"
printf '%s\n' "${snapshot##*/}" > "$snapshot/pointer"
docker image tag "$previous_image" actual-reader:rollback
mv -f -- "$snapshot/pointer" "$rollback_dir/current"

for old in "$rollback_dir"/snapshot.*; do
  [[ -d "$old" && ! -L "$old" && "$old" != "$snapshot" ]] || continue
  rm -f -- "$old/state" "$old/pointer" "$old/app.tar.gz" "$old/app.tar.gz.sha256" \
    "$old/app.tar.gz.age" "$old/app.tar.gz.age.sha256"
  rmdir -- "$old"
done

if ! git -C "$repo" checkout --detach "$commit" ||
   ! compose build app ||
   ! compose up -d --no-build --force-recreate app ||
   ! wait_health ||
   ! check_ready; then
  log 'La mise à jour a échoué. Retour à la version précédente.'
  if "$repo/scripts/ops/rollback.sh"; then
    die 'Mise à jour annulée. La version précédente est rétablie.'
  fi
  die 'Le rollback a échoué. La sauvegarde de mise à jour est conservée.'
fi
log 'Mise à jour terminée.'
