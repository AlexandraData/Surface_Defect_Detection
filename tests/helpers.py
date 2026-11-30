"""Small helpers shared by the tests (plain functions, no fixtures)."""
import uuid
from pathlib import Path

from sqlalchemy import func, select

from backend import db

ROOT = Path(__file__).resolve().parent.parent
WEIGHTS = ROOT / "models" / "yolo11s_best.pt"
EXAMPLE_IMAGE = ROOT / "frontend" / "public" / "examples" / "patches.jpg"

SAMPLE_DETECTIONS = [
    ("crazing", 0.32, (53, 253, 294, 402)),
    ("crazing", 0.27, (49, 253, 212, 362)),
    ("inclusion", 0.08, (300, 20, 340, 60)),
]


def new_client_id() -> str:
    return str(uuid.uuid4())


def headers_for(client_id: str) -> dict:
    return {"X-Client-Id": client_id}


def make_analysis(client_id: str | None, detections=None) -> str:
    """Store an analysis directly in the database and return its id."""
    with db.SessionLocal() as session:
        analysis = db.Analysis(client_id=client_id, width=416, height=416, conf=0.05, inference_ms=50.0)
        for cls, conf, box in detections or SAMPLE_DETECTIONS:
            analysis.detections.append(db.Detection(class_name=cls, confidence=conf, x1=box[0], y1=box[1], x2=box[2], y2=box[3]))
        session.add(analysis)
        session.commit()
        return analysis.id


def image_dict(*classes: str) -> dict:
    """An analysis as the AI code sees it, with one detection per class given."""
    return {
        "width": 416,
        "height": 416,
        "conf": 0.05,
        "detections": [{"class": c, "confidence": 0.5, "box": [10, 20, 110, 120]} for c in classes],
    }


def count_rows(model, **where) -> int:
    with db.SessionLocal() as session:
        query = select(func.count()).select_from(model)
        for key, value in where.items():
            query = query.where(getattr(model, key) == value)
        return session.scalar(query)
