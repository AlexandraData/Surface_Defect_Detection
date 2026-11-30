"""MCP server: lets an AI assistant use the defect-detection model and explore the dataset.

Run (the MCP client normally launches this itself, over stdio):
    .venv\\Scripts\\python mcp_server\\server.py

Tools:      detect_defects, annotate_image, find_images, get_ground_truth,
            dataset_summary, compare_with_ground_truth
Resources:  report://test-metrics, report://error-analysis
Prompt:     analyze_image

Notes
- stdout carries the MCP protocol, so nothing else may print to it (logs go to stderr).
- Tools that take a file path only accept image files inside the project folder.
"""
import contextlib
import os
import sys
import threading
from collections import Counter
from pathlib import Path

import cv2
import yaml
from PIL import Image as PILImage

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from mcp.server.mcpserver import Image, MCPServer  # noqa: E402
from mcp.server.mcpserver.exceptions import ResourceError, ToolError  # noqa: E402

from src.predict import DEFAULT_CONF, DEFAULT_WEIGHTS, detect, load_model, warm_up  # noqa: E402

DATA_DIR = ROOT / "data" / "raw" / "NEU-DET"
REPORTS = ROOT / "reports"
IMG_EXTS = {".jpg", ".jpeg", ".png", ".bmp"}
SPLIT_ALIASES = {"train": "train", "valid": "valid", "val": "valid", "test": "test"}
IOU_MATCH = 0.5  # a detection counts as correct when it overlaps a true box by this much

server = MCPServer(
    "surface-defects",
    instructions=(
        "Steel surface defect detection (NEU-DET, 6 classes) with a YOLO11s model. "
        "Use detect_defects / annotate_image on an image path inside the project, "
        "find_images / get_ground_truth / compare_with_ground_truth to work with the "
        "dataset, and the report:// resources for the model's test results."
    ),
)

STATE = {"model": None, "error": None, "index": {}, "class_names": [], "dupes": 0}
inference_lock = threading.Lock()


# ----------------------------------------------------------------------------- startup


def read_labels(label_file):
    """YOLO label file -> list of (class_id, cx, cy, w, h), exact duplicate lines dropped."""
    boxes, seen = [], set()
    if not label_file.exists():
        return boxes
    for line in label_file.read_text().splitlines():
        parts = line.split()
        if len(parts) < 5:
            continue
        if tuple(parts) in seen:
            STATE["dupes"] += 1
            continue
        seen.add(tuple(parts))
        try:
            boxes.append((int(parts[0]), *[float(p) for p in parts[1:5]]))
        except ValueError:
            continue
    return boxes


def build_index():
    """Read all labels once: {split: {image file name: [boxes]}}."""
    cfg = DATA_DIR / "data.yaml"
    if not cfg.exists():
        return
    STATE["class_names"] = yaml.safe_load(cfg.read_text())["names"]
    for split in ("train", "valid", "test"):
        img_dir, lbl_dir = DATA_DIR / split / "images", DATA_DIR / split / "labels"
        entries = {}
        if img_dir.exists():
            for img in sorted(img_dir.iterdir()):
                if img.suffix.lower() in IMG_EXTS:
                    entries[img.name] = read_labels(lbl_dir / f"{img.stem}.txt")
        STATE["index"][split] = entries


def startup():
    """Load the model and the dataset index. stdout is redirected so nothing leaks into the protocol."""
    with contextlib.redirect_stdout(sys.stderr):
        weights = Path(os.environ.get("MODEL_PATH", DEFAULT_WEIGHTS))
        if not weights.is_absolute():
            weights = ROOT / weights
        try:
            STATE["model"] = load_model(weights)
            warm_up(STATE["model"])
        except Exception as e:
            STATE["error"] = f"{type(e).__name__} while loading '{weights.name}'"
            print(f"Model not loaded: {STATE['error']}", file=sys.stderr)
        build_index()


# ----------------------------------------------------------------------------- helpers


def need_model():
    if STATE["model"] is None:
        raise ToolError(f"Model not loaded: {STATE['error']}")
    return STATE["model"]


def need_dataset():
    if not STATE["index"]:
        raise ToolError("Dataset not found in data/raw/NEU-DET/.")


def check_conf(conf):
    if not 0.01 <= conf <= 0.99:
        raise ToolError("conf must be between 0.01 and 0.99.")


def safe_image_path(image_path):
    """Only image files inside the project folder are allowed."""
    p = Path(image_path)
    p = (p if p.is_absolute() else ROOT / p).resolve()
    if not p.is_relative_to(ROOT):
        raise ToolError("For safety, only images inside the project folder can be read.")
    if p.suffix.lower() not in IMG_EXTS:
        raise ToolError("Not an image file (use .jpg, .jpeg, .png or .bmp).")
    if not p.is_file():
        raise ToolError("Image file not found.")
    return p


def norm_split(split):
    key = SPLIT_ALIASES.get(split.strip().lower())
    if key is None:
        raise ToolError("split must be 'train', 'valid' (or 'val') or 'test'.")
    return key


def find_dataset_image(image_name, split):
    """Match a dataset image by full name, stem or unique prefix (e.g. 'patches_110')."""
    need_dataset()
    entries = STATE["index"].get(split, {})
    q = image_name.strip().lower()
    hits = [n for n in entries if n.lower() == q or Path(n).stem.lower() == q]
    if not hits:
        hits = [n for n in entries if n.lower().startswith(q)] if q else []
    if len(hits) == 1:
        return hits[0], entries[hits[0]]
    if not hits:
        raise ToolError(f"No image matching '{image_name}' in the {split} split. Try find_images.")
    raise ToolError(f"'{image_name}' matches {len(hits)} images, e.g. {hits[:3]}. Be more specific.")


def yolo_to_xyxy(box, width, height):
    cls, cx, cy, w, h = box
    return {
        "class": STATE["class_names"][cls],
        "box": [round((cx - w / 2) * width, 1), round((cy - h / 2) * height, 1),
                round((cx + w / 2) * width, 1), round((cy + h / 2) * height, 1)],
    }


def iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def run_detect(source, conf):
    model = need_model()
    with inference_lock:
        return detect(model, source, conf=conf)


# ----------------------------------------------------------------------------- tools


@server.tool()
def detect_defects(image_path: str, conf: float = DEFAULT_CONF) -> dict:
    """Detect steel surface defects in an image.

    image_path: path to a JPEG/PNG/BMP inside the project (absolute, or relative to the project root).
    conf: minimum confidence, 0.01-0.99 (default 0.25).
    Returns the detections (class, confidence, box [x1, y1, x2, y2] in pixels), the image size and
    a count per class. Known weak spot: crazing is often missed (test recall about 0.29).
    """
    check_conf(conf)
    path = safe_image_path(image_path)
    with PILImage.open(path) as im:
        width, height = im.size
    detections, _ = run_detect(str(path), conf)
    return {
        "image": path.name,
        "size": {"width": width, "height": height},
        "conf": conf,
        "count": len(detections),
        "per_class": dict(Counter(d["class"] for d in detections)),
        "detections": detections,
    }


@server.tool()
def annotate_image(image_path: str, conf: float = DEFAULT_CONF) -> Image:
    """Run the detector and return the image with the detected boxes drawn on it (PNG).

    image_path: path to a JPEG/PNG/BMP inside the project. conf: minimum confidence, 0.01-0.99.
    """
    check_conf(conf)
    path = safe_image_path(image_path)
    _, result = run_detect(str(path), conf)
    ok, buf = cv2.imencode(".png", result.plot())
    if not ok:
        raise ToolError("Could not encode the annotated image.")
    return Image(data=buf.tobytes(), format="png")


@server.tool()
def find_images(class_name: str, split: str = "test", limit: int = 10) -> dict:
    """List dataset images whose labels contain a given defect class.

    class_name: one of crazing, inclusion, patches, pitted_surface, rolled-in_scale, scratches.
    split: 'train', 'valid' or 'test' (default test). limit: maximum number of images (1-50).
    Use the returned names with get_ground_truth or compare_with_ground_truth.
    """
    need_dataset()
    if class_name not in STATE["class_names"]:
        raise ToolError(f"Unknown class. Choose one of: {STATE['class_names']}")
    split = norm_split(split)
    limit = max(1, min(limit, 50))
    cid = STATE["class_names"].index(class_name)
    matches = []
    for name, boxes in STATE["index"][split].items():
        counts = Counter(STATE["class_names"][b[0]] for b in boxes)
        if class_name in counts:
            matches.append({"name": name, "boxes_per_class": dict(counts)})
    return {
        "class": class_name,
        "class_id": cid,
        "split": split,
        "total_matching": len(matches),
        "images": matches[:limit],
    }


@server.tool()
def get_ground_truth(image_name: str, split: str = "test") -> dict:
    """Return the true (labelled) defects of a dataset image, as pixel boxes [x1, y1, x2, y2].

    image_name: full file name, or a unique prefix such as 'patches_110' (see find_images).
    split: 'train', 'valid' or 'test' (default test).
    """
    split = norm_split(split)
    name, boxes = find_dataset_image(image_name, split)
    with PILImage.open(DATA_DIR / split / "images" / name) as im:
        width, height = im.size
    labels = [yolo_to_xyxy(b, width, height) for b in boxes]
    return {
        "image": name,
        "split": split,
        "size": {"width": width, "height": height},
        "count": len(labels),
        "labels": labels,
    }


@server.tool()
def dataset_summary() -> dict:
    """Summarise the NEU-DET dataset: images and boxes per split, boxes per class, class names.

    Exact duplicate boxes in the label files are ignored, as Ultralytics does.
    """
    need_dataset()
    names = STATE["class_names"]
    splits, total = {}, Counter()
    for split, entries in STATE["index"].items():
        per_class = Counter(names[b[0]] for boxes in entries.values() for b in boxes)
        splits[split] = {
            "images": len(entries),
            "boxes": sum(per_class.values()),
            "boxes_per_class": {n: per_class[n] for n in names},
        }
        total.update(per_class)
    return {
        "classes": names,
        "splits": splits,
        "total_images": sum(s["images"] for s in splits.values()),
        "total_boxes": sum(total.values()),
        "boxes_per_class": {n: total[n] for n in names},
        "duplicate_boxes_ignored": STATE["dupes"],
    }


@server.tool()
def compare_with_ground_truth(image_name: str, split: str = "test", conf: float = DEFAULT_CONF) -> dict:
    """Run the model on a dataset image and compare its detections with the true labels.

    A detection is correct when it has the same class as a true box and overlaps it by IoU >= 0.5.
    Reports correct detections, false alarms (detected but not labelled) and misses (labelled but
    not detected), per class, plus the details of each miss and false alarm.
    image_name: full file name or unique prefix (see find_images). split: 'train', 'valid', 'test'.
    """
    check_conf(conf)
    split = norm_split(split)
    name, boxes = find_dataset_image(image_name, split)
    path = DATA_DIR / split / "images" / name
    with PILImage.open(path) as im:
        width, height = im.size
    truths = [yolo_to_xyxy(b, width, height) for b in boxes]
    detections, _ = run_detect(str(path), conf)

    unmatched = list(range(len(truths)))
    correct, false_alarms = [], []
    for det in detections:  # already sorted by confidence, highest first
        best, best_iou = None, IOU_MATCH
        for i in unmatched:
            if truths[i]["class"] == det["class"]:
                score = iou(det["box"], truths[i]["box"])
                if score >= best_iou:
                    best, best_iou = i, score
        if best is None:
            wrong = next((t["class"] for t in truths if t["class"] != det["class"]
                          and iou(det["box"], t["box"]) >= IOU_MATCH), None)
            false_alarms.append({**det, "overlaps_true_box_of_class": wrong})
        else:
            unmatched.remove(best)
            correct.append({**det, "iou": round(best_iou, 2)})
    misses = [truths[i] for i in unmatched]

    per_class = {}
    for cname in STATE["class_names"]:
        row = {
            "correct": sum(d["class"] == cname for d in correct),
            "false_alarms": sum(d["class"] == cname for d in false_alarms),
            "missed": sum(t["class"] == cname for t in misses),
        }
        if any(row.values()):
            per_class[cname] = row
    return {
        "image": name,
        "split": split,
        "conf": conf,
        "true_boxes": len(truths),
        "detections": len(detections),
        "correct": len(correct),
        "false_alarms": len(false_alarms),
        "missed": len(misses),
        "per_class": per_class,
        "missed_boxes": misses,
        "false_alarm_details": false_alarms,
    }


# ----------------------------------------------------------------------------- resources


def read_report(filename):
    path = REPORTS / filename
    if not path.exists():
        raise ResourceError(f"{filename} not found. Run src/evaluate.py first.")
    return path.read_text()


@server.resource("report://test-metrics", mime_type="text/csv")
def test_metrics() -> str:
    """Per-class precision, recall, mAP50 and mAP50-95 of the model on the test split (CSV)."""
    return read_report("test_metrics.csv")


@server.resource("report://error-analysis", mime_type="text/csv")
def error_analysis() -> str:
    """For each true class on the test split, how many boxes were detected correctly,
    given the wrong class, or missed (CSV, confidence threshold 0.25)."""
    return read_report("test_error_analysis.csv")


# ----------------------------------------------------------------------------- prompt


@server.prompt()
def analyze_image(image_path: str) -> str:
    """Ask for a short defect report on one image."""
    return (
        f"Analyze the steel surface image at '{image_path}'.\n"
        "1. Call detect_defects, then annotate_image to look at the result.\n"
        "2. Report which defect types were found, how many, and how confident the model is.\n"
        "3. Point out anything doubtful: low confidence (< 0.4), boxes cut by the image edge, "
        "or classes the model is known to miss (crazing, rolled-in_scale; see the "
        "report://test-metrics resource).\n"
        "Keep it short and say clearly when you are unsure."
    )


if __name__ == "__main__":
    startup()
    server.run("stdio")
