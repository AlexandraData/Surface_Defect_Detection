#!/usr/bin/env bash
# A REAL test of backup.sh and restore.sh against the real PostgreSQL container of the compose stack. Only S3 is faked.
# Needs: docker, and the stack running with the project name "surface-defects":
#     POSTGRES_PASSWORD=... IP_HASH_SALT=... docker compose up -d --wait
#     POSTGRES_PASSWORD=... IP_HASH_SALT=... bash deploy/tests/backup-restore-integration.sh
# It adds a few rows (client id "it-client"), proves a backup restores, then removes its rows again.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD (the one the stack was started with)}"
: "${IP_HASH_SALT:?set IP_HASH_SALT}"

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
export FAKE_DIR="$T/fake" SURFACE_ROOT="$T/server" AWS_REGION="eu-north-1"   # the Region: on a real server it comes from the metadata service
mkdir -p "$FAKE_DIR" "$T/bin" "$SURFACE_ROOT/env" "$SURFACE_ROOT/current"
cp "$REPO/deploy/tests/stubs/aws" "$T/bin/aws"   # fake AWS only: docker stays real
chmod +x "$T/bin/aws"                            # a file checked out on GitHub has no executable flag
export PATH="$T/bin:$PATH"
cp "$REPO/compose.yaml" "$REPO/compose.prod.yaml" "$SURFACE_ROOT/current/"
cat > "$SURFACE_ROOT/env/.env" <<ENV
POSTGRES_PASSWORD='$POSTGRES_PASSWORD'
IP_HASH_SALT='$IP_HASH_SALT'
BACKUP_BUCKET='bak-bkt'
ENV

PROJECT=surface-defects
db() { docker compose -p "$PROJECT" --env-file "$SURFACE_ROOT/env/.env" -f "$SURFACE_ROOT/current/compose.yaml" -f "$SURFACE_ROOT/current/compose.prod.yaml" exec -T db "$@"; }
sql() { db psql -U surface -d surface -v ON_ERROR_STOP=1 -tAc "$1"; }
fail=0
ok() { printf 'PASS %s\n' "$1"; }
no() { printf 'FAIL %s\n' "$1"; fail=1; }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else no "$name"; fi; }

cleanup_rows() { sql "DELETE FROM messages WHERE conversation_id LIKE 'it-%'; DELETE FROM conversations WHERE id LIKE 'it-%'; DELETE FROM detections WHERE analysis_id LIKE 'it-%'; DELETE FROM analyses WHERE id LIKE 'it-%'; DELETE FROM usage_events WHERE client_id='it-client';" >/dev/null 2>&1 || true; }
trap 'cleanup_rows; rm -rf "$T"' EXIT
cleanup_rows

for _ in $(seq 1 60); do
  db pg_isready -U surface -d surface >/dev/null 2>&1 && break
  sleep 1
done
db pg_isready -U surface -d surface >/dev/null 2>&1 || { echo "the database container is not running (project '$PROJECT'): start the stack first"; exit 2; }
sql "SELECT count(*) FROM analyses" >/dev/null || { echo "the tables do not exist: is the api container up (it runs the migrations)?"; exit 2; }

# --- some data ---------------------------------------------------------------------------------------------
db psql -U surface -d surface -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
INSERT INTO analyses (id, client_id, width, height, conf, inference_ms, created_at) VALUES
  ('it-a1','it-client',416,416,0.05,40.0,now()), ('it-a2','it-client',200,200,0.05,35.5,now());
INSERT INTO detections (analysis_id, class_name, confidence, x1, y1, x2, y2) VALUES
  ('it-a1','crazing',0.32,10,10,100,100), ('it-a1','scratches',0.71,20,20,60,300), ('it-a2','patches',0.55,5,5,50,50);
INSERT INTO conversations (id, client_id, title, analysis_id, created_at, updated_at) VALUES
  ('it-c1','it-client','integration test chat','it-a1',now(),now());
INSERT INTO messages (conversation_id, role, content, created_at) VALUES
  ('it-c1','user','Where are the defects?',now()), ('it-c1','assistant','Two areas of crazing and one scratch.',now());
INSERT INTO usage_events (client_id, ip_hash, endpoint, input_tokens, output_tokens, cost_usd, created_at) VALUES
  ('it-client','hash','chat',1000,200,0.004,now());
SQL
count() { sql "SELECT (SELECT count(*) FROM analyses)||','||(SELECT count(*) FROM detections)||','||(SELECT count(*) FROM conversations)||','||(SELECT count(*) FROM messages)||','||(SELECT count(*) FROM usage_events)"; }
before="$(count)"
echo "rows before the backup (analyses,detections,conversations,messages,usage_events): $before"

# --- backup ------------------------------------------------------------------------------------------------
check "backup.sh uploads a dump" bash -c "bash '$REPO/deploy/backup.sh' && ls '$FAKE_DIR/s3/bak-bkt/postgres/' | grep -qE '^surface-[0-9]{8}T[0-9]{6}Z.dump$'"
# shellcheck disable=SC2012  # the file name is made by backup.sh: letters and digits only
key="postgres/$(ls "$FAKE_DIR/s3/bak-bkt/postgres/" | head -1)"

# --- check mode: restore into a temporary database ---------------------------------------------------------
check "restore.sh check restores the newest backup into a temporary database" bash -c "bash '$REPO/deploy/restore.sh' check 2>&1 | grep -q 'OK: the backup'"
check "  and the temporary database is gone afterwards" bash -c "[[ \"\$(docker compose -p $PROJECT --env-file '$SURFACE_ROOT/env/.env' -f '$SURFACE_ROOT/current/compose.yaml' -f '$SURFACE_ROOT/current/compose.prod.yaml' exec -T db psql -U surface -d postgres -tAc \"select count(*) from pg_database where datname='restore_check'\")\" == 0 ]]"
check "  and the live data is untouched" test "$(count)" == "$before"

# --- replace mode: destroy the live data, then bring it back -----------------------------------------------
check "replace refuses without the confirmation flag" bash -c "! bash '$REPO/deploy/restore.sh' replace '$key' 2>/dev/null"
sql "DELETE FROM messages; DELETE FROM conversations; DELETE FROM detections; DELETE FROM analyses; DELETE FROM usage_events;" >/dev/null
check "the live data really is gone (the disaster)" test "$(count)" == "0,0,0,0,0"
check "replace restores the backup" bash -c "bash '$REPO/deploy/restore.sh' replace '$key' --i-understand-this-overwrites-live-data"
check "  every table is back with the same number of rows" test "$(count)" == "$before"
check "  the content is right, not just the count" test "$(sql "SELECT content FROM messages WHERE role='assistant' AND conversation_id='it-c1'")" == "Two areas of crazing and one scratch."
check "  and the foreign keys still work (detections point at their analysis)" test "$(sql "SELECT count(*) FROM detections d JOIN analyses a ON a.id=d.analysis_id WHERE a.id='it-a1'")" == "2"

echo
if (( fail == 0 )); then echo "ALL BACKUP/RESTORE CHECKS PASSED"; else echo "SOME CHECKS FAILED"; exit 1; fi
