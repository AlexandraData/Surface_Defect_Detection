"""Delete the data the browser tests created (chats, analyses, usage records), by browser id.

The browser tests use the real local backend, so they write into its database. Each test remembers the
browser ids it used in e2e/.client_ids.json, and this script removes exactly those rows (and nothing else).

Run from the project root:
    .venv\\Scripts\\python frontend\\e2e\\cleanup.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from sqlalchemy import delete, select, func  # noqa: E402

from backend.db import Analysis, Conversation, SessionLocal, UsageEvent, init_db  # noqa: E402

IDS_FILE = Path(__file__).with_name(".client_ids.json")


def main() -> None:
    if not IDS_FILE.exists():
        print("Nothing to clean up (no .client_ids.json).")
        return
    ids = json.loads(IDS_FILE.read_text(encoding="utf-8"))
    init_db()
    with SessionLocal() as session:
        before = {
            "conversations": session.scalar(select(func.count()).select_from(Conversation).where(Conversation.client_id.in_(ids))),
            "analyses": session.scalar(select(func.count()).select_from(Analysis).where(Analysis.client_id.in_(ids))),
            "usage events": session.scalar(select(func.count()).select_from(UsageEvent).where(UsageEvent.client_id.in_(ids))),
        }
        # Messages and detections go with them (ON DELETE CASCADE).
        session.execute(delete(Conversation).where(Conversation.client_id.in_(ids)))
        session.execute(delete(Analysis).where(Analysis.client_id.in_(ids)))
        session.execute(delete(UsageEvent).where(UsageEvent.client_id.in_(ids)))
        session.commit()
    IDS_FILE.unlink()
    print(f"Removed test data for {len(ids)} browser id(s): " + ", ".join(f"{n} {name}" for name, n in before.items()))


if __name__ == "__main__":
    main()
