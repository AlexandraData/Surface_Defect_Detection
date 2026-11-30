"""Validate the NEU-DET dataset (YOLO format) and write the Ultralytics dataset YAML.

Roboflow's 70/20/10 split and original files are left untouched.
Run from the project root:  python src/prepare_dataset.py
"""
import sys
from collections import Counter
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "raw" / "NEU-DET"
OUT_YAML = ROOT / "configs" / "neu-det.yaml"
SPLITS = {"train": "train", "val": "valid", "test": "test"}  # YAML key -> folder
IMG_EXTS = {".jpg", ".jpeg", ".png", ".bmp"}


def load_names():
    """Class names come from the original Roboflow data.yaml."""
    with open(DATA_DIR / "data.yaml") as f:
        return yaml.safe_load(f)["names"]


def validate_split(folder, num_classes):
    """Return (n_images, per-class box counts, problems, warnings) for one split.

    Problems fail the run. Exact duplicate lines (same box labeled twice) are only
    warnings: Ultralytics drops them on load, so they are not counted here either.
    """
    img_dir, lbl_dir = DATA_DIR / folder / "images", DATA_DIR / folder / "labels"
    images = {p.stem for p in img_dir.iterdir() if p.suffix.lower() in IMG_EXTS}
    labels = {p.stem for p in lbl_dir.glob("*.txt")}
    problems = [f"{folder}: image without label: {s}" for s in sorted(images - labels)]
    problems += [f"{folder}: label without image: {s}" for s in sorted(labels - images)]

    boxes, warnings = Counter(), []
    for stem in sorted(labels):
        lines = (lbl_dir / f"{stem}.txt").read_text().splitlines()
        lines = [ln.split() for ln in lines if ln.strip()]
        if not lines:
            problems.append(f"{folder}: empty label file: {stem}")
        seen = set()
        for parts in lines:
            if tuple(parts) in seen:
                warnings.append(f"{folder}: duplicate box ignored in {stem}: {' '.join(parts)}")
                continue
            seen.add(tuple(parts))
            try:
                cls = int(parts[0])
                coords = [float(x) for x in parts[1:]]
                ok = (0 <= cls < num_classes and len(coords) >= 4
                      and all(0.0 <= c <= 1.0 for c in coords))
            except ValueError:
                ok = False
            if ok:
                boxes[cls] += 1
            else:
                problems.append(f"{folder}: malformed line in {stem}: {' '.join(parts)}")
    return len(images), boxes, problems, warnings


def main():
    names = load_names()
    problems, warnings, summary = [], [], {}
    for folder in SPLITS.values():
        n_img, boxes, probs, warns = validate_split(folder, len(names))
        summary[folder] = (n_img, boxes)
        problems += probs
        warnings += warns

    print(f"{'split':<8}{'images':>8}{'boxes':>8}   (unique boxes)")
    for folder, (n_img, boxes) in summary.items():
        print(f"{folder:<8}{n_img:>8}{sum(boxes.values()):>8}")
    print(f"\n{'class':<18}" + "".join(f"{f:>8}" for f in summary) + f"{'total':>8}")
    for i, name in enumerate(names):
        counts = [summary[f][1][i] for f in summary]
        print(f"{name:<18}" + "".join(f"{c:>8}" for c in counts) + f"{sum(counts):>8}")

    if warnings:
        print(f"\n{len(warnings)} warning(s), not fatal:")
        print("\n".join(warnings))

    if problems:
        print(f"\n{len(problems)} problem(s) found:")
        print("\n".join(problems[:20]))
        sys.exit(1)
    print("\nValidation passed.")

    # Paths are relative to the YAML file, so they work from any directory.
    rel = Path("..") / DATA_DIR.relative_to(ROOT)
    cfg = {key: (rel / folder / "images").as_posix() for key, folder in SPLITS.items()}
    cfg.update(nc=len(names), names=names)
    OUT_YAML.parent.mkdir(exist_ok=True)
    OUT_YAML.write_text(yaml.safe_dump(cfg, sort_keys=False, default_flow_style=None))
    print(f"Wrote {OUT_YAML.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
