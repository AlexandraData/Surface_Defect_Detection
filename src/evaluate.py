"""Evaluate trained weights on the test split (or valid) and save results to reports/.

Run from anywhere:  python src/evaluate.py
                    python src/evaluate.py --weights models/other.pt --split val

Writes to reports/:
  test_metrics.csv           per-class precision / recall / mAP
  test_error_analysis.csv    what each true class was predicted as
  test_threshold_curves.csv  precision / recall / F1 against the confidence threshold (Analytics page)
  training_history.csv       loss and metrics per training epoch (Analytics page)
  confusion_matrix*.png, PR_curve.png, F1_curve.png, training_curves.png
"""
import argparse
import csv
import shutil
import sys
from pathlib import Path

import numpy as np
from ultralytics import YOLO

sys.path.insert(0, str(Path(__file__).resolve().parent))
from report_data import threshold_rows, training_history_rows, write_threshold_csv, write_training_history_csv  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "reports"


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument("--weights", default="models/yolo11s_best.pt")
    p.add_argument("--data", default="configs/neu-det.yaml")
    p.add_argument("--split", default="test", choices=["test", "val"])
    p.add_argument("--imgsz", type=int, default=416)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--conf", type=float, default=0.25, help="confidence threshold for the confusion matrix")
    p.add_argument("--train-run", default="runs/yolo11s", help="training run folder (for the training curves)")
    return p.parse_args()


def main():
    args = parse_args()
    weights = ROOT / args.weights
    if not weights.exists():
        sys.exit(f"Weights not found: {weights}")

    model = YOLO(str(weights))
    m = model.val(
        data=str(ROOT / args.data),
        split=args.split,
        imgsz=args.imgsz,
        batch=args.batch,
        device=0,
        workers=4,
        plots=True,
        project=str(ROOT / "runs"),
        name=f"eval_{args.split}",
        exist_ok=True,
    )
    names = m.names
    REPORTS.mkdir(exist_ok=True)

    # Per-class metrics
    rows = []
    for i, cls in enumerate(m.box.ap_class_index):
        p, r, ap50, ap = m.box.class_result(i)
        rows.append([names[int(cls)], round(p, 3), round(r, 3), round(ap50, 3), round(ap, 3)])
    rows.append(["all", round(m.box.mp, 3), round(m.box.mr, 3), round(m.box.map50, 3), round(m.box.map, 3)])
    with open(REPORTS / f"{args.split}_metrics.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["class", "precision", "recall", "mAP50", "mAP50-95"])
        w.writerows(rows)

    # Precision, recall and F1 against the confidence threshold (for the Analytics page)
    class_names = [names[int(c)] for c in m.box.ap_class_index]
    write_threshold_csv(
        REPORTS / f"{args.split}_threshold_curves.csv",
        threshold_rows(m.box.px, m.box.p_curve, m.box.r_curve, m.box.f1_curve, class_names),
    )
    history = ROOT / args.train_run / "results.csv"
    if history.exists():
        write_training_history_csv(REPORTS / "training_history.csv", training_history_rows(history))

    # Error analysis: for each true class, where did its boxes end up?
    # The default validation uses conf=0.001 (needed for mAP), which makes the confusion matrix
    # useless (nearly every box gets some low-confidence match). So run a second pass at a
    # realistic confidence threshold just for the confusion matrix.
    mc = model.val(
        data=str(ROOT / args.data),
        split=args.split,
        imgsz=args.imgsz,
        batch=args.batch,
        device=0,
        workers=4,
        conf=args.conf,
        plots=True,
        project=str(ROOT / "runs"),
        name=f"eval_{args.split}_conf{int(args.conf * 100):03d}",
        exist_ok=True,
    )
    cm_dir = Path(mc.save_dir)
    # matrix[predicted, true]; the last index is "background" (a missed box when it is the prediction).
    mat = mc.confusion_matrix.matrix
    labels = [names[i] for i in range(len(names))] + ["missed (background)"]
    nc = len(names)
    errs = []
    for t in range(nc):
        total = mat[:, t].sum()
        if total == 0:
            continue
        for pred in range(nc + 1):
            errs.append([names[t], labels[pred], int(mat[pred, t]), round(100 * mat[pred, t] / total, 1)])
    with open(REPORTS / f"{args.split}_error_analysis.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["true_class", "predicted_as", "boxes", "percent_of_true_class"])
        w.writerows(errs)

    # Plots worth keeping
    run_dir = Path(m.save_dir)
    for folder, src, dst in [(cm_dir, "confusion_matrix.png", "confusion_matrix.png"),
                             (cm_dir, "confusion_matrix_normalized.png", "confusion_matrix_normalized.png"),
                             (run_dir, "BoxPR_curve.png", "PR_curve.png"),
                             (run_dir, "BoxF1_curve.png", "F1_curve.png")]:
        if (folder / src).exists():
            shutil.copy2(folder / src, REPORTS / dst)
    curves = ROOT / args.train_run / "results.png"
    if curves.exists():
        shutil.copy2(curves, REPORTS / "training_curves.png")

    print(f"\n=== {args.split} split: per-class metrics ===")
    print(f"{'class':<18}{'P':>7}{'R':>7}{'mAP50':>8}{'mAP50-95':>10}")
    for r in rows:
        print(f"{r[0]:<18}{r[1]:>7}{r[2]:>7}{r[3]:>8}{r[4]:>10}")
    print(f"\n=== error analysis at conf>={args.conf} (share of each true class by prediction, >=5% shown) ===")
    for e in errs:
        if e[3] >= 5:
            print(f"{e[0]:<18} -> {e[1]:<22}{e[2]:>5}  {e[3]:>5}%")
    print(f"\nSaved to {REPORTS}")


if __name__ == "__main__":
    main()
