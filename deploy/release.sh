#!/usr/bin/env bash
# Run on YOUR PC (Git Bash), from the repository, to publish a release:
#   bash deploy/release.sh
# It builds the two images for the server, pushes them to ECR, and uploads a small "bundle" (compose files and
# deploy scripts) to S3. Then, on the server (Session Manager):   sudo surface-deploy <the tag it prints>
#
# Safety rules: only the exact commit that is on GitHub's main (the one CI has tested), with nothing uncommitted.
#   RELEASE_DRY_RUN=1 bash deploy/release.sh   shows what it would do and changes nothing
set -euo pipefail

PROFILE="${AWS_PROFILE_NAME:-surface-defects}"   # never the "default" profile: that one may be another account
REGION="${AWS_REGION_NAME:-eu-north-1}"
DRY="${RELEASE_DRY_RUN:-0}"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*" >&2; }
run() { if [[ "$DRY" == "1" ]]; then printf '  [dry run] %s\n' "$*" >&2; else "$@"; fi; }

cd "$(git rev-parse --show-toplevel)"
for tool in git docker aws tar sha256sum; do command -v "$tool" >/dev/null 2>&1 || die "$tool is not installed or not on the PATH"; done

branch="$(git branch --show-current)"
[[ "$branch" == "main" ]] || die "you are on '$branch'. Releases are made from main."
[[ -z "$(git status --porcelain)" ]] || die "there are uncommitted changes. Commit them (through a pull request) first."
git fetch --quiet origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || die "your main is not the same as GitHub's main. Run: git pull"

TAG="$(git rev-parse --short=12 HEAD)"
export AWS_PROFILE="$PROFILE" AWS_DEFAULT_REGION="$REGION"
account="$(aws sts get-caller-identity --query Account --output text)" || die "cannot sign in with the AWS profile '$PROFILE' (see deploy/RUNBOOK.md, step 6)"
registry="$account.dkr.ecr.$REGION.amazonaws.com"
app_bucket="$(MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /surface/APP_BUCKET --query Parameter.Value --output text)" || die "cannot read /surface/APP_BUCKET (Parameter Store, step 7 of the runbook)"
say "release $TAG  ->  $registry  and  s3://$app_bucket/releases/"

api="$registry/surface-api:$TAG"
web="$registry/surface-web:$TAG"
run docker build --platform linux/amd64 -f Dockerfile -t "$api" .
run docker build --platform linux/amd64 -f Dockerfile.web -t "$web" .

say "logging in to ECR and pushing"
if [[ "$DRY" == "1" ]]; then say "  [dry run] aws ecr get-login-password | docker login ..."; else
  aws ecr get-login-password | docker login --username AWS --password-stdin "$registry" >/dev/null
fi
run docker push "$api"
run docker push "$web"

say "building the bundle"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
bundle="$work/bundle-$TAG.tgz"
# --mode: Windows has no "executable" flag, so give the files sensible permissions here.
tar -czf "$bundle" --exclude='deploy/tests' --exclude='deploy/RUNBOOK.md' --mode='u+rwX,go+rX' compose.yaml compose.prod.yaml deploy
( cd "$work" && sha256sum "bundle-$TAG.tgz" > "bundle-$TAG.tgz.sha256" )
run aws s3 cp "$bundle" "s3://$app_bucket/releases/bundle-$TAG.tgz" --only-show-errors
run aws s3 cp "$work/bundle-$TAG.tgz.sha256" "s3://$app_bucket/releases/bundle-$TAG.tgz.sha256" --only-show-errors

say ""
say "Done. On the server (Session Manager):"
say "    sudo surface-deploy $TAG"
