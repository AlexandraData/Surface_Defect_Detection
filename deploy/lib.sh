# Shared helpers for the server scripts. Source it:  source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
# Nothing here has side effects; it only defines names and functions.
# shellcheck disable=SC2034  # the variables are used by the scripts that source this file

ROOT="${SURFACE_ROOT:-/opt/surface}"   # where the app lives on the server (tests use another folder)
PROJECT="surface-defects"              # Docker Compose project name: keeps the same volumes in every release
SSM_PREFIX="/surface"                  # Parameter Store: /surface/<NAME> becomes <NAME> in the .env file
MODEL_FILE="yolo11s_best.pt"           # the weights file name (compose.yaml: MODEL_PATH=/models/yolo11s_best.pt)

log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# Scripts that call the aws CLI start with:  use_region   (so the CLI never has to guess the Region)
use_region() { AWS_DEFAULT_REGION="$(aws_region)"; export AWS_DEFAULT_REGION; }

# The AWS Region: from the environment (tests), else asked from the instance metadata service (IMDSv2).
aws_region() {
  if [[ -n "${AWS_REGION:-}" ]]; then printf '%s' "$AWS_REGION"; return; fi
  local token
  token="$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')" \
    || die "cannot read the Region from the instance metadata (set AWS_REGION)"
  curl -fsS -m 3 -H "X-aws-ec2-metadata-token: $token" http://169.254.169.254/latest/meta-data/placement/region
}

# The private container registry of this account in this Region.
ecr_registry() {
  local account
  account="$(aws sts get-caller-identity --query Account --output text)" || die "cannot ask AWS who I am (is the instance role attached?)"
  printf '%s.dkr.ecr.%s.amazonaws.com' "$account" "$(aws_region)"
}

# One parameter from Parameter Store (the instance role may read /surface/* only).
ssm_value() {
  aws ssm get-parameter --name "$SSM_PREFIX/$1" --with-decryption --query Parameter.Value --output text
}

# docker compose for one release folder. Usage:  compose_cmd <release-dir> <compose args...>
compose_cmd() {
  local rel="$1"; shift
  docker compose -p "$PROJECT" --env-file "$ROOT/env/.env" -f "$rel/compose.yaml" -f "$rel/compose.prod.yaml" "$@"
}
