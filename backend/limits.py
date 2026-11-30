"""Usage limits: keep a public deployment from being abused or from costing too much.

Three layers, because a browser id is chosen by the browser and a script can invent endless ids:
  1. per browser id  - normal users hit this first
  2. per IP address  - catches scripts that rotate browser ids
  3. a daily budget for the paid AI calls (chat and summary) - the kill switch: when the day's
     spending reaches it, AI features pause until tomorrow (UTC). Detection keeps working.

Every limited request is recorded in the usage_events table (so the limits survive restarts and
work with several servers). After Claude answers, the real token counts and cost are added.
"""
import hashlib
import os
from datetime import timedelta

from fastapi import HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db import UsageEvent, aware, utcnow

# (requests per browser id, requests per IP address) in any rolling hour
LIMITS = {
    "chat": (30, 60),
    "summarize": (20, 40),
    "predict": (60, 120),
    "analytics": (120, 240),  # cheap, read-only pages
}
LABELS = {"chat": "chat messages", "summarize": "AI summaries", "predict": "image analyses", "analytics": "analytics views"}
AI_ENDPOINTS = ("chat", "summarize")  # the ones that cost money
WINDOW = timedelta(hours=1)

DAILY_BUDGET_USD = float(os.environ.get("DAILY_BUDGET_USD", "1.00"))
MAX_CONVERSATIONS_PER_CLIENT = 50  # saved chats per browser id

# Behind a load balancer every request seems to come from the balancer. Set this to 1 only when
# the app really runs behind exactly one trusted proxy (e.g. an AWS load balancer), which appends
# the real client address to X-Forwarded-For. Otherwise anyone could fake the header.
TRUST_PROXY_HEADERS = os.environ.get("TRUST_PROXY_HEADERS", "0") == "1"
IP_HASH_SALT = os.environ.get("IP_HASH_SALT", "dev-only-salt")  # set a secret value in production

# USD per million tokens (input, output). Keep in sync with the model in use.
PRICES_PER_MILLION = {"claude-sonnet-5-5": (2.00, 10.00)}
FALLBACK_PRICE = (10.00, 50.00)  # unknown model: assume expensive, so the budget errs on the safe side


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    price_in, price_out = PRICES_PER_MILLION.get(model, FALLBACK_PRICE)
    return (input_tokens * price_in + output_tokens * price_out) / 1_000_000


def client_ip(request: Request) -> str:
    if TRUST_PROXY_HEADERS:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[-1].strip()  # the last entry was added by our own proxy
    return request.client.host if request.client else "unknown"


def hash_ip(ip: str) -> str:
    return hashlib.sha256(f"{IP_HASH_SALT}:{ip}".encode()).hexdigest()[:32]


def _wait_text(seconds: int) -> str:
    minutes = max(1, round(seconds / 60))
    return f"about {minutes} minute{'s' if minutes != 1 else ''}"


def _too_many(endpoint: str, oldest, now) -> HTTPException:
    seconds = max(1, int((aware(oldest) + WINDOW - now).total_seconds()))
    return HTTPException(
        429,
        f"Hourly limit reached for {LABELS[endpoint]}. Please try again in {_wait_text(seconds)}.",
        headers={"Retry-After": str(seconds)},
    )


def check_and_record(db: Session, request: Request, client_id: str | None, endpoint: str) -> UsageEvent:
    """Raise 429 (rate limit) or 503 (daily budget) if the request is not allowed; otherwise
    record it and return the event, so the caller can add the token usage afterwards."""
    now = utcnow()
    since = now - WINDOW
    per_client, per_ip = LIMITS[endpoint]
    ip = hash_ip(client_ip(request))

    checks = [(UsageEvent.ip_hash, ip, per_ip)]
    if client_id:
        checks.insert(0, (UsageEvent.client_id, client_id, per_client))
    for column, value, limit in checks:
        count, oldest = db.execute(
            select(func.count(), func.min(UsageEvent.created_at)).where(
                UsageEvent.endpoint == endpoint, UsageEvent.created_at >= since, column == value
            )
        ).one()
        if count >= limit:
            raise _too_many(endpoint, oldest, now)

    if endpoint in AI_ENDPOINTS:
        day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        spent = db.scalar(
            select(func.coalesce(func.sum(UsageEvent.cost_usd), 0.0)).where(
                UsageEvent.endpoint.in_(AI_ENDPOINTS), UsageEvent.created_at >= day_start
            )
        )
        if spent >= DAILY_BUDGET_USD:
            seconds = max(1, int((day_start + timedelta(days=1) - now).total_seconds()))
            raise HTTPException(
                503,
                "The AI features have reached today's usage budget and are paused until tomorrow. "
                "Image detection still works.",
                headers={"Retry-After": str(seconds)},
            )

    event = UsageEvent(client_id=client_id, ip_hash=ip, endpoint=endpoint)
    db.add(event)
    db.commit()
    return event


def record_tokens(
    db: Session, event: UsageEvent, model: str, input_tokens: int, output_tokens: int, prompt_version: str | None = None
) -> None:
    event.input_tokens = input_tokens
    event.output_tokens = output_tokens
    event.prompt_version = prompt_version or None
    event.cost_usd = cost_usd(model, input_tokens, output_tokens)
    db.commit()
