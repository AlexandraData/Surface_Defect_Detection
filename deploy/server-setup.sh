#!/usr/bin/env bash
# One-time setup of a fresh Amazon Linux 2023 server (x86_64). Run it once, as root, from the unpacked release bundle:
#   sudo bash deploy/server-setup.sh            do it
#   sudo bash deploy/server-setup.sh --dry-run  only print what it would do
# It is safe to run again: every step checks first.
set -euo pipefail

DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${SURFACE_ROOT:-/opt/surface}"
OS_RELEASE="${OS_RELEASE_FILE:-/etc/os-release}"
ARCH="${ARCH_OVERRIDE:-$(uname -m)}"

# Docker Compose is not in Amazon Linux's package repository: a pinned release, checked against its published SHA-256.
# This is the version the deploy scripts are tested with. Change both lines together, after testing.
COMPOSE_VERSION="v2.39.4"
COMPOSE_SHA256="7af95166a730b87e172d4fc9aefea8725d3c6c7327d59149267b452114ddb7d4"
COMPOSE_DIR="/usr/local/lib/docker/cli-plugins"
SWAP_FILE="/swapfile"
SWAP_MB=2048

log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
run() { if (( DRY )); then printf '  [dry run] %s\n' "$*" >&2; else "$@"; fi; }

(( DRY )) || [[ "$(id -u)" -eq 0 ]] || die "run it with sudo"
# shellcheck disable=SC1090
. "$OS_RELEASE"
[[ "${ID:-}" == "amzn" && "${VERSION_ID:-}" == "2023" ]] || die "this script is for Amazon Linux 2023 (found: ${PRETTY_NAME:-unknown})"
[[ "$ARCH" == "x86_64" ]] || die "this script is for x86_64 (found: $ARCH). The images are built for amd64."

install_docker() {
  if command -v docker >/dev/null 2>&1; then log "docker is already installed"; else
    log "installing docker"; run dnf install -y docker
  fi
  # Logs rotate (so they cannot fill the disk) and containers survive a docker restart.
  log "configuring the docker daemon"
  if (( DRY )); then printf '  [dry run] write /etc/docker/daemon.json (json-file logs, 10m x 3, live-restore)\n' >&2; else
    mkdir -p /etc/docker
    cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "live-restore": true
}
JSON
  fi
  run systemctl enable --now docker
}

install_compose() {
  if [[ -x "$COMPOSE_DIR/docker-compose" ]]; then
    local have; have="$("$COMPOSE_DIR/docker-compose" version 2>/dev/null || true)"
    if grep -q "${COMPOSE_VERSION#v}" <<<"$have"; then log "docker compose $COMPOSE_VERSION is already installed"; return; fi
  fi
  log "installing docker compose $COMPOSE_VERSION (checked against its SHA-256)"
  if (( DRY )); then printf '  [dry run] download compose %s, verify sha256 %s, install to %s\n' "$COMPOSE_VERSION" "$COMPOSE_SHA256" "$COMPOSE_DIR" >&2; return; fi
  local tmp; tmp="$(mktemp)"
  curl -fsSL -o "$tmp" "https://github.com/docker/compose/releases/download/$COMPOSE_VERSION/docker-compose-linux-x86_64"
  [[ "$(sha256sum "$tmp" | cut -d' ' -f1)" == "$COMPOSE_SHA256" ]] || { rm -f "$tmp"; die "the downloaded docker compose does not match the pinned checksum. Not installing."; }
  mkdir -p "$COMPOSE_DIR"
  install -m 0755 "$tmp" "$COMPOSE_DIR/docker-compose"
  rm -f "$tmp"
}

setup_swap() {
  local active; active="$(swapon --show=NAME --noheadings 2>/dev/null || true)"
  if [[ -n "$active" ]]; then log "swap is already active"; return; fi
  log "creating ${SWAP_MB} MB of swap (a safety net for the 2 GB server)"
  run dd if=/dev/zero of="$SWAP_FILE" bs=1M count="$SWAP_MB" status=none
  run chmod 600 "$SWAP_FILE"
  run mkswap "$SWAP_FILE"
  run swapon "$SWAP_FILE"
  if ! grep -q "^$SWAP_FILE " /etc/fstab 2>/dev/null; then
    if (( DRY )); then printf '  [dry run] add swap to /etc/fstab\n' >&2; else echo "$SWAP_FILE none swap sw 0 0" >> /etc/fstab; fi
  fi
  if (( DRY )); then printf '  [dry run] vm.swappiness=10\n' >&2; else echo "vm.swappiness=10" > /etc/sysctl.d/99-surface.conf; sysctl -q -p /etc/sysctl.d/99-surface.conf; fi
}

setup_updates() {
  # Security fixes are installed by themselves. (A new kernel only takes effect after a reboot.)
  log "turning on automatic security updates"
  run dnf install -y dnf-automatic
  if (( DRY )); then printf '  [dry run] dnf-automatic: upgrade_type=security, apply_updates=yes, enable the timer\n' >&2; else
    sed -i 's/^upgrade_type *=.*/upgrade_type = security/; s/^apply_updates *=.*/apply_updates = yes/' /etc/dnf/automatic.conf
    systemctl enable --now dnf-automatic.timer
  fi
}

install_files() {
  log "creating $ROOT and installing the deploy command and the backup timer"
  run mkdir -p "$ROOT/releases" "$ROOT/models" "$ROOT/env"
  run chmod 700 "$ROOT/env"
  run install -m 0755 "$HERE/surface-deploy" /usr/local/bin/surface-deploy
  run install -m 0644 "$HERE/systemd/surface-backup.service" /etc/systemd/system/surface-backup.service
  run install -m 0644 "$HERE/systemd/surface-backup.timer" /etc/systemd/system/surface-backup.timer
  run systemctl daemon-reload
  run systemctl enable --now surface-backup.timer
}

install_docker
install_compose
setup_swap
setup_updates
install_files
log "server setup finished. Next: sudo surface-deploy <release-tag>"
