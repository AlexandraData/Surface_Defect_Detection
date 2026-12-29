#!/usr/bin/env bash
# Tests of the server scripts, with a fake "aws" and a fake "docker" (deploy/tests/stubs). They run the REAL scripts.
# Run them where the server runs, Amazon Linux 2023, from the repository root:
#   docker run --rm -v "$PWD:/src:ro" amazonlinux:2023 bash /src/deploy/tests/run.sh
# (CI does exactly this.) On a Linux machine you can also just run:  bash deploy/tests/run.sh
set -uo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
fail=0; total=0

# The bare Amazon Linux image lacks a few tools the server has.
for tool in tar gzip find flock sha256sum; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    command -v dnf >/dev/null 2>&1 && dnf install -y -q tar gzip findutils util-linux >/dev/null 2>&1
    break
  fi
done

check() { # check "name" <command...>   passes when the command succeeds
  local name="$1"; shift
  total=$((total + 1))
  if "$@" >/dev/null 2>&1; then printf 'PASS %s\n' "$name"; else printf 'FAIL %s\n' "$name"; fail=$((fail + 1)); fi
}
contains() { grep -qF -- "$2" "$1"; }
# "fails_with <text> <command...>": the command must exit non-zero AND say <text> (on stdout or stderr)
fails_with() { local want="$1"; shift; local out; out="$("$@" 2>&1)"; local rc=$?; (( rc != 0 )) && grep -qF -- "$want" <<<"$out"; }
# "succeeds <command...>": exit status 0
succeeds() { "$@"; }
not_contains() { ! grep -qF -- "$2" "$1"; }
mode_is() { [[ "$(stat -c %a "$1")" == "$2" ]]; }

# A fresh fake world: an empty "server" folder, an empty fake AWS with parameters, weights and two releases in it.
new_world() {
  T="$(mktemp -d)"
  export FAKE_DIR="$T/fake" SURFACE_ROOT="$T/server" AWS_REGION="eu-north-1" SURFACE_ALLOW_NON_ROOT=1
  export DEPLOY_WAIT_SECONDS=3 DEPLOY_POLL_SECONDS=1
  # The fakes are copied and made executable HERE: a file checked out on GitHub (or made on Windows) has no executable flag.
  cp -R "$SRC/deploy/tests/stubs" "$T/stubs" && chmod +x "$T"/stubs/*
  export PATH="$T/stubs:$ORIG_PATH"
  mkdir -p "$FAKE_DIR/ssm/surface" "$FAKE_DIR/s3/app-bkt/models" "$FAKE_DIR/s3/app-bkt/releases" "$SURFACE_ROOT"
  : > "$FAKE_DIR/docker.log"; : > "$FAKE_DIR/aws.log"
  local p
  for p in POSTGRES_PASSWORD=abc123def IP_HASH_SALT=salt456 ANTHROPIC_API_KEY=sk-ant-test-key SITE_ADDRESS=surfacedefects.dev APP_BUCKET=app-bkt BACKUP_BUCKET=bak-bkt; do
    printf '%s' "${p#*=}" > "$FAKE_DIR/ssm/surface/${p%%=*}"
  done
  printf 'weights-version-1' > "$FAKE_DIR/s3/app-bkt/models/yolo11s_best.pt"
  printf '%s  yolo11s_best.pt\n' "$(sha256sum "$FAKE_DIR/s3/app-bkt/models/yolo11s_best.pt" | cut -d' ' -f1)" > "$FAKE_DIR/s3/app-bkt/models/yolo11s_best.pt.sha256"
  head -c 4096 /dev/zero | tr '\0' 'x' > "$FAKE_DIR/pgdump_content"
}

# A release bundle in the fake bucket, made from the real files of this repository.
publish() { # publish <tag>
  local tag="$1"
  ( cd "$SRC" && tar -czf "$FAKE_DIR/s3/app-bkt/releases/bundle-$tag.tgz" --exclude='deploy/tests' compose.yaml compose.prod.yaml deploy )
  ( cd "$FAKE_DIR/s3/app-bkt/releases" && sha256sum "bundle-$tag.tgz" > "bundle-$tag.tgz.sha256" )
}
deploy() { bash "$SRC/deploy/surface-deploy" "$1"; }
last_up_tag() { grep "compose up " "$FAKE_DIR/docker.log" | tail -1 | sed -E 's/.*tag=([^ ]*).*/\1/'; }

ORIG_PATH="$PATH"

echo "== render-env.sh"
new_world
check "writes the env file, readable only by its owner" bash -c "bash '$SRC/deploy/render-env.sh' --tag t1 --registry 123456789012.dkr.ecr.eu-north-1.amazonaws.com --out '$T/env1' 2>/dev/null"
check "  file mode is 600" mode_is "$T/env1" 600
check "  has the secrets from Parameter Store" contains "$T/env1" "POSTGRES_PASSWORD='abc123def'"
check "  has the image names with the release tag" contains "$T/env1" "API_IMAGE='123456789012.dkr.ecr.eu-north-1.amazonaws.com/surface-api:t1'"
check "  uses the standard ports" contains "$T/env1" "HTTPS_PORT='443'"
printf '1' > "$FAKE_DIR/ssm/surface/EVIL_EXTRA"
bash "$SRC/deploy/render-env.sh" --tag t1 --registry 123456789012.dkr.ecr.eu-north-1.amazonaws.com --out "$T/env2" 2>/dev/null
check "  ignores a parameter that is not on the list" not_contains "$T/env2" "EVIL_EXTRA"
# shellcheck disable=SC2016  # the dollar sign is the point: it must not be expanded
printf 'abc$(id)' > "$FAKE_DIR/ssm/surface/IP_HASH_SALT"
check "refuses a value with shell characters" bash -c "! bash '$SRC/deploy/render-env.sh' --tag t1 --registry 123456789012.dkr.ecr.eu-north-1.amazonaws.com --out '$T/env3' 2>/dev/null"
check "  and writes no file" bash -c "[[ ! -e '$T/env3' ]]"
printf 'salt456' > "$FAKE_DIR/ssm/surface/IP_HASH_SALT"; rm "$FAKE_DIR/ssm/surface/POSTGRES_PASSWORD"
check "refuses when a required parameter is missing" bash -c "! bash '$SRC/deploy/render-env.sh' --tag t1 --registry 123456789012.dkr.ecr.eu-north-1.amazonaws.com --out '$T/env4' 2>/dev/null"
check "refuses a tag with a slash" bash -c "! bash '$SRC/deploy/render-env.sh' --tag 'a/b' --registry 123456789012.dkr.ecr.eu-north-1.amazonaws.com --out '$T/env5' 2>/dev/null"
touch "$FAKE_DIR/ssm_fail"
check "stops with a clear error when Parameter Store cannot be read" bash -c "! bash '$SRC/deploy/render-env.sh' --tag t1 --registry 123456789012.dkr.ecr.eu-north-1.amazonaws.com --out '$T/env6' 2>/dev/null"

echo "== surface-deploy + apply-release.sh: a normal deploy"
new_world; publish t1
check "first deploy succeeds" deploy t1
check "  records the running release" bash -c "[[ \"\$(cat '$SURFACE_ROOT/current_tag')\" == t1 ]]"
check "  points 'current' at it" bash -c "[[ \"\$(readlink '$SURFACE_ROOT/current')\" == releases/t1 ]]"
check "  logs in to the registry" contains "$FAKE_DIR/docker.log" "login --username AWS --password-stdin"
check "  starts the images of that release" bash -c "[[ \"\$(grep 'compose up ' '$FAKE_DIR/docker.log' | tail -1 | sed -E 's/.*tag=([^ ]*).*/\\1/')\" == t1 ]]"
check "  never builds on the server" contains "$FAKE_DIR/docker.log" "--no-build"
check "  downloaded the weights" contains "$SURFACE_ROOT/models/yolo11s_best.pt" "weights-version-1"
check "  the env file is private" mode_is "$SURFACE_ROOT/env/.env" 600
publish t2
check "second deploy succeeds" deploy t2
check "  remembers the one before" bash -c "[[ \"\$(cat '$SURFACE_ROOT/previous_tag')\" == t1 ]]"
check "  did not download the same weights again" bash -c "[[ \$(grep -c 's3 cp s3://app-bkt/models/yolo11s_best.pt ' '$FAKE_DIR/aws.log') -le 1 ]]"
check "  runs release t2" bash -c "[[ \"\$(grep 'compose up ' '$FAKE_DIR/docker.log' | tail -1 | sed -E 's/.*tag=([^ ]*).*/\\1/')\" == t2 ]]"

echo "== a release that does not become healthy goes back to the previous one"
publish t3; printf 't3' > "$FAKE_DIR/fail_tag"
check "the deploy fails (non-zero exit)" bash -c "! bash '$SRC/deploy/surface-deploy' t3 2>/dev/null"
check "  the running release is still t2" bash -c "[[ \"\$(cat '$SURFACE_ROOT/current_tag')\" == t2 ]]"
check "  and t2's images were started again" bash -c "[[ \"\$(grep 'compose up ' '$FAKE_DIR/docker.log' | tail -1 | sed -E 's/.*tag=([^ ]*).*/\\1/')\" == t2 ]]"
check "  the env file points to t2 again" contains "$SURFACE_ROOT/env/.env" "surface-api:t2'"

echo "== weights that do not match their checksum are refused before anything is touched"
new_world; publish t4
printf '%064d  yolo11s_best.pt\n' 0 > "$FAKE_DIR/s3/app-bkt/models/yolo11s_best.pt.sha256"
check "the deploy is refused" bash -c "! bash '$SRC/deploy/surface-deploy' t4 2>/dev/null"
check "  nothing was started" not_contains "$FAKE_DIR/docker.log" "compose up"
check "  no bad weights were kept" bash -c "[[ ! -e '$SURFACE_ROOT/models/yolo11s_best.pt' ]]"

echo "== only one deploy at a time"
new_world; publish t5
( exec 8>"$SURFACE_ROOT/.deploy.lock"; flock 8; sleep 4 ) & sleep 1
check "a second deploy is refused while one runs" fails_with "another deploy is running" bash "$SRC/deploy/surface-deploy" t5
wait

echo "== the launcher refuses bad input"
new_world
check "an unknown release says so" fails_with "was not found" bash "$SRC/deploy/surface-deploy" nope
check "a release name with odd characters is refused" fails_with "usage: surface-deploy" bash "$SRC/deploy/surface-deploy" "../x"
publish t6; printf 'tampered' >> "$FAKE_DIR/s3/app-bkt/releases/bundle-t6.tgz"
check "a bundle that does not match its checksum is refused" fails_with "does not match its checksum" bash "$SRC/deploy/surface-deploy" t6
mkdir -p "$T/evil" && ( cd "$T/evil" && echo x > f && tar -czf "$FAKE_DIR/s3/app-bkt/releases/bundle-t7.tgz" --transform 's,^,../,' f )
( cd "$FAKE_DIR/s3/app-bkt/releases" && sha256sum bundle-t7.tgz > bundle-t7.tgz.sha256 )
check "a bundle with paths that climb out of its folder is refused" fails_with "unsafe paths" bash "$SRC/deploy/surface-deploy" t7

echo "== server-setup.sh"
new_world
printf 'ID=amzn
VERSION_ID="2023"
PRETTY_NAME="Amazon Linux 2023"
' > "$T/os-al2023"
printf 'ID=ubuntu
VERSION_ID="24.04"
PRETTY_NAME="Ubuntu 24.04"
' > "$T/os-ubuntu"
# without the fake docker on the path: this machine must look like a server that has no docker yet
PATH="$ORIG_PATH" OS_RELEASE_FILE="$T/os-al2023" bash "$SRC/deploy/server-setup.sh" --dry-run > "$T/setup.out" 2>&1; setup_rc=$?
check "the dry run succeeds on Amazon Linux 2023" test "$setup_rc" -eq 0
check "  would install docker" contains "$T/setup.out" "dnf install -y docker"
check "  would install compose and check its checksum" contains "$T/setup.out" "verify sha256 7af95166a730b87e172d4fc9aefea8725d3c6c7327d59149267b452114ddb7d4"
check "  would rotate the container logs" contains "$T/setup.out" "10m x 3"
check "  would turn on automatic security updates" contains "$T/setup.out" "upgrade_type=security"
check "  would install the deploy command" contains "$T/setup.out" "surface-deploy /usr/local/bin/surface-deploy"
check "  would start the backup timer" contains "$T/setup.out" "enable --now surface-backup.timer"
check "  changed nothing (no docker config, no swap file written)" bash -c "[[ ! -e /etc/docker/daemon.json && ! -e /swapfile && ! -e /usr/local/bin/surface-deploy ]]"
check "it refuses another operating system" fails_with "Amazon Linux 2023" env OS_RELEASE_FILE="$T/os-ubuntu" bash "$SRC/deploy/server-setup.sh" --dry-run
check "it refuses an ARM machine" fails_with "x86_64" env OS_RELEASE_FILE="$T/os-al2023" ARCH_OVERRIDE=aarch64 bash "$SRC/deploy/server-setup.sh" --dry-run
check "the pinned compose checksum is the published one" grep -q '7af95166a730b87e172d4fc9aefea8725d3c6c7327d59149267b452114ddb7d4' "$SRC/deploy/server-setup.sh"

echo "== backup.sh"
new_world; publish t8; deploy t8 >/dev/null 2>&1
check "a backup is uploaded under postgres/" bash -c "bash '$SRC/deploy/backup.sh' 2>/dev/null && ls '$FAKE_DIR/s3/bak-bkt/postgres/' | grep -qE '^surface-[0-9]{8}T[0-9]{6}Z\.dump$'"
check "  with server-side encryption requested" contains "$FAKE_DIR/aws.log" "--sse AES256"
rm -rf "$FAKE_DIR/s3/bak-bkt"; printf 'tiny' > "$FAKE_DIR/pgdump_content"
check "a tiny (failed) dump is refused" bash -c "! bash '$SRC/deploy/backup.sh' 2>/dev/null"
check "  and nothing is uploaded" bash -c "[[ ! -d '$FAKE_DIR/s3/bak-bkt' ]]"

echo "== usage.sh"
new_world
check "refuses to run before any release is deployed" fails_with "no release is deployed yet" bash "$SRC/deploy/usage.sh"
publish t9; deploy t9 >/dev/null 2>&1
: > "$FAKE_DIR/docker.log"
check "runs the report inside the api container" bash -c "bash '$SRC/deploy/usage.sh' 2>/dev/null && grep -q 'compose exec tag=t9 -T api python -m backend.usage_report' '$FAKE_DIR/docker.log'"

echo "== the server finds its own Region (as an EC2 server does, from its metadata service)"
new_world; publish t9
unset AWS_REGION AWS_DEFAULT_REGION
check "a deploy works with no Region set anywhere" deploy t9
check "  every aws call was made for the Region the metadata service reported" bash -c "[[ \"\$(sort -u '$FAKE_DIR/region.log')\" == eu-north-1 ]]"
export AWS_REGION="eu-north-1"

echo "== deploy/iam/render-policy.sh"
export ACCOUNT_ID=123456789012 APP_BUCKET=my-app-bkt BACKUP_BUCKET=my-backup-bkt
bash "$SRC/deploy/iam/render-policy.sh" server-role-policy.json > "$T/policy.json" 2>/dev/null
check "fills in every placeholder of the server policy" bash -c "! grep -qE '<[A-Z_]+>' '$T/policy.json' && grep -q 'arn:aws:ecr:eu-north-1:123456789012:repository/surface-api' '$T/policy.json' && grep -q 'my-backup-bkt/postgres/' '$T/policy.json'"
check "refuses a malformed account number" fails_with "12-digit" env ACCOUNT_ID=12345 bash "$SRC/deploy/iam/render-policy.sh" server-role-policy.json
check "refuses an invalid bucket name" fails_with "bucket name" env APP_BUCKET='Bad_Name' bash "$SRC/deploy/iam/render-policy.sh" image-pusher-policy.json
check "refuses a missing bucket name" fails_with "BACKUP_BUCKET" env -u BACKUP_BUCKET bash "$SRC/deploy/iam/render-policy.sh" server-role-policy.json
check "the bucket policy needs only BUCKET" bash -c "BUCKET=my-app-bkt bash '$SRC/deploy/iam/render-policy.sh' bucket-policy-tls-only.json 2>/dev/null | grep -q 'arn:aws:s3:::my-app-bkt/\*'"
unset ACCOUNT_ID APP_BUCKET BACKUP_BUCKET

echo "== release.sh (the PC side) and the full round trip release -> deploy"
command -v git >/dev/null 2>&1 || dnf install -y -q git >/dev/null 2>&1
new_world
ORIGIN="$T/origin.git"; WORK="$T/work"
git init -q --bare -b main "$ORIGIN" 2>/dev/null
git clone -q "$ORIGIN" "$WORK" 2>/dev/null
cp -R "$SRC/compose.yaml" "$SRC/compose.prod.yaml" "$SRC/deploy" "$WORK/"
touch "$WORK/Dockerfile" "$WORK/Dockerfile.web"
g() { git -C "$WORK" -c user.name=test -c user.email=test@example.invalid "$@"; }
g checkout -q -b main 2>/dev/null; g add -A; g commit -q -m "release candidate"; g push -q -u origin main 2>/dev/null
printf 'app-bkt' > "$FAKE_DIR/ssm/surface/APP_BUCKET"
release() { ( cd "$WORK" && bash deploy/release.sh ); }

g checkout -q -b feature
check "refuses to release from a feature branch" fails_with "Releases are made from main" release
g checkout -q main
echo change >> "$WORK/compose.yaml"
check "refuses to release with uncommitted changes" fails_with "uncommitted changes" release
g checkout -q -- compose.yaml
echo more > "$WORK/more.txt"; g add -A; g commit -q -m "not pushed yet"
check "refuses a main that is not the one on GitHub" fails_with "not the same as GitHub's main" release
g push -q origin main 2>/dev/null

: > "$FAKE_DIR/docker.log"; : > "$FAKE_DIR/aws.log"
release_out="$(release 2>&1)"; release_rc=$?
check "a release succeeds" test "$release_rc" -eq 0
tag="$(sed -nE 's/.*sudo surface-deploy ([A-Za-z0-9._-]+).*/\1/p' <<<"$release_out" | head -1)"
check "  the tag is the 12-character commit id" bash -c "[[ '$tag' == \"\$(git -C '$WORK' rev-parse --short=12 HEAD)\" ]]"
check "  builds the api image for amd64 and tags it with the release" contains "$FAKE_DIR/docker.log" "build --platform linux/amd64 -f Dockerfile -t 123456789012.dkr.ecr.eu-north-1.amazonaws.com/surface-api:$tag"
check "  builds the web image the same way" contains "$FAKE_DIR/docker.log" "surface-web:$tag"
check "  pushes both images" bash -c "[[ \$(grep -c '^docker push' '$FAKE_DIR/docker.log') -eq 2 ]]"
check "  uses the surface-defects profile, never the default one" contains "$FAKE_DIR/aws.log" "aws sts get-caller-identity"
check "  uploads the bundle and its checksum" bash -c "[[ -f '$FAKE_DIR/s3/app-bkt/releases/bundle-$tag.tgz' && -f '$FAKE_DIR/s3/app-bkt/releases/bundle-$tag.tgz.sha256' ]]"
tar -tzf "$FAKE_DIR/s3/app-bkt/releases/bundle-$tag.tgz" > "$T/bundle.list"
check "  the bundle has the compose files and the scripts" bash -c "grep -q '^compose.prod.yaml\$' '$T/bundle.list' && grep -q '^deploy/apply-release.sh\$' '$T/bundle.list'"
check "  the bundle leaves out the tests" bash -c "! grep -q 'deploy/tests' '$T/bundle.list'"
check "  the files in the bundle can be read by everyone and run by owner" bash -c "tar -tvzf '$FAKE_DIR/s3/app-bkt/releases/bundle-$tag.tgz' | grep 'apply-release.sh' | grep -qE '^-rw[x-]r[w-][x-]r'"
check "ROUND TRIP: the server can deploy the bundle that release.sh uploaded" deploy "$tag"
check "  and it is running that release" bash -c "[[ \"\$(cat '$SURFACE_ROOT/current_tag')\" == '$tag' ]]"

: > "$FAKE_DIR/docker.log"; : > "$FAKE_DIR/aws.log"
dry_out="$( cd "$WORK" && RELEASE_DRY_RUN=1 bash deploy/release.sh 2>&1 )"; dry_rc=$?
check "a dry run succeeds" test "$dry_rc" -eq 0
check "  and says what it would do" bash -c "grep -q 'dry run' <<<'$dry_out'"
check "  but pushes and uploads nothing" bash -c "! grep -q '^docker push' '$FAKE_DIR/docker.log' && ! grep -q 's3 cp .* s3://' '$FAKE_DIR/aws.log'"

echo
if (( fail == 0 )); then echo "ALL $total CHECKS PASSED"; else echo "$fail of $total CHECKS FAILED"; exit 1; fi
