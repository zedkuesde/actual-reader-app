#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/ops/common.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"

[[ $# == 0 ]] || die 'Usage : deploy.sh'
require_commands docker sqlite3
require_env
session_secret=$(setting SESSION_SECRET)
[[ "$session_secret" =~ ^[a-fA-F0-9]{64}$ ]] || die 'SESSION_SECRET doit être généré avec openssl rand -hex 32.'
unset session_secret
acquire_lock
trap release_lock EXIT

docker compose version >/dev/null
network=$(setting CADDY_NETWORK)
docker network inspect "${network:-caddy_net}" >/dev/null 2>&1 ||
  die 'Le réseau Docker externe de Caddy est introuvable.'
private_dir "$ops_data"
if [[ $(file_owner "$ops_data") != 1000:1000 ]]; then
  [[ $(id -u) == 0 ]] || die 'Préparez le dossier de données pour le propriétaire 1000:1000.'
  chown 1000:1000 "$ops_data"
fi
compose config --quiet
compose up -d --build app
wait_health || die 'Le service ne répond pas sur /healthz.'
log 'Déploiement terminé.'
