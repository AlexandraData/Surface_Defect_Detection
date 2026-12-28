#!/usr/bin/env bash
# Nightly database backup: pg_dump of the app database -> a private S3 bucket (postgres/surface-<time>.dump).
# Run by the systemd timer (deploy/systemd/surface-backup.timer). Old backups are deleted by the bucket's lifecycle
# rule (30 days), not by this script. See deploy/RUNBOOK.md for how to restore one (deploy/restore.sh).
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
use_region

current="$ROOT/current"
[[ -d "$current" ]] || die "no release is deployed yet ($current is missing)"
backup_bucket="$(grep -E "^BACKUP_BUCKET=" "$ROOT/env/.env" | cut -d"'" -f2)"
[[ -n "$backup_bucket" ]] || die "BACKUP_BUCKET is not in $ROOT/env/.env"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
key="postgres/surface-$stamp.dump"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

# "custom" format: compressed, and pg_restore can restore single tables from it.
compose_cmd "$current" exec -T db pg_dump -U surface -d surface --format=custom --no-owner > "$tmp"
size="$(wc -c < "$tmp" | tr -d ' ')"
# An empty or tiny file means pg_dump failed half way: never upload that as if it were a backup.
(( size > 2048 )) || die "the dump is only $size bytes: something is wrong, nothing was uploaded"

aws s3 cp "$tmp" "s3://$backup_bucket/$key" --sse AES256 --only-show-errors
log "backup done: s3://$backup_bucket/$key ($size bytes)"
