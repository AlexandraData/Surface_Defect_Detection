"""The database migrations (migrations/versions/) and the server's rules about them."""
import re
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

from backend import db
from backend.migrate import alembic_config, upgrade_to_head

ROOT = Path(__file__).resolve().parent.parent


def _sqlite_url(tmp_path) -> str:
    return f"sqlite:///{(tmp_path / 'migrated.db').as_posix()}"


def test_migrations_build_exactly_the_tables_of_the_models(tmp_path):
    """If someone changes a model in db.py and forgets the migration, this fails (and the server would break)."""
    url = _sqlite_url(tmp_path)
    upgrade_to_head(url)
    with sa.create_engine(url).connect() as connection:
        differences = compare_metadata(MigrationContext.configure(connection, opts={"compare_type": True}), db.Base.metadata)
    assert differences == [], f"models and migrations differ: {differences}"


def test_migrations_create_the_five_tables(tmp_path):
    url = _sqlite_url(tmp_path)
    upgrade_to_head(url)
    tables = set(sa.inspect(sa.create_engine(url)).get_table_names())
    assert tables == {"analyses", "detections", "conversations", "messages", "usage_events", "alembic_version"}


def test_running_the_migrations_twice_changes_nothing(tmp_path):
    url = _sqlite_url(tmp_path)
    upgrade_to_head(url)
    first = sa.inspect(sa.create_engine(url)).get_table_names()
    upgrade_to_head(url)  # the server runs this on every start
    assert sa.inspect(sa.create_engine(url)).get_table_names() == first


def test_migrations_can_be_undone(tmp_path):
    url = _sqlite_url(tmp_path)
    upgrade_to_head(url)
    command.downgrade(alembic_config(url), "base")
    assert sa.inspect(sa.create_engine(url)).get_table_names() == ["alembic_version"]


def test_a_server_database_that_was_not_migrated_refuses_to_start(tmp_path, monkeypatch):
    """The API must not create tables on a server database by itself: it stops and says what to run."""
    empty = sa.create_engine(_sqlite_url(tmp_path))
    monkeypatch.setattr(db, "engine", empty)
    monkeypatch.setattr(db, "is_sqlite", False)  # pretend it is PostgreSQL
    with pytest.raises(RuntimeError, match="backend.migrate"):
        db.init_db()
    assert sa.inspect(empty).get_table_names() == []  # and it created nothing


def _names(path: Path) -> set[str]:
    """Package names in a requirements file (no versions, extras or comments)."""
    names = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.split("#")[0].strip()
        if line and not line.startswith("-"):
            names.add(re.split(r"[\[<>=!~ ;]", line)[0].lower().replace("_", "-"))
    return names


def test_the_server_packages_are_a_subset_of_the_full_requirements():
    """requirements-serve.txt (the Docker image) must not need anything that requirements.txt does not list."""
    assert _names(ROOT / "requirements-serve.txt") <= _names(ROOT / "requirements.txt")
