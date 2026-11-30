"""src/report_data.py: curve data and training history exported for the Analytics page (no GPU needed)."""
import csv

import numpy as np
import pytest

from src import report_data

PX = np.linspace(0, 1, 1000)  # Ultralytics evaluates 1,000 confidence values between 0 and 1


def curves(n_classes=2):
    p = np.vstack([np.linspace(0.2 + 0.1 * i, 1.0, 1000) for i in range(n_classes)])
    r = np.vstack([np.linspace(1.0, 0.0, 1000) for _ in range(n_classes)])
    f1 = 2 * p * r / (p + r + 1e-9)
    return p, r, f1


def test_threshold_rows_has_one_series_per_class_plus_all():
    p, r, f1 = curves()
    rows = report_data.threshold_rows(PX, p, r, f1, ["crazing", "scratches"])
    assert {row[0] for row in rows} == {"crazing", "scratches", "all"}
    assert len(rows) == 3 * 100  # every 10th of 1,000 points


def test_threshold_rows_all_is_the_mean_over_classes():
    p, r, f1 = curves()
    rows = report_data.threshold_rows(PX, p, r, f1, ["crazing", "scratches"])
    first = {row[0]: row for row in rows if row[1] == 0.0}
    assert first["all"][2] == pytest.approx((first["crazing"][2] + first["scratches"][2]) / 2, abs=1e-3)


def test_threshold_rows_confidence_runs_from_0_to_about_1_in_order():
    p, r, f1 = curves(1)
    rows = [row for row in report_data.threshold_rows(PX, p, r, f1, ["crazing"]) if row[0] == "crazing"]
    confidences = [row[1] for row in rows]
    assert confidences[0] == 0.0 and confidences == sorted(confidences) and 0.98 < confidences[-1] <= 1.0


def test_threshold_csv_round_trip(tmp_path):
    p, r, f1 = curves(1)
    path = tmp_path / "curves.csv"
    report_data.write_threshold_csv(path, report_data.threshold_rows(PX, p, r, f1, ["crazing"]))
    rows = list(csv.DictReader(open(path)))
    assert list(rows[0]) == report_data.THRESHOLD_HEADER
    assert float(rows[0]["recall"]) == pytest.approx(1.0, abs=1e-3)


def write_results_csv(path, header_padding=""):
    columns = ["epoch", "time", "train/box_loss", "train/cls_loss", "train/dfl_loss", "metrics/precision(B)", "metrics/recall(B)",
               "metrics/mAP50(B)", "metrics/mAP50-95(B)", "val/box_loss", "val/cls_loss", "val/dfl_loss", "lr/pg0"]
    with open(path, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow([header_padding + c + header_padding for c in columns])
        writer.writerow([1, 76.6, 1.85, 2.70, 1.78, 0.45, 0.30, 0.25, 0.10, 2.18, 3.14, 2.11, 0.0003])
        writer.writerow([2, 94.7, 1.78, 1.98, 1.73, 0.46, 0.40, 0.33, 0.13, 2.22, 2.46, 2.11, 0.0006])


def test_training_history_keeps_only_the_needed_columns_with_clean_names(tmp_path):
    write_results_csv(tmp_path / "results.csv")
    rows = report_data.training_history_rows(tmp_path / "results.csv")
    assert len(rows) == 2
    assert list(rows[0]) == list(report_data.TRAINING_COLUMNS.values())
    assert rows[1]["map50"] == "0.33" and rows[1]["train_cls_loss"] == "1.98"
    assert "time" not in rows[0] and "lr_pg0" not in rows[0]


def test_training_history_copes_with_padded_headers(tmp_path):
    write_results_csv(tmp_path / "results.csv", header_padding="  ")  # some Ultralytics versions pad the names
    assert report_data.training_history_rows(tmp_path / "results.csv")[0]["epoch"] == "1"


def test_training_history_csv_round_trip(tmp_path):
    write_results_csv(tmp_path / "results.csv")
    out = tmp_path / "history.csv"
    report_data.write_training_history_csv(out, report_data.training_history_rows(tmp_path / "results.csv"))
    assert [row["epoch"] for row in csv.DictReader(open(out))] == ["1", "2"]
