---
name: change-prompts-or-skills
description: Use when editing a file in backend/prompts or backend/skills, or when adding a new skill for the AI chat.
---
The text the AI is told lives in files, not in Python code:
- `backend/prompts/*.md`: prompts and shared fragments. Placeholders are `{{name}}`. The loader is `backend/prompts.py`.
- `backend/skills/<name>/SKILL.md`: skills. The loader is `backend/skills.py`, which documents the format.

Editing:
- Change the files, not the Python. Saved edits are picked up without restarting the server.
- Do not copy numbers into prompts or skills. Metrics come from `reports/test_metrics.csv` through the `{{metrics_table}}` placeholder. Describe behaviour in words ("weakest class") so it stays true after a re-evaluation.
- Skills are trusted, our own files. Never add a way for users to supply or change skill text. User text may only choose which trusted sections are included.

Skill front matter (all fields required): `name` (equal to the folder name), `description` (a trigger that starts with "Use when ..."), `owner`, `version` (like 1.0.0), `inject` (`always` or `by-class`).
- Bump `version` whenever the content changes.
- A `by-class` skill has only `## General` and `## <class name>` sections, using the exact class names (crazing, inclusion, patches, pitted_surface, rolled-in_scale, scratches).
- Prompt and skill text counts as input tokens on every chat message (roughly 4 characters per token). Keep it short.

After any change:
1. `.venv\Scripts\python -m backend.prompts` prints the new prompt version and the files it covers. A malformed file gives a clear error.
2. Run the Python tests (`.venv\Scripts\python -m pytest`, free and fast). Some of them check the prompt text itself (for example that the safety rules are still there), so update them when you change that wording on purpose. A new skill needs tests in `tests/test_skills.py` if it adds new behaviour.
3. Run the red-team test (use the `run-redteam` skill). A new skill needs red-team cases for it in `backend/redteam.py`: one attack that tries to abuse it and one normal question that must use it.
4. Update README.md ("Prompts and skills") and DEV.md if behaviour changed (use the `update-dev-log` skill).
