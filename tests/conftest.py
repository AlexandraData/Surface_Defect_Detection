"""Shared setup for the tests.

Safety rules built in here, so a test can never do these things by accident:
  * The database is a throwaway SQLite file, never backend/app.db (or a PostgreSQL database named *test*, see below).
  * The paid Claude API is never called. `ai.ask_claude` is replaced by a stub for every test, and
    `ai.get_client` refuses to build a real client. (Tests of ask_claude's own logic use the
    `real_ask_claude` fixture together with a fake client.)
  * Usage limits and other settings are restored after every test.

Checks with the real model live elsewhere: `python -m backend.redteam` (costs money) and frontend/e2e (browser).
"""
import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

# Must happen before any `backend` module is imported: db.py reads DATABASE_URL when it loads.
# Normally a throwaway SQLite file. To run the same tests on PostgreSQL (what the server uses), set
# TEST_DATABASE_URL, e.g. postgresql+psycopg://user:password@localhost:5433/sdd_test. Every test EMPTIES all the
# tables, so the database name must contain "test": it can never be a real database by accident.
_TEMP_DIR = tempfile.mkdtemp(prefix="sdd_tests_")
_TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
if _TEST_DATABASE_URL and "test" not in _TEST_DATABASE_URL.rsplit("/", 1)[-1].lower():
    raise RuntimeError("TEST_DATABASE_URL must point to a database whose name contains 'test'. The tests empty its tables.")
os.environ["DATABASE_URL"] = _TEST_DATABASE_URL or f"sqlite:///{(Path(_TEMP_DIR) / 'test.db').as_posix()}"
sys.path.insert(0, str(ROOT))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend import ai, chats, db, limits  # noqa: E402

REAL_ASK_CLAUDE = ai.ask_claude  # kept so tests of its own logic can put it back


class ClaudeStub:
    """Stands in for ai.ask_claude: records what it was asked and returns a fixed answer."""

    def __init__(self):
        self.calls = []  # [{system, messages, max_tokens}]
        self.reply = ai.Reply("stub reply", 1000, 200)  # 1000 in + 200 out = $0.004 at the Sonnet 5.5 price

    def __call__(self, system, messages, max_tokens, cut_note=""):
        self.calls.append({"system": system, "messages": messages, "max_tokens": max_tokens})
        return self.reply


@pytest.fixture(scope="session", autouse=True)
def _create_tables():
    if not db.is_sqlite:  # a server database gets its tables from the migrations, as on the server
        from backend.migrate import upgrade_to_head

        upgrade_to_head()
    db.init_db()


@pytest.fixture(autouse=True)
def claude(monkeypatch):
    """Empty tables, a stubbed Claude, and default limits for every test. Returns the stub."""
    with db.SessionLocal() as session:
        for table in reversed(db.Base.metadata.sorted_tables):
            session.execute(table.delete())
        session.commit()

    stub = ClaudeStub()

    def no_real_client():
        raise RuntimeError("A test tried to create a real Claude client. Tests must never call the paid API.")

    monkeypatch.setattr(ai, "ask_claude", stub)
    monkeypatch.setattr(ai, "get_client", no_real_client)
    monkeypatch.setattr(limits, "LIMITS", dict(limits.LIMITS))
    monkeypatch.setattr(limits, "DAILY_BUDGET_USD", limits.DAILY_BUDGET_USD)
    monkeypatch.setattr(limits, "MAX_CONVERSATIONS_PER_CLIENT", limits.MAX_CONVERSATIONS_PER_CLIENT)
    monkeypatch.setattr(limits, "TRUST_PROXY_HEADERS", False)
    return stub


@pytest.fixture
def real_ask_claude(monkeypatch):
    """Use the real `ai.ask_claude` (its logic); the test supplies a fake client through `ai.get_client`."""
    monkeypatch.setattr(ai, "ask_claude", REAL_ASK_CLAUDE)


@pytest.fixture
def chat_client():
    """The chat endpoints only (no detector model needed)."""
    app = FastAPI()
    app.include_router(chats.router)
    return TestClient(app)


@pytest.fixture
def api():
    """The full app WITHOUT its startup, so no detector is loaded: /summarize, /predict limits, CORS."""
    from backend.main import app  # imported here: it pulls in torch and ultralytics, which is slow

    app.state.model = None
    app.state.error = "no model in tests"
    app.state.weights = Path("none.pt")
    return TestClient(app)


@pytest.fixture(scope="module")
def api_with_model():
    """The full app WITH startup: loads the trained detector. Skipped when the weights are missing."""
    from helpers import WEIGHTS

    if not WEIGHTS.exists():
        pytest.skip("trained weights (models/yolo11s_best.pt) are not available")
    from backend.main import app

    with TestClient(app) as client:
        yield client
