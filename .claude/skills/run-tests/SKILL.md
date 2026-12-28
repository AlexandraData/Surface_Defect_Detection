---
name: run-tests
description: Use after changing backend code, prompts, skills, the database, or the frontend, to choose and run the right tests, and when adding new tests.
---
The project has three kinds of checks. Pick by what changed, from cheapest to most expensive.

1. Python tests (`tests/`): free, about 8 seconds, no servers.
   - Run from the project root: `.venv\Scripts\python -m pytest`. Use `-m "not model"` to skip the two tests that run the real detector.
   - Run after any change to `backend/`, the prompts, the skills or the database.
2. Browser tests (`frontend/e2e/`): a few cents, and they need the running app.
   - Start the backend (`.venv\Scripts\uvicorn backend.main:app --reload`) and the frontend (`npm run dev` in `frontend/`), then run `npm run e2e` in `frontend/`.
   - Run after any change to the frontend or to an API the frontend uses. `E2E_SKIP_PAID=1` skips the paid parts.
   - They write into the local database and remove what they created. If a run is interrupted, run `.venv\Scripts\python frontend\e2e\cleanup.py` from the project root.
3. Red-team test (`python -m backend.redteam --repeat 2`): about $0.56, uses the real model. Use the `run-redteam` skill. Run it after prompt, skill or model changes.

GitHub Actions (`.github/workflows/ci.yml`) runs only level 1 plus the frontend lint and build, on every push and pull request. Levels 2 and 3 stay manual: they need the model weights or a real Claude key. Before pushing, run level 1 (and the frontend lint and build) yourself, so CI is not the first to find a problem. If CI fails and local passes, suspect a file that exists only on this machine (weights, `.env`, the database, the dataset) or a file name with different letter case (Linux is case-sensitive).

After changing `backend/db.py` or a query, also run level 1 on PostgreSQL (the server's database): start the throwaway container from the README's Tests section and set `TEST_DATABASE_URL`. CI does both. After changing a model, add an Alembic migration (a test fails if they differ).

After changing anything in `deploy/` (the server scripts, `compose.prod.yaml`, the IAM files), run the deploy tests and the linter, and add a test for what you changed:
`docker run --rm -v "$PWD:/src:ro" amazonlinux:2023 bash /src/deploy/tests/run.sh`, then `shellcheck -x -P SCRIPTDIR -s bash <files>` (CI runs it on all of them), then `pytest tests/test_deploy_files.py`. The backup and restore test needs the Docker stack running (see the comment at the top of `deploy/tests/backup-restore-integration.sh`). Never run the deploy scripts against a real server just to test them: the fakes in `deploy/tests/stubs/` exist for that. After ANY change to a script, run both deploy tests again (`run.sh` and the backup and restore test): one of them can break silently when the other is re-run alone. Files from GitHub and from Windows have no executable flag, so tests must `chmod +x` what they call by name, and scripts are run as `bash <script>`.

Rules for the Python tests:
- They must never spend money or touch real data. `tests/conftest.py` gives every test a throwaway database and a stubbed Claude, and refuses to build a real client. Do not work around that. To test the logic of `ai.ask_claude`, use the `real_ask_claude` fixture with a fake client.
- Put new tests next to the matching file in `tests/`. Use the helpers in `tests/helpers.py` and the fixtures in `tests/conftest.py`.
- Test files that change prompt or skill files must work on a COPY (a temporary folder, with `monkeypatch`), never on the real files, because a running server reloads them.
- When a bug is found, add a test that fails without the fix.

Rules for the browser tests:
- After a click, wait for the page to change (`appears`, `urlBecomes` in `e2e/helpers.mjs`). Do not read the page immediately, that is flaky.
- Record the browser id at the END of a test (`rememberClientId`), because the id only exists after the first request that needs it.
- Anything that writes data or costs money must be covered by the cleanup and mentioned in `e2e/README.md`.
- Every request a test makes must carry a remembered browser id (`rememberClientId` for the page, `testApiHeaders()` for the test's own `fetch` calls). A request without an id cannot be cleaned up by id and leaves rows in the real database.
- Charts: tests that read the text can pass while the picture is wrong (once, bars were drawn from counts on a percentage axis while every label and table was right). Also check the drawn geometry (bar lengths, stack totals), and open the screenshots in `e2e/screenshots/` and look at them. Waiting for the data matters too: section headings render before their charts do.

Report test results honestly: say what ran, what passed, what was skipped, and what is not covered.
