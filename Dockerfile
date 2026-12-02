# The API (FastAPI + the YOLO model on CPU). The website has its own image: Dockerfile.web.
# The model weights are NOT in the image: they are mounted at /models (see compose.yaml). The image has no secrets either.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    # Ultralytics: no internet access, no usage statistics, no installing packages at run time, and a
    # config folder the non-root user can write to.
    YOLO_OFFLINE=1 \
    YOLO_AUTOINSTALL=false \
    YOLO_CONFIG_DIR=/tmp/ultralytics

# OpenCV needs these two system libraries on a bare Linux image.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# CPU-only PyTorch first (about 200 MB instead of several GB). Keep these two versions the same as in the lock file.
RUN pip install torch==2.15.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu

COPY requirements-serve.txt requirements-serve.lock ./
RUN pip install -r requirements-serve.txt -c requirements-serve.lock

# Only what the server runs. (src/ has the training scripts too; the API only needs predict.py.)
COPY backend ./backend
COPY src/predict.py ./src/predict.py
COPY reports ./reports
COPY alembic.ini ./
COPY migrations ./migrations

# Not root: if the app were ever taken over, it would not own the container.
RUN useradd --system --uid 10001 --no-create-home app
USER app

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3).status == 200 else 1)"

# One worker on purpose: the model is loaded once and is used one request at a time.
# Database tables are created or updated by the migrations first.
CMD ["sh", "-c", "python -m backend.migrate && exec uvicorn backend.main:app --host 0.0.0.0 --port 8000"]
