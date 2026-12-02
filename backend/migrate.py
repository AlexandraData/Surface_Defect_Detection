"""Bring the database to the latest version of the tables:  python -m backend.migrate

The server image runs this before it starts the API. Alembic remembers which migrations a database has
already had, so running it again does nothing. The migrations are in migrations/versions/.
(Local SQLite development does not need it: the app creates its own tables there.)
"""
from alembic import command
from alembic.config import Config

from backend.db import ROOT


def alembic_config(url: str | None = None) -> Config:
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "migrations"))
    if url:  # another database than the app's own (used by the tests); % must be doubled for the config parser
        config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return config


def upgrade_to_head(url: str | None = None) -> None:
    command.upgrade(alembic_config(url), "head")


if __name__ == "__main__":
    upgrade_to_head()
    print("Database is up to date.")
