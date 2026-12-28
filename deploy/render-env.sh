#!/usr/bin/env bash
# Writes the .env file the containers are started with, from Parameter Store (/surface/*) plus the release tag.
# No secret is ever in the repository, in an image or in a script: only in Parameter Store and in this one file,
# which only root can read.
#
#   render-env.sh --tag <release-tag> --registry <ecr-registry> --out <file>
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
use_region

# The only parameter names that become variables. Anything else under /surface/ is ignored with a warning.
ALLOWED=" POSTGRES_PASSWORD IP_HASH_SALT ANTHROPIC_API_KEY SITE_ADDRESS DAILY_BUDGET_USD CLAUDE_MODEL RETENTION_DAYS USAGE_RETENTION_DAYS APP_BUCKET BACKUP_BUCKET "
REQUIRED="POSTGRES_PASSWORD IP_HASH_SALT SITE_ADDRESS APP_BUCKET BACKUP_BUCKET"

tag="" registry="" out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --tag) tag="${2:-}"; shift 2 ;;
    --registry) registry="${2:-}"; shift 2 ;;
    --out) out="${2:-}"; shift 2 ;;
    *) die "unknown argument: $1" ;;
  esac
done
[[ "$tag" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "--tag is missing or has odd characters"
[[ "$registry" =~ ^[0-9]{12}\.dkr\.ecr\.[a-z0-9-]+\.amazonaws\.com$ || "$registry" =~ ^[a-z0-9.:-]+$ ]] || die "--registry looks wrong: $registry"
[[ -n "$out" ]] || die "--out is missing"

umask 077
tmp="$(mktemp "${out}.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
declare -A seen=()

# One line per parameter: <name><TAB><value>
params="$(aws ssm get-parameters-by-path --path "$SSM_PREFIX/" --with-decryption --query 'Parameters[].[Name,Value]' --output text)" \
  || die "cannot read Parameter Store (is the instance role attached, and does it allow /surface/*?)"

while IFS=$'\t' read -r name value; do
  [[ -n "$name" ]] || continue
  key="${name##*/}"
  if [[ "$ALLOWED" != *" $key "* ]]; then
    log "ignoring unknown parameter: $key"
    continue
  fi
  # Letters, digits and . _ : / @ + = , - only. That rules out spaces, quotes, $, backticks and line breaks,
  # so a value can never turn into a second variable or a command.
  [[ "$value" =~ ^[A-Za-z0-9._:/@+=,-]{1,512}$ ]] || die "the value of $key has characters that are not allowed (or is empty)"
  printf "%s='%s'\n" "$key" "$value" >> "$tmp"
  seen[$key]=1
done <<< "$params"

for key in $REQUIRED; do
  [[ -n "${seen[$key]:-}" ]] || die "parameter $SSM_PREFIX/$key is missing"
done
[[ -n "${seen[ANTHROPIC_API_KEY]:-}" ]] || log "warning: $SSM_PREFIX/ANTHROPIC_API_KEY is not set: the AI summary and chat will say so"

# Not secrets: where things are, and which images to run.
{
  printf "HTTP_PORT='80'\nHTTPS_PORT='443'\n"
  printf "MODELS_DIR='%s'\n" "$ROOT/models"
  printf "API_IMAGE='%s/surface-api:%s'\n" "$registry" "$tag"
  printf "WEB_IMAGE='%s/surface-web:%s'\n" "$registry" "$tag"
} >> "$tmp"

chmod 600 "$tmp"
mv -f "$tmp" "$out"
trap - EXIT
log "wrote $out (release $tag)"
