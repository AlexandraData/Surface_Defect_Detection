"""src/dataset_stats.py on small synthetic label files, plus a consistency check of the committed result."""
import json

import pytest

from src import dataset_stats

NAMES = ["crazing", "inclusion", "patches", "pitted_surface", "rolled-in_scale", "scratches"]


def label_file(folder, name, lines):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{name}.txt"
    path.write_text("\n".join(lines) + "\n")
    return path


@pytest.fixture
def labels(tmp_path):
    return {
        "train": [
            label_file(tmp_path / "train", "a", ["0 0.5 0.5 0.5 0.4", "0 0.5 0.5 0.5 0.4"]),  # an exact duplicate line
            label_file(tmp_path / "train", "b", ["1 0.1 0.1 0.1 0.1", "5 0.9 0.9 0.2 0.2"]),  # two classes in one image
        ],
        "valid": [label_file(tmp_path / "valid", "c", ["1 0.99 0.01 0.1 0.1"])],
        "test": [label_file(tmp_path / "test", "d", ["0 1.0 1.0 0.3 0.3"])],  # a centre exactly on the edge
    }


def test_counts_per_class_and_split_ignore_duplicate_lines(labels):
    stats = dataset_stats.compute_stats(labels, NAMES)
    assert stats["counts"]["crazing"] == {"train": 1, "valid": 0, "test": 1}  # the duplicate was not counted
    assert stats["counts"]["inclusion"] == {"train": 1, "valid": 1, "test": 0}
    assert stats["counts"]["patches"] == {"train": 0, "valid": 0, "test": 0}


def test_images_and_multi_class_images(labels):
    stats = dataset_stats.compute_stats(labels, NAMES)
    assert stats["images"] == {"train": 2, "valid": 1, "test": 1}
    assert stats["multi_class_images"] == 1  # only "b" has two classes


def test_box_size_is_a_percentage_of_the_image(labels):
    size = dataset_stats.compute_stats(labels, NAMES)["box_size"]["crazing"]
    assert size["n"] == 2
    # the box 0.5 wide and 0.4 high covers 0.5 * 0.4 = 20% of the image (a past bug gave 2,000)
    assert size["area_pct"]["max"] == pytest.approx(20.0)
    assert size["width_pct"]["max"] == pytest.approx(50.0) and size["height_pct"]["max"] == pytest.approx(40.0)
    assert size["area_pct"]["min"] == pytest.approx(9.0)  # 0.3 * 0.3


def test_classes_without_boxes_have_no_size_entry(labels):
    assert "patches" not in dataset_stats.compute_stats(labels, NAMES)["box_size"]


def test_summary_has_the_expected_percentiles():
    result = dataset_stats.summary([1, 2, 3, 4, 5])
    assert list(result) == list(dataset_stats.PERCENTILES) and result["median"] == 3 and result["min"] == 1 and result["max"] == 5


def test_centre_grid_places_boxes_and_clamps_the_edge(labels):
    centers = dataset_stats.compute_stats(labels, NAMES)["centers"]
    grid, last = centers["grid"], dataset_stats.GRID - 1
    assert centers["all"][8][8] == 1  # the box centred at (0.5, 0.5)
    assert centers["all"][14][14] == 1  # (0.9, 0.9): 0.9 * 16 = 14.4, so cell 14
    assert centers["all"][last][last] == 1  # (1.0, 1.0) is exactly on the edge: clamped into the last cell, not cell 16
    assert centers["all"][0][last] == 1  # (0.99, 0.01)
    assert sum(map(sum, centers["all"])) == 5  # 1 (file a, duplicate ignored) + 2 (b) + 1 (c) + 1 (d)
    assert sum(map(sum, centers["by_class"]["inclusion"])) == 2


def test_the_committed_result_is_consistent_with_itself():
    path = dataset_stats.OUT_FILE
    if not path.exists():
        pytest.skip("reports/dataset_stats.json has not been generated")
    stats = json.loads(path.read_text())
    total = sum(sum(per_split.values()) for per_split in stats["counts"].values())
    assert sum(map(sum, stats["centers"]["all"])) == total
    for name, size in stats["box_size"].items():
        assert size["n"] == sum(stats["counts"][name].values())
        assert 0 < size["area_pct"]["min"] <= size["area_pct"]["median"] <= size["area_pct"]["max"] <= 100
