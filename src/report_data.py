"""Turn evaluation and training output into small CSV files for the Analytics page.

Kept free of heavy imports (no torch, no ultralytics), so it can be tested without a GPU.
Used by src/evaluate.py.
"""
import csv
from pathlib import Path

THRESHOLD_HEADER = ["class", "confidence", "precision", "recall", "f1"]

# results.csv column (written by Ultralytics during training) -> column in reports/training_history.csv
TRAINING_COLUMNS = {
    "epoch": "epoch",
    "train/box_loss": "train_box_loss",
    "train/cls_loss": "train_cls_loss",
    "train/dfl_loss": "train_dfl_loss",
    "val/box_loss": "val_box_loss",
    "val/cls_loss": "val_cls_loss",
    "val/dfl_loss": "val_dfl_loss",
    "metrics/precision(B)": "precision",
    "metrics/recall(B)": "recall",
    "metrics/mAP50(B)": "map50",
    "metrics/mAP50-95(B)": "map50_95",
}


def threshold_rows(px, p_curve, r_curve, f1_curve, class_names, step=10):
    """Precision, recall and F1 against the confidence threshold: one series per class, plus "all"
    (the mean over classes, which is what Ultralytics plots as "all classes").

    Ultralytics computes 1,000 points between confidence 0 and 1. Keeping every `step`-th point
    (about 100) is plenty for a chart. The curve arrays have one row per class, in `class_names` order.
    """
    series = [(name, p_curve[i], r_curve[i], f1_curve[i]) for i, name in enumerate(class_names)]
    series.append(("all", p_curve.mean(0), r_curve.mean(0), f1_curve.mean(0)))
    rows = []
    for name, precision, recall, f1 in series:
        for j in range(0, len(px), step):
            rows.append([name, round(float(px[j]), 3), round(float(precision[j]), 4), round(float(recall[j]), 4), round(float(f1[j]), 4)])
    return rows


def write_threshold_csv(path: Path, rows) -> None:
    with open(path, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(THRESHOLD_HEADER)
        writer.writerows(rows)


def training_history_rows(results_csv: Path) -> list[dict]:
    """The columns the Analytics page needs from a training run's results.csv, one dict per epoch."""
    with open(results_csv, newline="") as f:
        reader = csv.DictReader(f)
        rows = []
        for raw in reader:
            clean = {key.strip(): value for key, value in raw.items()}  # some versions pad the headers with spaces
            rows.append({new: clean[old] for old, new in TRAINING_COLUMNS.items()})
    return rows


def write_training_history_csv(path: Path, rows: list[dict]) -> None:
    with open(path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(TRAINING_COLUMNS.values()))
        writer.writeheader()
        writer.writerows(rows)
