"""Compute dataset statistics for the Analytics page and save them to reports/dataset_stats.json.

Run from anywhere:  python src/dataset_stats.py

Reads the YOLO label files of the NEU-DET dataset (data/raw/NEU-DET). The images are not needed, and the
small JSON result IS committed, so the Analytics page works on a server that does not have the dataset.

What it computes (all splits together unless a split is named):
  counts            unique boxes per class and split (exact duplicate lines are ignored, like in prepare_dataset.py)
  images            images per split, and how many contain more than one class
  box_size          per class: how big the boxes are (width, height and area as a % of the image):
                    min, 5th percentile, quartiles, 95th percentile, max
  centers           a coarse grid of where the box centres lie, over all classes and per class
"""
import json
from pathlib import Path

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "raw" / "NEU-DET"
OUT_FILE = ROOT / "reports" / "dataset_stats.json"
SPLITS = ["train", "valid", "test"]
GRID = 16  # the centre heatmap has GRID x GRID cells
PERCENTILES = {"min": 0, "p5": 5, "q1": 25, "median": 50, "q3": 75, "p95": 95, "max": 100}


def read_boxes(label_file: Path):
    """The unique boxes of one label file as (class_id, cx, cy, w, h), all coordinates between 0 and 1."""
    boxes, seen = [], set()
    for line in label_file.read_text().splitlines():
        line = line.strip()
        if not line or line in seen:  # an exact duplicate line is the same box twice
            continue
        seen.add(line)
        cls, cx, cy, w, h = line.split()
        boxes.append((int(cls), float(cx), float(cy), float(w), float(h)))
    return boxes


def summary(values) -> dict:
    """Min, percentiles and max of a list of numbers, rounded to 2 decimals."""
    return {name: round(float(np.percentile(values, q)), 2) for name, q in PERCENTILES.items()}


def compute_stats(label_files: dict[str, list[Path]], class_names: list[str]) -> dict:
    """label_files maps a split name to its label files."""
    counts = {name: {split: 0 for split in label_files} for name in class_names}
    images = {split: len(files) for split, files in label_files.items()}
    multi_class_images = 0
    sizes = {name: {"width": [], "height": [], "area": []} for name in class_names}
    grid_all = np.zeros((GRID, GRID), dtype=int)
    grid_by_class = {name: np.zeros((GRID, GRID), dtype=int) for name in class_names}

    for split, files in label_files.items():
        for label_file in files:
            boxes = read_boxes(label_file)
            if len({b[0] for b in boxes}) > 1:
                multi_class_images += 1
            for cls, cx, cy, w, h in boxes:
                name = class_names[cls]
                counts[name][split] += 1
                sizes[name]["width"].append(100 * w)
                sizes[name]["height"].append(100 * h)
                sizes[name]["area"].append(100 * w * h)  # % of the image area (w and h are fractions of the image)
                col = min(int(cx * GRID), GRID - 1)
                row = min(int(cy * GRID), GRID - 1)
                grid_all[row, col] += 1
                grid_by_class[name][row, col] += 1

    return {
        "classes": class_names,
        "splits": list(label_files),
        "counts": counts,
        "images": images,
        "multi_class_images": multi_class_images,
        "box_size": {
            name: {
                "n": len(sizes[name]["area"]),
                "width_pct": summary(sizes[name]["width"]),
                "height_pct": summary(sizes[name]["height"]),
                "area_pct": summary(sizes[name]["area"]),
            }
            for name in class_names
            if sizes[name]["area"]
        },
        "centers": {
            "grid": GRID,
            "all": grid_all.tolist(),
            "by_class": {name: grid.tolist() for name, grid in grid_by_class.items()},
        },
    }


def main():
    class_names = yaml.safe_load((ROOT / "configs" / "neu-det.yaml").read_text())["names"]
    label_files = {split: sorted((DATA_DIR / split / "labels").glob("*.txt")) for split in SPLITS}
    if not any(label_files.values()):
        raise SystemExit(f"No label files found in {DATA_DIR}. Download the dataset first (see the README).")
    stats = compute_stats(label_files, class_names)
    OUT_FILE.parent.mkdir(exist_ok=True)
    OUT_FILE.write_text(json.dumps(stats, indent=1) + "\n")

    total = sum(sum(per_split.values()) for per_split in stats["counts"].values())
    print(f"{total} unique boxes in {sum(stats['images'].values())} images. Saved to {OUT_FILE}")
    print(f"{'class':<18}{'boxes':>7}{'median area %':>15}{'median width %':>16}{'median height %':>17}")
    for name, s in stats["box_size"].items():
        print(f"{name:<18}{s['n']:>7}{s['area_pct']['median']:>15}{s['width_pct']['median']:>16}{s['height_pct']['median']:>17}")


if __name__ == "__main__":
    main()
