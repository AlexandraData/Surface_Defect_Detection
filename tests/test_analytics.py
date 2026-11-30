"""GET /analytics/model and /analytics/dataset (backend/analytics.py): read-only data from reports/."""
import csv
import json
import shutil
import time

import pytest

from backend import analytics, limits
from helpers import ROOT

REPORTS = ROOT / "reports"
MODEL_FILES = ["test_metrics.csv", "test_error_analysis.csv", "test_threshold_curves.csv", "training_history.csv"]

pytestmark = pytest.mark.skipif(
    not all((REPORTS / n).exists() for n in [*MODEL_FILES, "dataset_stats.json"]),
    reason="the report files have not been generated (python src/evaluate.py, python src/dataset_stats.py)",
)


@pytest.fixture(autouse=True)
def fresh_cache():
    analytics._cache.clear()


@pytest.fixture
def reports_copy(tmp_path, monkeypatch):
    """A copy of the report files that a test may change or delete (the real ones are never touched)."""
    for name in [*MODEL_FILES, "dataset_stats.json"]:
        shutil.copy(REPORTS / name, tmp_path / name)
    monkeypatch.setattr(analytics, "REPORTS_DIR", tmp_path)
    return tmp_path


def read_csv(name):
    return list(csv.DictReader(open(REPORTS / name)))


# ---- /analytics/model ----------------------------------------------------------------------------------

def test_model_metrics_match_the_csv(api):
    body = api.get("/analytics/model").json()
    expected = read_csv("test_metrics.csv")
    assert [m["class"] for m in body["metrics"]] == [row["class"] for row in expected]
    for got, row in zip(body["metrics"], expected):
        assert (got["precision"], got["recall"], got["map50"], got["map50_95"]) == (
            float(row["precision"]), float(row["recall"]), float(row["mAP50"]), float(row["mAP50-95"]))
    assert body["metrics"][-1]["class"] == "all"


def test_every_real_defect_is_accounted_for_exactly_once(api):
    outcomes = api.get("/analytics/model").json()["outcomes"]
    assert len(outcomes) == 6
    for entry in outcomes:
        assert entry["detected"] + entry["missed"] + entry["wrong"] == entry["total"] > 0
        assert sum(entry["wrong_as"].values()) == entry["wrong"]
    rows = read_csv("test_error_analysis.csv")
    for entry in outcomes:  # the same numbers as the CSV
        own = [r for r in rows if r["true_class"] == entry["class"]]
        assert entry["detected"] == next(int(r["boxes"]) for r in own if r["predicted_as"] == entry["class"])
        assert entry["missed"] == next(int(r["boxes"]) for r in own if r["predicted_as"].startswith("missed"))


def test_threshold_curves_are_complete_and_consistent(api):
    thresholds = api.get("/analytics/model").json()["thresholds"]
    assert thresholds["default_cutoff"] == 0.25
    assert set(thresholds["series"]) == {"all", "crazing", "inclusion", "patches", "pitted_surface", "rolled-in_scale", "scratches"}
    for name, s in thresholds["series"].items():
        assert len(s["confidence"]) == len(s["precision"]) == len(s["recall"]) == len(s["f1"]) > 50
        assert all(0 <= v <= 1 for key in ("precision", "recall", "f1") for v in s[key])
        assert s["confidence"] == sorted(s["confidence"])
        assert thresholds["best_f1"][name]["f1"] == max(s["f1"])


def test_recall_in_the_curve_agrees_with_the_error_analysis_at_the_default_cutoff(api):
    """Two independent exports of the same evaluation must tell the same story (crazing recall at 0.25)."""
    body = api.get("/analytics/model").json()
    crazing = body["thresholds"]["series"]["crazing"]
    at_cutoff = crazing["recall"][crazing["confidence"].index(0.25)]
    outcome = next(o for o in body["outcomes"] if o["class"] == "crazing")
    assert at_cutoff == pytest.approx(outcome["detected"] / outcome["total"], abs=0.01)


def test_training_history_and_best_epoch(api):
    body = api.get("/analytics/model").json()
    epochs = [row["epoch"] for row in body["training"]]
    assert epochs == list(range(1, len(epochs) + 1))
    assert body["best_epoch"] in epochs
    assert set(body["training"][0]) >= {"train_box_loss", "val_box_loss", "map50", "map50_95"}


def test_responses_can_be_cached_by_the_browser(api):
    assert "max-age" in api.get("/analytics/model").headers["cache-control"]
    assert "max-age" in api.get("/analytics/dataset").headers["cache-control"]


# ---- /analytics/dataset ----------------------------------------------------------------------------------

def test_dataset_endpoint_returns_the_stats_file(api):
    assert api.get("/analytics/dataset").json() == json.loads((REPORTS / "dataset_stats.json").read_text())


# ---- missing files, changed files, limits, privacy -------------------------------------------------------

@pytest.mark.parametrize("path, hint", [("/analytics/model", "src/evaluate.py"), ("/analytics/dataset", "src/dataset_stats.py")])
def test_missing_report_files_give_a_helpful_404(api, reports_copy, path, hint):
    for f in reports_copy.iterdir():
        f.unlink()
    response = api.get(path)
    assert response.status_code == 404 and hint in response.json()["detail"]
    assert str(reports_copy) not in response.json()["detail"]  # no local paths in the message


def test_a_changed_file_is_picked_up_without_a_restart(api, reports_copy):
    first = api.get("/analytics/model").json()["metrics"][0]["recall"]
    path = reports_copy / "test_metrics.csv"
    time.sleep(0.05)
    path.write_text(path.read_text().replace(",0.289,", ",0.5,", 1))
    assert first == 0.289 and api.get("/analytics/model").json()["metrics"][0]["recall"] == 0.5


def test_analytics_views_are_rate_limited(api, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "analytics", (2, 1000))
    assert [api.get("/analytics/dataset", headers={"X-Client-Id": "11111111-2222-4333-8444-555555555555"}).status_code for _ in range(3)] == [200, 200, 429]


def test_nothing_about_visitors_is_returned(api):
    text = api.get("/analytics/model").text + api.get("/analytics/dataset").text
    for forbidden in ("client_id", "ip_hash", "conversation", "message"):
        assert forbidden not in text
