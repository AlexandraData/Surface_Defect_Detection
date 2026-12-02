"""Database layer: tables and sessions (SQLAlchemy).

Locally this is a SQLite file (backend/app.db, git-ignored, created on first start).
For the cloud, set DATABASE_URL (e.g. postgresql+psycopg://user:password@host/dbname);
nothing else in the code needs to change.

What is stored: detection results (analyses + detections) and chats (conversations +
messages). Images are never stored.
"""
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import (
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    create_engine,
    delete,
    event,
    inspect,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DATABASE_URL = os.environ.get("DATABASE_URL", f"sqlite:///{(ROOT / 'backend' / 'app.db').as_posix()}")
RETENTION_DAYS = int(os.environ.get("RETENTION_DAYS", "90"))  # chats not touched for this long are deleted

is_sqlite = DATABASE_URL.startswith("sqlite")
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if is_sqlite else {},  # FastAPI uses several threads
    pool_pre_ping=True,
)

if is_sqlite:

    @event.listens_for(engine, "connect")
    def _sqlite_settings(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")  # SQLite ignores foreign keys (and cascades) unless asked
        cursor.execute("PRAGMA journal_mode=WAL")  # readers do not block the writer
        cursor.close()


SessionLocal = sessionmaker(engine, expire_on_commit=False)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    pass


class Analysis(Base):
    """One run of the detector on one image (the image itself is not stored)."""

    __tablename__ = "analyses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    client_id: Mapped[str | None] = mapped_column(String(36), index=True)  # anonymous browser id
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    conf: Mapped[float] = mapped_column(Float)  # lowest confidence that was kept
    inference_ms: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    detections: Mapped[list["Detection"]] = relationship(
        back_populates="analysis", cascade="all, delete-orphan", order_by="Detection.confidence.desc()"
    )


class Detection(Base):
    """One box found in an analysis (one row per box, so analytics can use plain SQL)."""

    __tablename__ = "detections"

    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[str] = mapped_column(ForeignKey("analyses.id", ondelete="CASCADE"), index=True)
    class_name: Mapped[str] = mapped_column(String(32), index=True)
    confidence: Mapped[float] = mapped_column(Float)
    x1: Mapped[float] = mapped_column(Float)
    y1: Mapped[float] = mapped_column(Float)
    x2: Mapped[float] = mapped_column(Float)
    y2: Mapped[float] = mapped_column(Float)

    analysis: Mapped[Analysis] = relationship(back_populates="detections")


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    client_id: Mapped[str] = mapped_column(String(36), index=True)
    title: Mapped[str] = mapped_column(String(80))
    # The image this chat is about; deleting the analysis keeps the chat.
    analysis_id: Mapped[str | None] = mapped_column(ForeignKey("analyses.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    analysis: Mapped[Analysis | None] = relationship()
    messages: Mapped[list["Message"]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan", order_by="Message.id"
    )


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (Index("ix_messages_conversation_id_id", "conversation_id", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(String(9))  # 'user' or 'assistant'
    content: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    conversation: Mapped[Conversation] = relationship(back_populates="messages")


class UsageEvent(Base):
    """One request to a limited endpoint. Used for rate limits and for the daily spending budget.
    The IP address is stored only as a salted hash."""

    __tablename__ = "usage_events"
    __table_args__ = (Index("ix_usage_events_endpoint_created", "endpoint", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[str | None] = mapped_column(String(36), index=True)
    ip_hash: Mapped[str] = mapped_column(String(32), index=True)
    endpoint: Mapped[str] = mapped_column(String(16))  # 'chat', 'summarize' or 'predict'
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)  # filled in after Claude answers
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)
    prompt_version: Mapped[str | None] = mapped_column(String(12))  # which prompt and skill text produced the answer
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# SQLite (local development): create_all() creates missing tables but never changes existing ones, so new
# nullable columns are added here. A server database (PostgreSQL) does not use this: its tables are created
# and changed by the Alembic migrations in migrations/versions/ (python -m backend.migrate).
NEW_COLUMNS = [("usage_events", "prompt_version", "VARCHAR(12)")]


def _add_missing_columns() -> None:
    existing_tables = set(inspect(engine).get_table_names())
    for table, column, sql_type in NEW_COLUMNS:  # names come from the list above, never from users
        if table in existing_tables and column not in {c["name"] for c in inspect(engine).get_columns(table)}:
            with engine.begin() as connection:
                connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {sql_type}"))


def init_db() -> None:
    """SQLite: create the tables if they do not exist yet, and add columns that older databases lack.
    Any other database: the tables must already exist (python -m backend.migrate), otherwise stop with a clear message."""
    if is_sqlite:
        Base.metadata.create_all(engine)
        _add_missing_columns()
    elif "alembic_version" not in inspect(engine).get_table_names():
        raise RuntimeError("The database has not been migrated. Run: python -m backend.migrate")


def get_db():
    """FastAPI dependency: one database session per request."""
    with SessionLocal() as session:
        yield session


def purge_old_conversations(session: Session, days: int = RETENTION_DAYS) -> int:
    """Delete chats untouched for `days` days. Analyses are kept (they contain no text).
    The database removes the messages itself (ON DELETE CASCADE)."""
    cutoff = utcnow() - timedelta(days=days)
    result = session.execute(delete(Conversation).where(Conversation.updated_at < cutoff))
    session.commit()
    return result.rowcount


USAGE_RETENTION_DAYS = int(os.environ.get("USAGE_RETENTION_DAYS", "30"))  # usage events are only needed short-term


def purge_old_usage(session: Session, days: int = USAGE_RETENTION_DAYS) -> int:
    """Delete usage events (they carry hashed IPs) once they are too old to matter for limits."""
    cutoff = utcnow() - timedelta(days=days)
    result = session.execute(delete(UsageEvent).where(UsageEvent.created_at < cutoff))
    session.commit()
    return result.rowcount


_last_purge = 0.0


def purge_if_due(session: Session, every_seconds: int = 3600) -> None:
    """Run the purges at most once per hour, whenever somebody lists their chats."""
    global _last_purge
    if time.monotonic() - _last_purge >= every_seconds:
        _last_purge = time.monotonic()
        purge_old_conversations(session)
        purge_old_usage(session)


def aware(dt: datetime) -> datetime:
    """SQLite hands datetimes back without a time zone; everything we store is UTC."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def iso(dt: datetime) -> str:
    """ISO timestamp in UTC."""
    return aware(dt).isoformat()
