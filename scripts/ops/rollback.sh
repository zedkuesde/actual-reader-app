#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/ops/common.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"

[[ $# == 0 ]] || die 'Usage : rollback.sh'
require_commands git docker
require_env
require_ready_credentials
acquire_lock
trap release_lock EXIT
rollback_dir=$(rollback_path)

[[ -f "$rollback_dir/current" && ! -L "$rollback_dir/current" ]] || die 'Aucune mise à jour à annuler.'
read -r current < "$rollback_dir/current"
[[ "$current" =~ ^snapshot\.[A-Za-z0-9]+$ ]] || die 'État du rollback invalide.'
snapshot="$rollback_dir/$current"
[[ -d "$snapshot" && ! -L "$snapshot" && -f "$snapshot/state" && ! -L "$snapshot/state" ]] ||
  die 'Sauvegarde de mise à jour introuvable.'
{
  read -r commit
  read -r image
  read -r name
} < "$snapshot/state"
[[ "$commit" =~ ^[a-f0-9]{40,64}$ && "$image" =~ ^sha256:[a-f0-9]{64}$ ]] ||
  die 'Version de rollback invalide.'
[[ "$name" == app.tar.gz || "$name" == app.tar.gz.age ]] || die 'Nom de sauvegarde invalide.'

archive="$snapshot/$name"
"$repo/scripts/ops/restore.sh" --dry-run "$archive"
docker image inspect "$image" >/dev/null
[[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || die 'Le dépôt contient des modifications locales.'
git -C "$repo" checkout --detach "$commit"
image_name=$(setting APP_IMAGE)
docker image tag "$image" "${image_name:-actual-reader:local}"
"$repo/scripts/ops/restore.sh" "$archive"
check_ready || die 'La restauration a abouti, mais /readyz ne répond pas comme attendu.'
log 'Rollback terminé.'
