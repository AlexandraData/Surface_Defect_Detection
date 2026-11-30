"""Read-only data for the Analytics page: how well the model works, and what the dataset looks like.

Everything here comes from files in reports/ that the evaluation and statistics scripts write:
    test_metrics.csv, test_error_analysis.csv, test_threshold_curves.csv, training_history.csv  (src/evaluate.py)
    dataset_stats.json                                                                        (src/dataset_stats.py)
The files are committed, so this works on a server that has neither the dataset nor a GPU.

Only aggregate numbers about the model and the dataset are returned: nothing about visitors, chats or images.
"""
import csv
import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from backend.chats import client_id_optional
from backend.db import get_db
from backend.limits import check_and_record

ROOT = Path(__file__).resolve().parent.parent
REPORTS_DIR = ROOT / "reports"
DEFAULT_CUTOFF = 0.25  # the confidence cut-off the app uses by default
CACHE_HEADER = "public, max-age=300"  # these files only change when the evaluation is re-run

router = APIRouter(prefix="/analytics")

_cache: dict[str, tuple[tuple, dict]] = {}  # name -> (file modification times, result)


def _cached(name: str, files: list[Path], build, missing_hint: str) -> dict:
    """build() is only run again when one of the files changed. A missing file is a clear 404."""
    try:
        stamp = tuple(f.stat().st_mtime_ns for f in files)
    except OSError:
        raise HTTPException(404, f"The report files for this chart are missing. {missing_hint}") from None
    cached = _cache.get(name)
    if cached is None or cached[0] != stamp:
        _cache[name] = (stamp, build())
    return _cache[name][1]


def _read_csv(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def build_model_analytics() -> dict:
    metrics = [
        {
            "class": row["class"],
            "precision": float(row["precision"]),
            "recall": float(row["recall"]),
            "map50": float(row["mAP50"]),
            "map50_95": float(row["mAP50-95"]),
        }
        for row in _read_csv(REPORTS_DIR / "test_metrics.csv")
    ]

    # What happened to each real defect: found with the right class, missed, or found as another class.
    outcomes = {}
    for row in _read_csv(REPORTS_DIR / "test_error_analysis.csv"):
        entry = outcomes.setdefault(row["true_class"], {"class": row["true_class"], "detected": 0, "missed": 0, "wrong": 0, "wrong_as": {}})
        boxes = int(row["boxes"])
        if row["predicted_as"] == row["true_class"]:
            entry["detected"] += boxes
        elif row["predicted_as"].startswith("missed"):
            entry["missed"] += boxes
        elif boxes:
            entry["wrong"] += boxes
            entry["wrong_as"][row["predicted_as"]] = boxes
    for entry in outcomes.values():
        entry["total"] = entry["detected"] + entry["missed"] + entry["wrong"]

    # Precision, recall and F1 against the confidence threshold, one series per class and "all".
    series: dict[str, dict[str, list]] = {}
    for row in _read_csv(REPORTS_DIR / "test_threshold_curves.csv"):
        s = series.setdefault(row["class"], {"confidence": [], "precision": [], "recall": [], "f1": []})
        for key in s:
            s[key].append(float(row[key]))
    best_f1 = {}
    for name, s in series.items():
        i = max(range(len(s["f1"])), key=lambda k: s["f1"][k])  # first maximum
        best_f1[name] = {"confidence": s["confidence"][i], "f1": s["f1"][i]}

    training = [{key: float(value) for key, value in row.items()} for row in _read_csv(REPORTS_DIR / "training_history.csv")]
    # Ultralytics keeps the epoch with the best "fitness": 10% mAP50 + 90% mAP50-95.
    best_epoch = int(max(training, key=lambda r: 0.1 * r["map50"] + 0.9 * r["map50_95"])["epoch"]) if training else None

    return {
        "metrics": metrics,
        "outcomes": list(outcomes.values()),
        "thresholds": {"default_cutoff": DEFAULT_CUTOFF, "series": series, "best_f1": best_f1},
        "training": training,
        "best_epoch": best_epoch,
    }


def build_dataset_analytics() -> dict:
    return json.loads((REPORTS_DIR / "dataset_stats.json").read_text(encoding="utf-8"))


@router.get("/model")
def model_analytics(
    request: Request,
    response: Response,
    client_id: str | None = Depends(client_id_optional),
    db: Session = Depends(get_db),
):
    """Test-set results of the trained model: metrics per class, outcomes, threshold curves, training history."""
    check_and_record(db, request, client_id, "analytics")
    files = [REPORTS_DIR / n for n in ("test_metrics.csv", "test_error_analysis.csv", "test_threshold_curves.csv", "training_history.csv")]
    result = _cached("model", files, build_model_analytics, "Run: python src/evaluate.py")
    response.headers["Cache-Control"] = CACHE_HEADER
    return result


@router.get("/dataset")
def dataset_analytics(
    request: Request,
    response: Response,
    client_id: str | None = Depends(client_id_optional),
    db: Session = Depends(get_db),
):
    """Statistics of the NEU-DET dataset: boxes per class and split, box sizes, where the boxes lie."""
    check_and_record(db, request, client_id, "analytics")
    result = _cached("dataset", [REPORTS_DIR / "dataset_stats.json"], build_dataset_analytics, "Run: python src/dataset_stats.py")
    response.headers["Cache-Control"] = CACHE_HEADER
    return result
