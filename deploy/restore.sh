#!/usr/bin/env bash
# Restore a backup made by backup.sh.
#
#   restore.sh check [key]                       Restores into a TEMPORARY database, compares the table sizes with the
#                                                live one, and deletes the temporary one. Safe. Use it to prove a backup works.
#   restore.sh replace <key> --i-understand-this-overwrites-live-data
#                                                Stops the app, REPLACES the live database with the backup, starts the app.
#
# [key] is e.g. postgres/surface-20261201T031500Z.dump ; for "check" the newest backup is used when it is left out.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
use_region

mode="${1:-}"; key="${2:-}"
current="$ROOT/current"
[[ -d "$current" ]] || die "no release is deployed yet"
backup_bucket="$(grep -E "^BACKUP_BUCKET=" "$ROOT/env/.env" | cut -d"'" -f2)"
dbexec() { compose_cmd "$current" exec -T db "$@"; }
psql_q() { dbexec psql -U surface -d "$1" -tAc "$2"; }

if [[ -z "$key" ]]; then
  key="$(aws s3api list-objects-v2 --bucket "$backup_bucket" --prefix postgres/ --query 'sort_by(Contents,&LastModified)[-1].Key' --output text)"
  [[ -n "$key" && "$key" != "None" ]] || die "there are no backups in s3://$backup_bucket/postgres/"
fi
[[ "$key" =~ ^postgres/surface-[0-9TZ]+\.dump$ ]] || die "odd backup name: $key"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
log "downloading s3://$backup_bucket/$key"
aws s3 cp "s3://$backup_bucket/$key" "$tmp" --only-show-errors

TABLES="analyses detections conversations messages usage_events"
counts() { for t in $TABLES; do printf '%s=%s ' "$t" "$(psql_q "$1" "select count(*) from $t")"; done; echo; }

case "$mode" in
  check)
    psql_q postgres "DROP DATABASE IF EXISTS restore_check" >/dev/null
    psql_q postgres "CREATE DATABASE restore_check" >/dev/null
    trap 'psql_q postgres "DROP DATABASE IF EXISTS restore_check" >/dev/null 2>&1 || true; rm -f "$tmp"' EXIT
    dbexec pg_restore -U surface -d restore_check --no-owner < "$tmp"
    log "restored:  $(counts restore_check)"
    log "live now:  $(counts surface)"
    for t in $TABLES; do
      [[ "$(psql_q restore_check "select count(*) from $t")" =~ ^[0-9]+$ ]] || die "table $t is missing in the restored copy"
    done
    log "OK: the backup $key restores, and has all five tables."
    ;;
  replace)
    [[ "${3:-}" == "--i-understand-this-overwrites-live-data" ]] || die "refusing: add --i-understand-this-overwrites-live-data to replace the live database"
    [[ -n "${2:-}" ]] || die "replace needs the backup key"
    log "stopping the app"
    compose_cmd "$current" stop api web
    psql_q postgres "DROP DATABASE surface WITH (FORCE)" >/dev/null
    psql_q postgres "CREATE DATABASE surface OWNER surface" >/dev/null
    dbexec pg_restore -U surface -d surface --no-owner < "$tmp"
    log "restored: $(counts surface)"
    compose_cmd "$current" start api web
    log "the app is starting again; check https://<your domain>/api/health"
    ;;
  *) die "usage: restore.sh check [key]   |   restore.sh replace <key> --i-understand-this-overwrites-live-data" ;;
esac
