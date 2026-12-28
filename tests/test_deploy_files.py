"""The files that deploy the app (deploy/, compose.prod.yaml, Dockerfiles): they must stay safe and consistent.

The scripts themselves are tested in deploy/tests/run.sh (on Amazon Linux, with a fake aws and docker) and
deploy/tests/backup-restore-integration.sh (on a real PostgreSQL). These tests guard the data files around them.
"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
DEPLOY = ROOT / "deploy"
IAM = DEPLOY / "iam"
PLACEHOLDERS = {"REGION", "ACCOUNT_ID", "APP_BUCKET", "BACKUP_BUCKET", "BUCKET"}


def load(name: str) -> dict:
    return json.loads((IAM / name).read_text(encoding="utf-8"))


def statements(name: str) -> list[dict]:
    return load(name)["Statement"]


def as_list(value) -> list:
    return value if isinstance(value, list) else [value]


# ---- IAM policies: least privilege --------------------------------------------------------------------------

@pytest.mark.parametrize("name", sorted(p.name for p in IAM.glob("*.json")))
def test_every_iam_file_is_valid_json_with_only_known_placeholders(name):
    text = (IAM / name).read_text(encoding="utf-8")
    json.loads(text)
    assert set(re.findall(r"<([A-Z_]+)>", text)) <= PLACEHOLDERS


@pytest.mark.parametrize("name", ["server-role-policy.json", "image-pusher-policy.json"])
def test_no_wildcard_actions_and_no_wildcard_resources_except_the_registry_login(name):
    for st in statements(name):
        assert st["Effect"] == "Allow"
        for action in as_list(st["Action"]):
            assert action != "*" and not action.endswith(":*"), f"{name}: wildcard action {action}"
        if "*" in as_list(st["Resource"]):
            # ecr:GetAuthorizationToken cannot be limited to a repository: it is the only allowed exception
            assert as_list(st["Action"]) == ["ecr:GetAuthorizationToken"], f"{name}: Resource * for {st['Action']}"


def test_server_role_can_only_pull_images_read_the_app_bucket_write_backups_and_read_its_parameters():
    allowed = {
        "ecr:GetAuthorizationToken", "ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage",
        "s3:GetObject", "s3:PutObject", "s3:ListBucket",
        "ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath",
    }
    used = {a for st in statements("server-role-policy.json") for a in as_list(st["Action"])}
    assert used <= allowed, f"unexpected permissions: {used - allowed}"
    for st in statements("server-role-policy.json"):
        for resource in as_list(st["Resource"]):
            if "s3:PutObject" in as_list(st["Action"]):
                # the server may write only database backups, never the weights or the releases
                assert resource.endswith("<BACKUP_BUCKET>/postgres/*"), resource


def test_server_role_cannot_push_images_or_write_to_the_app_bucket():
    for st in statements("server-role-policy.json"):
        actions = as_list(st["Action"])
        assert not any(a in actions for a in ("ecr:PutImage", "ecr:InitiateLayerUpload", "ecr:CompleteLayerUpload"))
        if "s3:PutObject" in actions:
            assert not any("<APP_BUCKET>" in r for r in as_list(st["Resource"]))


def test_image_pusher_can_push_only_to_the_two_repositories_and_upload_only_models_and_releases():
    allowed = {
        "ecr:GetAuthorizationToken", "ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:BatchGetImage", "s3:PutObject", "ssm:GetParameter",
    }   # BatchGetImage: docker checks the manifest (HEAD) before it pushes it. Only for the two repositories.
    used = {a for st in statements("image-pusher-policy.json") for a in as_list(st["Action"])}
    assert used <= allowed, f"unexpected permissions: {used - allowed}"
    for st in statements("image-pusher-policy.json"):
        for resource in as_list(st["Resource"]):
            if any(a.startswith("ecr:") for a in as_list(st["Action"])) and resource != "*":
                assert resource.endswith(("repository/surface-api", "repository/surface-web")), resource
            if "s3:PutObject" in as_list(st["Action"]):
                assert resource.endswith(("<APP_BUCKET>/models/*", "<APP_BUCKET>/releases/*")), resource
            if "ssm:GetParameter" in as_list(st["Action"]):
                assert resource.endswith("parameter/surface/APP_BUCKET"), resource


def test_the_ec2_trust_policy_is_for_ec2_only():
    (st,) = load("ec2-trust-policy.json")["Statement"]
    assert st["Principal"] == {"Service": "ec2.amazonaws.com"} and st["Action"] == "sts:AssumeRole"


def test_the_bucket_policy_denies_plain_http():
    (st,) = load("bucket-policy-tls-only.json")["Statement"]
    assert st["Effect"] == "Deny" and st["Condition"] == {"Bool": {"aws:SecureTransport": "false"}}


def test_old_backups_and_images_are_deleted_automatically():
    (rule,) = load("s3-lifecycle-backups.json")["Rules"]
    assert rule["Status"] == "Enabled" and rule["Filter"] == {"Prefix": "postgres/"} and rule["Expiration"]["Days"] <= 90
    (ecr,) = load("ecr-lifecycle-policy.json")["rules"]
    assert ecr["selection"]["countType"] == "imageCountMoreThan" and ecr["action"] == {"type": "expire"}


# ---- compose.prod.yaml: hardening ----------------------------------------------------------------------------

def prod() -> dict:
    return yaml.safe_load((ROOT / "compose.prod.yaml").read_text(encoding="utf-8"))["services"]


def test_production_containers_have_memory_limits_that_fit_a_2gb_server():
    limits = {name: svc["mem_limit"] for name, svc in prod().items()}
    assert set(limits) == {"web", "api", "db"}
    mb = {k: int(v.rstrip("m")) for k, v in limits.items()}
    assert sum(mb.values()) <= 1600, "together they must leave room for the operating system on a 2 GB server"


def test_web_and_api_are_read_only_and_cannot_gain_privileges():
    for name in ("web", "api"):
        svc = prod()[name]
        assert svc["read_only"] is True and "no-new-privileges:true" in svc["security_opt"] and svc["cap_drop"] == ["ALL"]
    assert prod()["web"]["cap_add"] == ["NET_BIND_SERVICE"]
    assert "cap_add" not in prod()["api"]


def test_production_publishes_no_extra_ports():
    assert all("ports" not in svc for svc in prod().values()), "ports come from compose.yaml and the .env (HTTP_PORT, HTTPS_PORT)"


def test_the_base_compose_file_publishes_only_the_web_ports():
    base = yaml.safe_load((ROOT / "compose.yaml").read_text(encoding="utf-8"))["services"]
    assert "ports" in base["web"] and "ports" not in base["api"] and "ports" not in base["db"]


# ---- the .env that render-env.sh writes must satisfy compose ------------------------------------------------------

def shell_words(script: str, variable: str) -> set[str]:
    return set(re.search(rf'^{variable}="([^"]*)"', script, re.M).group(1).split())


def test_every_variable_compose_requires_is_written_by_render_env():
    compose = (ROOT / "compose.yaml").read_text(encoding="utf-8")
    render = (DEPLOY / "render-env.sh").read_text(encoding="utf-8")
    required_by_compose = set(re.findall(r"\$\{(\w+):\?", compose))
    assert required_by_compose, "compose.yaml should have required variables"
    assert required_by_compose <= shell_words(render, "REQUIRED"), "render-env.sh must demand every variable compose needs"


def test_every_variable_compose_reads_has_a_source_on_the_server():
    compose = (ROOT / "compose.yaml").read_text(encoding="utf-8")
    render = (DEPLOY / "render-env.sh").read_text(encoding="utf-8")
    used = set(re.findall(r"\$\{(\w+)[:}]", compose))
    allowed = {w for w in re.search(r'^ALLOWED="([^"]*)"', render, re.M).group(1).split()}
    written_directly = set(re.findall(r"(?<![A-Z_])(HTTP_PORT|HTTPS_PORT|MODELS_DIR|API_IMAGE|WEB_IMAGE)=", render))
    covered = allowed | written_directly
    # these have a default in compose.yaml that is right for the server
    fine_without = {"RETENTION_DAYS", "USAGE_RETENTION_DAYS", "CLAUDE_MODEL", "DAILY_BUDGET_USD"} & allowed
    missing = used - covered - fine_without
    assert not missing, f"compose.yaml reads {missing} but nothing provides it on the server"


def test_the_weights_file_name_is_the_same_everywhere():
    assert "yolo11s_best.pt" in (ROOT / "compose.yaml").read_text(encoding="utf-8")
    assert 'MODEL_FILE="yolo11s_best.pt"' in (DEPLOY / "lib.sh").read_text(encoding="utf-8")
    assert "yolo11s_best.pt" in (DEPLOY / "upload-model.sh").read_text(encoding="utf-8")


# ---- the scripts: line endings and syntax ----------------------------------------------------------------------------

DEPLOY_FILES = sorted(
    [p for p in DEPLOY.rglob("*") if p.is_file() and p.suffix in {".sh", ".service", ".timer", ".json", ""} and "__pycache__" not in p.parts]
    + [ROOT / "Dockerfile", ROOT / "Dockerfile.web", ROOT / "compose.yaml", ROOT / "compose.prod.yaml"]
)


@pytest.mark.parametrize("path", DEPLOY_FILES, ids=lambda p: str(p.relative_to(ROOT)))
def test_deploy_files_have_unix_line_endings(path):
    """A script with Windows line endings fails on the server with a confusing error."""
    assert b"\r" not in path.read_bytes(), f"{path.name} has Windows line endings"


@pytest.mark.skipif(
    shutil.which("bash") is None or sys.platform == "win32",
    reason="checked on Linux in CI (and by shellcheck); on Windows `bash` is the WSL launcher",
)
@pytest.mark.parametrize("path", sorted(p for p in DEPLOY.rglob("*") if p.is_file() and (p.suffix == ".sh" or p.name in {"surface-deploy", "aws", "docker", "curl"})),
                         ids=lambda p: str(p.relative_to(ROOT)))
def test_scripts_have_valid_bash_syntax(path):
    result = subprocess.run(["bash", "-n", str(path)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_pinned_compose_download_uses_a_checksum_and_a_fixed_version():
    text = (DEPLOY / "server-setup.sh").read_text(encoding="utf-8")
    assert re.search(r'^COMPOSE_VERSION="v\d+\.\d+\.\d+"$', text, re.M)
    assert re.search(r'^COMPOSE_SHA256="[0-9a-f]{64}"$', text, re.M)
    assert "latest" not in text.split("COMPOSE_VERSION")[1].split("\n")[0]


def test_no_secret_or_account_number_is_written_into_the_deploy_files():
    for path in DEPLOY.rglob("*"):
        if not path.is_file() or "tests" in path.parts:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        assert not re.search(r"sk-ant-[A-Za-z0-9_-]{10,}", text), path
        assert not re.search(r"\b\d{12}\b", text), f"{path.name} contains a 12-digit number (an AWS account id?)"
        assert not re.search(r"AKIA[0-9A-Z]{16}", text), f"{path.name} contains an AWS access key id"
