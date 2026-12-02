"""Alembic's run script. It uses the same tables and the same DATABASE_URL as the app (backend/db.py)."""
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine

from backend import db

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = db.Base.metadata


def _url() -> str:
    # backend/migrate.py can pass another database (the tests do); otherwise it is the app's own.
    return config.get_main_option("sqlalchemy.url") or db.DATABASE_URL


def run_migrations_offline() -> None:
    """Write the SQL instead of running it (alembic upgrade head --sql)."""
    context.configure(url=_url(), target_metadata=target_metadata, literal_binds=True, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = db.engine if _url() == db.DATABASE_URL else create_engine(_url())
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
