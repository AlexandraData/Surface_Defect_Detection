"""Run the trained model on images.

Command line:
    python src/predict.py path/to/image.jpg
    python src/predict.py path/to/folder --conf 0.4 --out runs/my_predictions

The functions load_model() and detect() are also imported by the backend and the MCP server,
so there is one prediction code path for everything.
"""
import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import torch
from ultralytics import YOLO

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_WEIGHTS = ROOT / "models" / "yolo11s_best.pt"
DEFAULT_CONF = 0.25  # same threshold as the error analysis in evaluate.py
DEFAULT_IMGSZ = 416
IMG_EXTS = {".jpg", ".jpeg", ".png", ".bmp"}


def load_model(weights=None):
    """Load the trained YOLO model (GPU if available, otherwise CPU)."""
    weights = Path(weights) if weights else DEFAULT_WEIGHTS
    if not weights.exists():
        raise FileNotFoundError(f"Weights not found: {weights}")
    model = YOLO(str(weights))
    model.to("cuda" if torch.cuda.is_available() else "cpu")
    return model


def warm_up(model, imgsz=DEFAULT_IMGSZ):
    """Run one dummy prediction so the one-time GPU start-up cost (about 3 s) is paid now,
    not by the first real request. Used by long-running servers (backend, MCP server)."""
    detect(model, np.zeros((imgsz, imgsz, 3), dtype=np.uint8), imgsz=imgsz)


def detect(model, source, conf=DEFAULT_CONF, imgsz=DEFAULT_IMGSZ):
    """Detect defects in one image.

    source: file path, PIL image or numpy array (BGR).
    Returns (detections, result). detections is a list of dicts:
      {"class": "scratches", "confidence": 0.93, "box": [x1, y1, x2, y2]}  (pixels)
    result is the raw Ultralytics result (use result.plot() for an annotated image).
    """
    result = model.predict(source, conf=conf, imgsz=imgsz, verbose=False)[0]
    detections = [
        {
            "class": result.names[int(b.cls)],
            "confidence": round(float(b.conf), 3),
            "box": [round(float(v), 1) for v in b.xyxy[0].tolist()],
        }
        for b in result.boxes
    ]
    detections.sort(key=lambda d: d["confidence"], reverse=True)
    return detections, result


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument("source", help="image file or folder of images")
    p.add_argument("--weights", default=None, help=f"default: {DEFAULT_WEIGHTS.relative_to(ROOT)}")
    p.add_argument("--conf", type=float, default=DEFAULT_CONF, help="minimum confidence (default 0.25)")
    p.add_argument("--out", default="runs/predict", help="folder for annotated images, relative to project root")
    p.add_argument("--json", action="store_true", help="print detections as JSON instead of a table")
    return p.parse_args()


def main():
    args = parse_args()
    src = Path(args.source)
    if src.is_dir():
        images = sorted(p for p in src.iterdir() if p.suffix.lower() in IMG_EXTS)
    elif src.is_file():
        images = [src]
    else:
        sys.exit(f"Not found: {src}")
    if not images:
        sys.exit(f"No images found in {src}")

    try:
        model = load_model(args.weights)
    except FileNotFoundError as e:
        sys.exit(str(e))

    out = ROOT / args.out
    out.mkdir(parents=True, exist_ok=True)

    all_results = {}
    for img in images:
        dets, result = detect(model, str(img), conf=args.conf)
        cv2.imwrite(str(out / img.name), result.plot())
        all_results[img.name] = dets
        if not args.json:
            print(f"\n{img.name}: {len(dets)} detection(s)")
            for d in dets:
                print(f"  {d['class']:<18}{d['confidence']:>6.2f}  box={d['box']}")

    if args.json:
        print(json.dumps(all_results, indent=2))
    else:
        print(f"\nAnnotated images saved to {out}")


if __name__ == "__main__":
    main()
