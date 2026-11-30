"""Train YOLO on NEU-DET.

Run from anywhere:  python src/train.py            (full run)
                    python src/train.py --smoke    (2-epoch check, nothing exported)

Starts from pretrained weights stored in models/ (download them yourself, see README).
Training output goes to runs/ (git-ignored); the best weights are copied to models/.
"""
import argparse
import shutil
import sys
from pathlib import Path

import torch
from ultralytics import YOLO

ROOT = Path(__file__).resolve().parent.parent


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument("--model", default="models/yolo11s.pt", help="pretrained weights, relative to project root")
    p.add_argument("--data", default="configs/neu-det.yaml")
    p.add_argument("--name", default="yolo11s", help="run name (folder in runs/)")
    p.add_argument("--epochs", type=int, default=100)
    p.add_argument("--patience", type=int, default=20, help="stop after N epochs without improvement")
    p.add_argument("--imgsz", type=int, default=416)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--smoke", action="store_true", help="2-epoch test run, does not export weights")
    return p.parse_args()


def main():
    args = parse_args()

    weights = ROOT / args.model
    if not weights.exists():
        sys.exit(f"Pretrained weights not found: {weights}\nDownload them and put them in models/ (see README).")
    if not torch.cuda.is_available():
        sys.exit("CUDA is not available: refusing to train on CPU. Check the PyTorch install.")

    if args.smoke:
        args.epochs, args.name = 2, "smoke"

    model = YOLO(str(weights))
    results = model.train(
        data=str(ROOT / args.data),
        epochs=args.epochs,
        patience=args.patience,
        imgsz=args.imgsz,
        batch=args.batch,
        workers=args.workers,
        seed=args.seed,
        device=0,
        flipud=0.5,  # defects have no up/down orientation
        project=str(ROOT / "runs"),
        name=args.name,
    )

    best = Path(results.save_dir) / "weights" / "best.pt"
    print(f"\nBest weights: {best}")
    if args.smoke:
        print("Smoke test: weights not copied to models/.")
    else:
        dest = ROOT / "models" / f"{args.name}_best.pt"
        shutil.copy2(best, dest)
        print(f"Copied to {dest}")


if __name__ == "__main__":
    main()
