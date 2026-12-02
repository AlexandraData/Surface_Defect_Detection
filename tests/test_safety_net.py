"""The test setup's own guarantees (see conftest.py): tests can never touch real data or spend money."""
import pytest

from backend import ai, db
from conftest import REAL_ASK_CLAUDE


def test_tests_use_a_throwaway_database_never_the_real_one():
    url = str(db.engine.url)
    assert "backend/app.db" not in url.replace("\\", "/")
    if db.is_sqlite:
        assert "sdd_tests_" in url  # a temporary file
    else:
        assert db.engine.url.database and "test" in db.engine.url.database.lower()  # a PostgreSQL database named *test*


def test_the_paid_claude_api_cannot_be_called_by_accident():
    assert ai.ask_claude is not REAL_ASK_CLAUDE  # replaced by a stub
    with pytest.raises(RuntimeError, match="paid API"):
        ai.get_client()  # refuses to build a real client


def test_every_test_starts_with_empty_tables():
    from helpers import count_rows

    for model in (db.Analysis, db.Detection, db.Conversation, db.Message, db.UsageEvent):
        assert count_rows(model) == 0
