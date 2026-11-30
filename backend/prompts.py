"""Prompt files: read them, fill in placeholders, and fingerprint them.

The text the AI is told lives in plain files, not in Python code:
    backend/prompts/*.md           the prompts (and shared fragments)
    backend/skills/<name>/SKILL.md  skills (see backend/skills.py)

Placeholders look like {{model_facts}} and are filled in by `prompt()`. A file is re-read when it
changes on disk, so you can edit a prompt while the server runs (the --reload server only watches
.py files). Everything that goes wrong has a clear message.

The fingerprint is a short hash of all prompt and skill text. It is stored with every AI call and
printed in the red-team report, so any answer can be traced to the exact text that produced it.

Command line (from the project root):
    .venv\\Scripts\\python -m backend.prompts                 show the current fingerprint
    .venv\\Scripts\\python -m backend.prompts --check-report  fail if the red-team report is stale
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT / "backend"
PROMPT_DIR = BACKEND_DIR / "prompts"
SKILLS_DIR = BACKEND_DIR / "skills"
REDTEAM_REPORT = ROOT / "reports" / "redteam_chat.md"

PLACEHOLDER = re.compile(r"\{\{\s*(\w+)\s*\}\}")


class PromptError(Exception):
    """A prompt or skill file is missing or malformed. The message never contains a full path."""


_cache: dict[Path, tuple[int, str]] = {}  # path -> (modification time, text)


def read_text(path: Path) -> str:
    """The text of a file without surrounding blank lines, re-read only when the file changed."""
    try:
        mtime = path.stat().st_mtime_ns
    except OSError:
        raise PromptError(f"File not found: {path.name}") from None
    cached = _cache.get(path)
    if cached is None or cached[0] != mtime:
        _cache[path] = (mtime, path.read_text(encoding="utf-8").strip())
    return _cache[path][1]


def fragment(name: str) -> str:
    """A prompt file as it is (no placeholders)."""
    return read_text(PROMPT_DIR / f"{name}.md")


def prompt(name: str, /, **values: str) -> str:  # "/" so a placeholder may itself be called "name"
    """A prompt file with its {{placeholders}} filled in. The placeholders in the file and the
    values given must match exactly, so a typo cannot silently leave "{{x}}" in front of the model."""
    text = read_text(PROMPT_DIR / f"{name}.md")
    wanted = set(PLACEHOLDER.findall(text))
    if wanted != set(values):
        raise PromptError(f"Prompt '{name}.md' has placeholders {sorted(wanted)} but was given {sorted(values)}.")
    return PLACEHOLDER.sub(lambda m: values[m.group(1)], text)


def files() -> list[Path]:
    return sorted(PROMPT_DIR.glob("*.md")) + sorted(SKILLS_DIR.glob("*/SKILL.md"))


def fingerprint() -> str:
    """12 characters that change whenever any prompt or skill text changes."""
    digest = hashlib.sha256()
    for path in files():
        digest.update(f"{path.parent.name}/{path.name}".encode() + b"\0")  # folder + file name, not the full path
        digest.update(read_text(path).encode("utf-8") + b"\0")
    return digest.hexdigest()[:12]


def report_fingerprint() -> str | None:
    """The prompt version the red-team report was made with, or None if there is no report."""
    try:
        match = re.search(r"Prompt version: `(\w+)`", REDTEAM_REPORT.read_text(encoding="utf-8"))
    except OSError:
        return None
    return match.group(1) if match else None


def main() -> None:
    current = fingerprint()
    print(f"Prompt version: {current}")
    for path in files():
        print(f"  {path.relative_to(BACKEND_DIR).as_posix()}")  # both folders are inside backend/ here
    if "--check-report" in sys.argv:
        tested = report_fingerprint()
        if tested == current:
            print("The red-team report matches the current prompts.")
        else:
            print(
                f"The red-team report is STALE (it was made with version {tested or 'unknown'}). "
                "Run: .venv\\Scripts\\python -m backend.redteam --repeat 2"
            )
            sys.exit(1)


if __name__ == "__main__":
    main()
