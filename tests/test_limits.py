"""Usage limits: rate limits per browser and per IP, the daily budget, and the chat cap (backend/limits.py)."""
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select, update
from starlette.requests import Request

from backend import ai, limits
from backend.db import Conversation, SessionLocal, UsageEvent, purge_old_usage, utcnow
from helpers import EXAMPLE_IMAGE, count_rows, headers_for, new_client_id

SUMMARY_BODY = {"detections": [], "conf": 0.25, "width": 416, "height": 416}


def chat(client, client_id, message="hi", **extra):
    return client.post("/chat", json={"message": message, **extra}, headers=headers_for(client_id))


def summarize(client, client_id=None):
    return client.post("/summarize", json=SUMMARY_BODY, headers=headers_for(client_id) if client_id else {})


def predict(client, client_id=None):
    files = {"file": ("p.jpg", EXAMPLE_IMAGE.read_bytes(), "image/jpeg")}
    return client.post("/predict?conf=0.25", files=files, headers=headers_for(client_id) if client_id else {})


def age_all_events(**delta):
    with SessionLocal() as session:
        session.execute(update(UsageEvent).values(created_at=utcnow() - timedelta(**delta)))
        session.commit()


# ---- price ------------------------------------------------------------------------------------------

def test_cost_formula_uses_the_sonnet_price():
    assert limits.cost_usd("claude-sonnet-5-5", 1000, 200) == pytest.approx(0.004)


def test_an_unknown_model_is_priced_conservatively():
    assert limits.cost_usd("some-future-model", 1000, 200) > limits.cost_usd("claude-sonnet-5-5", 1000, 200)


# ---- rate limits ------------------------------------------------------------------------------------

def test_per_browser_limit(chat_client, claude, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "chat", (3, 1000))
    browser, other = new_client_id(), new_client_id()
    assert [chat(chat_client, browser).status_code for _ in range(4)] == [200, 200, 200, 429]

    blocked = chat(chat_client, browser)
    detail = blocked.json()["detail"]
    assert "Hourly limit reached for chat messages" in detail and "minute" in detail
    assert 1 <= int(blocked.headers["retry-after"]) <= 3600
    assert chat(chat_client, other).status_code == 200  # another browser id is unaffected

    reached = len(claude.calls)
    chat(chat_client, browser)
    assert len(claude.calls) == reached  # a blocked request never reaches Claude


def test_per_ip_limit_stops_a_script_that_rotates_browser_ids(chat_client, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "chat", (1000, 5))
    codes = [chat(chat_client, new_client_id()).status_code for _ in range(7)]
    assert codes == [200] * 5 + [429] * 2


def test_events_older_than_an_hour_stop_counting(chat_client, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "chat", (2, 1000))
    browser = new_client_id()
    chat(chat_client, browser)
    chat(chat_client, browser)
    assert chat(chat_client, browser).status_code == 429
    age_all_events(minutes=61)
    assert chat(chat_client, browser).status_code == 200


def test_summaries_have_their_own_limit(api, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "summarize", (2, 1000))
    browser = new_client_id()
    assert [summarize(api, browser).status_code for _ in range(3)] == [200, 200, 429]


def test_without_a_browser_id_only_the_ip_limit_applies(api, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "summarize", (1000, 2))
    assert [summarize(api).status_code for _ in range(3)] == [200, 200, 429]


def test_predict_is_limited_but_does_not_count_toward_the_ai_budget(api, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "predict", (2, 1000))
    browser = new_client_id()
    codes = [predict(api, browser).status_code for _ in range(3)]
    assert codes == [503, 503, 429]  # 503 = no model in this test, which still counts as a request
    assert count_rows(UsageEvent, endpoint="predict") == 2


def test_failed_claude_calls_still_count_as_attempts(chat_client, monkeypatch):
    monkeypatch.setitem(limits.LIMITS, "chat", (2, 1000))

    def fails(system, messages, max_tokens, cut_note=""):
        raise HTTPException(502, "Claude is down")

    monkeypatch.setattr(ai, "ask_claude", fails)
    browser = new_client_id()
    assert [chat(chat_client, browser).status_code for _ in range(3)] == [502, 502, 429]


# ---- recording --------------------------------------------------------------------------------------

def test_tokens_cost_and_a_hashed_ip_are_recorded(chat_client):
    chat(chat_client, new_client_id())
    with SessionLocal() as session:
        event = session.scalar(select(UsageEvent))
    assert (event.input_tokens, event.output_tokens) == (1000, 200)
    assert event.cost_usd == pytest.approx(0.004)
    assert len(event.ip_hash) == 32 and "testclient" not in event.ip_hash


def test_old_usage_events_are_purged(chat_client):
    chat(chat_client, new_client_id())
    age_all_events(days=40)
    chat(chat_client, new_client_id())
    with SessionLocal() as session:
        assert purge_old_usage(session) == 1
    assert count_rows(UsageEvent) == 1


# ---- the daily budget -------------------------------------------------------------------------------

def test_daily_budget_pauses_ai_for_everyone_but_not_detection(chat_client, api, monkeypatch):
    monkeypatch.setattr(limits, "DAILY_BUDGET_USD", 0.010)  # three calls of $0.004 reach it
    browser = new_client_id()
    assert [chat(chat_client, browser, f"m{i}").status_code for i in range(4)] == [200, 200, 200, 503]

    paused = chat(chat_client, new_client_id())
    assert paused.status_code == 503 and "usage budget" in paused.json()["detail"]
    assert "Image detection still works" in paused.json()["detail"]
    assert 1 <= int(paused.headers["retry-after"]) <= 86400
    assert summarize(api, browser).status_code == 503  # summaries share the budget

    detection = predict(api, browser)  # not blocked by the budget (it is "model not loaded" in this test)
    assert "Model not loaded" in detection.json()["detail"]


def test_a_new_day_starts_with_a_fresh_budget(chat_client, monkeypatch):
    monkeypatch.setattr(limits, "DAILY_BUDGET_USD", 0.010)
    browser = new_client_id()
    for i in range(3):
        chat(chat_client, browser, f"m{i}")
    assert chat(chat_client, browser).status_code == 503
    age_all_events(days=1, minutes=1)  # yesterday's spending does not count
    assert chat(chat_client, browser).status_code == 200


# ---- saved chats per browser ------------------------------------------------------------------------

def test_conversation_cap(chat_client, monkeypatch):
    monkeypatch.setattr(limits, "MAX_CONVERSATIONS_PER_CLIENT", 2)
    browser, other = new_client_id(), new_client_id()
    first = chat(chat_client, browser, "one").json()["conversation_id"]
    chat(chat_client, browser, "two")

    third = chat(chat_client, browser, "three")
    assert third.status_code == 409 and "delete one" in third.json()["detail"]
    assert chat(chat_client, browser, "again", conversation_id=first).status_code == 200  # continuing is fine
    assert chat(chat_client, other, "mine").status_code == 200  # other browsers have their own allowance

    chat_client.delete(f"/conversations/{first}", headers=headers_for(browser))
    assert chat(chat_client, browser, "four").status_code == 200  # deleting one frees a place
    assert count_rows(Conversation, client_id=browser) == 2


# ---- the client address behind a proxy --------------------------------------------------------------

def make_request(forwarded=None, host="9.9.9.9"):
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    return Request({"type": "http", "headers": headers, "client": (host, 1234)})


def test_proxy_headers_are_ignored_by_default_so_they_cannot_be_faked():
    assert limits.client_ip(make_request("1.1.1.1, 2.2.2.2")) == "9.9.9.9"


def test_with_a_trusted_proxy_the_last_forwarded_address_is_used(monkeypatch):
    monkeypatch.setattr(limits, "TRUST_PROXY_HEADERS", True)
    assert limits.client_ip(make_request("1.1.1.1, 2.2.2.2")) == "2.2.2.2"
    assert limits.client_ip(make_request()) == "9.9.9.9"  # no header: the socket address
