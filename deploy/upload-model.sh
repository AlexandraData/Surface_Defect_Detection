#!/usr/bin/env bash
# Run on YOUR PC: uploads the trained weights (models/yolo11s_best.pt) and their SHA-256 checksum to the app bucket.
# The server downloads them on deploy and refuses weights that do not match the checksum.
#   bash deploy/upload-model.sh
set -euo pipefail

PROFILE="${AWS_PROFILE_NAME:-surface-defects}"
REGION="${AWS_REGION_NAME:-eu-north-1}"
FILE="models/yolo11s_best.pt"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
cd "$(git rev-parse --show-toplevel)"
[[ -f "$FILE" ]] || die "$FILE not found"
export AWS_PROFILE="$PROFILE" AWS_DEFAULT_REGION="$REGION"
app_bucket="$(MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /surface/APP_BUCKET --query Parameter.Value --output text)" || die "cannot read /surface/APP_BUCKET"

sum="$(sha256sum "$FILE" | cut -d' ' -f1)"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
printf '%s  yolo11s_best.pt\n' "$sum" > "$tmp"
aws s3 cp "$FILE" "s3://$app_bucket/models/yolo11s_best.pt" --only-show-errors
aws s3 cp "$tmp" "s3://$app_bucket/models/yolo11s_best.pt.sha256" --only-show-errors
echo "uploaded $FILE (sha256 $sum) to s3://$app_bucket/models/"
