#!/usr/bin/env bash
set -euo pipefail
umask 077

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
absolute_path() {
  case "$1" in
    /*) printf '%s' "$1" ;;
    *) printf '%s/%s' "$(pwd -P)" "$1" ;;
  esac
}
ops_root=$(absolute_path "${OPS_ROOT:-"$(dirname -- "$repo")"}")
ops_env=$(absolute_path "${OPS_ENV_FILE:-"$ops_root/deploy/.env"}")
ops_data=$(absolute_path "${OPS_DATA_DIR:-"$ops_root/data"}")
ops_backups=$(absolute_path "${OPS_BACKUP_DIR:-"$ops_root/backups"}")
ops_compose_file=$(absolute_path "${OPS_COMPOSE_FILE:-"$repo/deploy/docker-compose.yml"}")
ops_lock="$ops_root/.ops-lock"
database_path() { printf '%s/app.sqlite' "$ops_data"; }
rollback_path() { printf '%s/rollback' "$ops_backups"; }

log() { printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >&2; }
die() { log "$*"; exit 1; }

require_commands() {
  local command_name
  for command_name in "$@"; do
    command -v "$command_name" >/dev/null || die "Commande requise : $command_name."
  done
}

file_mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }
file_owner() { stat -c '%u:%g' "$1" 2>/dev/null || stat -f '%u:%g' "$1"; }

private_dir() {
  mkdir -p -- "$1"
  [[ ! -L "$1" && $(file_mode "$1") == 700 ]] || die "Le dossier $1 doit avoir les droits 700."
}

setting() {
  local key=$1 value line
  if value=$(printenv "$key"); then printf '%s' "$value"; return; fi
  if [[ ! -f "$ops_env" ]]; then return; fi
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" == "$key="* ]] || continue
    value=${line#*=}
    value=${value%$'\r'}
    case "$value" in
      \"*\") value=${value:1:${#value}-2} ;;
      \'*\') value=${value:1:${#value}-2} ;;
    esac
    printf '%s' "$value"
    return
  done < "$ops_env"
}

require_env() {
  [[ -f "$ops_env" && ! -L "$ops_env" ]] || die "Fichier d'environnement introuvable : $ops_env."
  [[ $(file_mode "$ops_env") == 600 ]] || die "Le fichier d'environnement doit avoir les droits 600."
}

compose() {
  APP_ENV_FILE="$ops_env" APP_DATA_DIR="$ops_data" \
    docker compose --env-file "$ops_env" -f "$ops_compose_file" "$@"
}

acquire_lock() {
  if [[ -n ${OPS_LOCK_OWNER:-} && -f "$ops_lock/owner" ]] &&
    [[ $(< "$ops_lock/owner") == "$OPS_LOCK_OWNER" ]]; then return; fi
  mkdir -- "$ops_lock" || die "Une autre opération est en cours."
  export OPS_LOCK_OWNER=$$
  printf '%s\n' "$OPS_LOCK_OWNER" > "$ops_lock/owner"
}

release_lock() {
  if [[ ${OPS_LOCK_OWNER:-} == "$$" ]]; then
    rm -f -- "$ops_lock/owner"
    rmdir -- "$ops_lock"
  fi
}

checksum() {
  if command -v sha256sum >/dev/null; then sha256sum < "$1"; else shasum -a 256 < "$1"; fi | cut -d ' ' -f 1
}

sqlite_ok() {
  local check
  check=$(sqlite3 -readonly -batch -bail "$1" 'PRAGMA quick_check;') && [[ "$check" == ok ]]
}

wait_health() {
  local attempt
  for ((attempt=0; attempt<20; attempt++)); do
    if compose exec -T app wget -qO- http://127.0.0.1:3000/healthz >/dev/null 2>&1; then return; fi
    sleep 1
  done
  return 1
}

require_ready_credentials() {
  [[ -n $(setting OPS_AUTH_NAME) && -n $(setting OPS_AUTH_PASSWORD) ]] ||
    die "Renseignez OPS_AUTH_NAME et OPS_AUTH_PASSWORD dans le fichier d'environnement."
}

check_ready() {
  compose exec -T app node --input-type=module -e '
    const root = "http://127.0.0.1:3000";
    const call = (path, options) => fetch(root + path, { ...options, signal: AbortSignal.timeout(3000) });
    const login = await call("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({name: process.env.OPS_AUTH_NAME, password: process.env.OPS_AUTH_PASSWORD})
    });
    if (!login.ok) process.exit(1);
    const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
    const { csrfToken } = await login.json();
    if (!cookie || typeof csrfToken !== "string") process.exit(1);
    let ready = false;
    try {
      for (let attempt = 0; attempt < 10; attempt++) {
        const response = await call("/readyz", { headers: { cookie } });
        if (response.ok && (await response.json()).db === true) { ready = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    } finally {
      await call("/api/auth/logout", { method: "POST", headers: { cookie, "x-csrf-token": csrfToken } });
    }
    process.exitCode = ready ? 0 : 1;
  ' >/dev/null 2>&1
}

notify_backup_failure() {
  local endpoint
  endpoint=$(setting NTFY_URL)
  if [[ "$endpoint" == https://* ]] && command -v curl >/dev/null; then
    curl --fail --silent --max-time 5 --data-binary 'Échec de la sauvegarde Actual Reader.' "$endpoint" >/dev/null 2>&1 || true
  fi
}
