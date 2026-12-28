#!/usr/bin/env bash
# apply-release.sh <tag>: starts release <tag> on this server, and goes back to the previous release if it does not
# come up healthy. Run by surface-deploy (do not run it by hand without a reason).
#
# Order: render the .env, log in to the registry, get the model weights (checked against a checksum), pull the
# images, start, wait until the API is healthy AND has loaded the model. Nothing running is touched before the
# weights and the images are in place.
#
# Rolling back goes back to the previous release's images. It does NOT undo database migrations: migrations are
# written to be additive, so the previous release still runs on the newer tables.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
use_region

TAG="${1:-}"
[[ "$TAG" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "usage: apply-release.sh <tag>"
REL="$ROOT/releases/$TAG"
[[ -f "$REL/compose.yaml" && -f "$REL/compose.prod.yaml" ]] || die "release $TAG is incomplete (compose files missing)"
WAIT_SECONDS="${DEPLOY_WAIT_SECONDS:-180}"
POLL_SECONDS="${DEPLOY_POLL_SECONDS:-3}"

mkdir -p "$ROOT/env" "$ROOT/models"
exec 9>"$ROOT/.deploy.lock"
flock -n 9 || die "another deploy is running on this server"

previous="$(cat "$ROOT/current_tag" 2>/dev/null || true)"
log "deploying $TAG (running now: ${previous:-nothing})"

registry="$(ecr_registry)"
bash "$REL/deploy/render-env.sh" --tag "$TAG" --registry "$registry" --out "$ROOT/env/.env"

log "logging in to $registry"
aws ecr get-login-password | docker login --username AWS --password-stdin "$registry" >/dev/null

# --- the model weights -------------------------------------------------------------------------------------
app_bucket="$(grep -E "^APP_BUCKET=" "$ROOT/env/.env" | cut -d"'" -f2)"
want="$(aws s3 cp "s3://$app_bucket/models/$MODEL_FILE.sha256" - --only-show-errors | cut -d' ' -f1)"
[[ "$want" =~ ^[0-9a-f]{64}$ ]] || die "the weights checksum file in s3://$app_bucket/models/ is missing or malformed (deploy/upload-model.sh puts it there)"
have=""
[[ -f "$ROOT/models/$MODEL_FILE" ]] && have="$(sha256sum "$ROOT/models/$MODEL_FILE" | cut -d' ' -f1)"
if [[ "$have" != "$want" ]]; then
  log "downloading the model weights"
  aws s3 cp "s3://$app_bucket/models/$MODEL_FILE" "$ROOT/models/$MODEL_FILE.new" --only-show-errors
  got="$(sha256sum "$ROOT/models/$MODEL_FILE.new" | cut -d' ' -f1)"
  if [[ "$got" != "$want" ]]; then
    rm -f "$ROOT/models/$MODEL_FILE.new"
    die "the downloaded weights do not match their checksum. Nothing was changed."
  fi
  mv -f "$ROOT/models/$MODEL_FILE.new" "$ROOT/models/$MODEL_FILE"
else
  log "model weights are up to date"
fi

# --- images, then start --------------------------------------------------------------------------------------
log "pulling images"
compose_cmd "$REL" pull --quiet api web db
log "starting release $TAG"
compose_cmd "$REL" up -d --no-build --remove-orphans

# The API is healthy when its own health check passes, the model is loaded, and the web container is running.
healthy() {
  local report
  [[ "$(compose_cmd "$REL" ps api --format '{{.Health}}')" == "healthy" ]] || return 1
  [[ "$(compose_cmd "$REL" ps web --format '{{.State}}')" == "running" ]] || return 1
  report="$(compose_cmd "$REL" exec -T api python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=5).read().decode())")" || return 1
  grep -q '"model_loaded":true' <<<"$report"
}

deadline=$((SECONDS + WAIT_SECONDS))
until healthy 2>/dev/null; do
  if (( SECONDS >= deadline )); then
    log "release $TAG did not become healthy in ${WAIT_SECONDS}s"
    compose_cmd "$REL" logs --tail 40 api web >&2 || true
    if [[ -n "$previous" && -d "$ROOT/releases/$previous" ]]; then
      log "going back to release $previous"
      bash "$ROOT/releases/$previous/deploy/render-env.sh" --tag "$previous" --registry "$registry" --out "$ROOT/env/.env"
      compose_cmd "$ROOT/releases/$previous" up -d --no-build --remove-orphans
      die "release $TAG failed; release $previous is running again"
    fi
    die "release $TAG failed and there is no earlier release to go back to"
  fi
  sleep "$POLL_SECONDS"
done

# --- success: remember it, tidy up -----------------------------------------------------------------------------
echo "$TAG" > "$ROOT/current_tag.new" && mv -f "$ROOT/current_tag.new" "$ROOT/current_tag"
if [[ -n "$previous" && "$previous" != "$TAG" ]]; then echo "$previous" > "$ROOT/previous_tag"; fi
ln -sfn "releases/$TAG" "$ROOT/current"
# keep the three newest release folders
find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' 2>/dev/null | sort -rn | tail -n +4 | cut -d' ' -f2- | while read -r old; do
  [[ "$(basename "$old")" == "$TAG" || "$(basename "$old")" == "$previous" ]] || rm -rf "$old"
done
docker image prune -af --filter "until=336h" >/dev/null 2>&1 || true
log "release $TAG is running and healthy"
