#!/usr/bin/env bash
# Print how much the app was used and what the AI features cost (counts only, no browser ids or IP hashes).
# Run on the server:  sudo bash /opt/surface/current/deploy/usage.sh
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

current="$ROOT/current"
[[ -d "$current" ]] || die "no release is deployed yet"
compose_cmd "$current" exec -T api python -m backend.usage_report
