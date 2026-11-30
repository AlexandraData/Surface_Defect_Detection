"""FastAPI backend serving the trained defect-detection model.

Run from the project root (so the `src` import works):
    .venv\\Scripts\\uvicorn backend.main:app --reload
Then open http://localhost:8000/docs to try it in the browser.
"""
import io
import os
import sys
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

import torch
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend.ai import MODEL, SummarizeRequest, check_prompts, summarize  # noqa: E402
from backend.analytics import router as analytics_router  # noqa: E402
from backend.chats import client_id_optional, router as chats_router  # noqa: E402
from backend.db import Analysis, Detection, SessionLocal, get_db, init_db, purge_old_conversations, purge_old_usage  # noqa: E402
from backend.limits import check_and_record, record_tokens  # noqa: E402
from src.predict import DEFAULT_CONF, DEFAULT_WEIGHTS, detect, load_model, warm_up  # noqa: E402

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/bmp"}
MAX_BYTES = 5 * 1024 * 1024  # 5 MB upload limit
Image.MAX_IMAGE_PIXELS = 25_000_000  # refuse absurdly large images
FRONTEND_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]  # Vite dev server

inference_lock = threading.Lock()  # one prediction at a time on the single model


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load the model once at startup. A missing file does not crash the server."""
    init_db()
    print(f"AI prompt version: {check_prompts()}")  # fails fast if a prompt file is missing or malformed
    with SessionLocal() as session:
        purge_old_conversations(session)  # drop chats older than the retention period
        purge_old_usage(session)  # and old usage records
    weights = Path(os.environ.get("MODEL_PATH", DEFAULT_WEIGHTS))
    if not weights.is_absolute():
        weights = ROOT / weights
    app.state.weights = weights
    app.state.model, app.state.error = None, None
    try:
        app.state.model = load_model(weights)
    except Exception as e:  # e.g. FileNotFoundError
        # Keep the message free of local paths: it is returned to API clients.
        app.state.error = f"{type(e).__name__} while loading '{weights.name}'"

    # Pay the one-time GPU start-up cost now, so the first real request is fast.
    # A failed warm-up is not fatal: the model still works, just slower at first.
    if app.state.model is not None:
        try:
            warm_up(app.state.model)
        except Exception as e:
            print(f"Warm-up failed (continuing): {type(e).__name__}")
    yield


app = FastAPI(title="Surface Defect Detection API", lifespan=lifespan)
app.include_router(chats_router)
app.include_router(analytics_router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model_loaded": app.state.model is not None,
        "weights": app.state.weights.name,
        "device": "cuda" if torch.cuda.is_available() else "cpu",
        "error": app.state.error,
    }


@app.post("/summarize")
def summarize_detections(
    req: SummarizeRequest,
    request: Request,
    client_id: str | None = Depends(client_id_optional),
    db: Session = Depends(get_db),
):
    """Plain-language summary of a set of detections, written by Claude."""
    event = check_and_record(db, request, client_id, "summarize")  # rate limits and the daily budget
    answer = summarize(req)
    record_tokens(db, event, MODEL, answer.input_tokens, answer.output_tokens, answer.prompt_version)
    return {"summary": answer.text, "model": MODEL}


@app.post("/predict")
def predict(
    request: Request,
    file: UploadFile = File(..., description="JPEG, PNG or BMP image, max 5 MB"),
    conf: float = Query(DEFAULT_CONF, ge=0.05, le=0.95, description="minimum confidence"),
    client_id: str | None = Depends(client_id_optional),
    db: Session = Depends(get_db),
):
    check_and_record(db, request, client_id, "predict")  # rate limits (this endpoint costs GPU time, not money)
    if app.state.model is None:
        raise HTTPException(503, f"Model not loaded: {app.state.error}")
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, f"Unsupported file type '{file.content_type}'. Use JPEG, PNG or BMP.")

    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File too large (max 5 MB).")
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
        image = image.convert("RGB")
    except Exception:
        raise HTTPException(400, "Could not read the file as an image.")

    start = time.perf_counter()
    with inference_lock:
        detections, _ = detect(app.state.model, image, conf=conf)
    elapsed_ms = round((time.perf_counter() - start) * 1000, 1)

    # Keep the result (not the image): it feeds the chats and, later, the analytics page.
    analysis = Analysis(
        client_id=client_id,
        width=image.width,
        height=image.height,
        conf=conf,
        inference_ms=elapsed_ms,
        detections=[
            Detection(class_name=d["class"], confidence=d["confidence"], x1=d["box"][0], y1=d["box"][1], x2=d["box"][2], y2=d["box"][3])
            for d in detections
        ],
    )
    db.add(analysis)
    db.commit()

    return {
        "analysis_id": analysis.id,
        "image": {"width": image.width, "height": image.height},
        "conf": conf,
        "count": len(detections),
        "detections": detections,
        "inference_ms": elapsed_ms,
    }
