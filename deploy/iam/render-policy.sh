#!/usr/bin/env bash
# Prints one of the policy files in this folder with the <PLACEHOLDERS> filled in, ready to paste into the AWS console.
# Nothing is sent anywhere and nothing is changed in AWS.
#
#   ACCOUNT_ID=<your 12 digits> APP_BUCKET=<name> BACKUP_BUCKET=<name> \
#     bash deploy/iam/render-policy.sh server-role-policy.json
#   BUCKET=<name> bash deploy/iam/render-policy.sh bucket-policy-tls-only.json
# REGION defaults to eu-north-1.
set -euo pipefail

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
file="$(dirname "${BASH_SOURCE[0]}")/${1:?usage: render-policy.sh <policy-file.json>   (see the comment at the top of this script)}"
[[ -f "$file" ]] || die "no such policy file: $1"

region="${REGION:-eu-north-1}"
[[ "$region" =~ ^[a-z]{2}-[a-z]+-[0-9]$ ]] || die "REGION looks wrong: $region"
args=(-e "s/<REGION>/$region/g")
if grep -q '<ACCOUNT_ID>' "$file"; then
  [[ "${ACCOUNT_ID:-}" =~ ^[0-9]{12}$ ]] || die "set ACCOUNT_ID to your 12-digit AWS account number"
  args+=(-e "s/<ACCOUNT_ID>/$ACCOUNT_ID/g")
fi
for name in APP_BUCKET BACKUP_BUCKET BUCKET; do
  if grep -q "<$name>" "$file"; then
    value="${!name:-}"
    [[ "$value" =~ ^[a-z0-9][a-z0-9.-]{2,62}$ ]] || die "set $name to a valid bucket name (lowercase letters, digits, dots, hyphens)"
    args+=(-e "s/<$name>/$value/g")
  fi
done

out="$(sed "${args[@]}" "$file")"
if grep -qE '<[A-Z_]+>' <<<"$out"; then die "placeholders are left over in the output"; fi
printf '%s\n' "$out"
