"""The usage report (backend/usage_report.py): the numbers it prints, and that it never prints who made a request."""
from datetime import timedelta

from backend import usage_report
from backend.db import SessionLocal, UsageEvent, utcnow


def add(endpoint, hours_ago, cost=0.0, tokens_in=0, tokens_out=0, client="c1", ip="ip1", version="v1"):
    with SessionLocal() as session:
        session.add(UsageEvent(
            client_id=client, ip_hash=ip, endpoint=endpoint, input_tokens=tokens_in, output_tokens=tokens_out,
            cost_usd=cost, prompt_version=version, created_at=utcnow() - timedelta(hours=hours_ago),
        ))
        session.commit()


def report():
    with SessionLocal() as session:
        events = session.query(UsageEvent).all()
    return usage_report.build_report(events, utcnow())


def test_empty_database_still_prints_a_report():
    text = report()
    assert "(no requests)" in text
    assert "AI spending today: $0.0000" in text


def test_totals_costs_and_averages():
    add("chat", 0.1, cost=0.0024, tokens_in=900, tokens_out=50)
    add("chat", 0.2, cost=0.0026, tokens_in=1100, tokens_out=70)
    add("summarize", 0.3, cost=0.0023, tokens_in=430, tokens_out=140)
    add("predict", 0.4)
    add("chat", 100 * 24)  # outside the 30 days window: not even loaded by main(), and not counted here
    text = report()
    assert "AI spending today: $0.0073" in text
    assert "one chat: 1000 tokens in, 60 out, $0.0025 on average (2 answered)" in text
    assert "one summarize: 430 tokens in, 140 out" in text
    assert "Last 30 days: AI cost $0.01" in text


def test_a_failed_call_counts_as_a_request_but_not_in_the_averages():
    add("chat", 0.1, cost=0.0, tokens_in=0, tokens_out=0)
    add("chat", 0.2, cost=0.0024, tokens_in=900, tokens_out=50)
    text = report()
    assert "(1 answered)" in text
    assert "chat" in text


def test_prompt_versions_are_counted_for_ai_requests_only():
    add("chat", 1, version="aaa")
    add("chat", 1, version="aaa")
    add("summarize", 1, version="bbb")
    add("predict", 1, version="ccc")
    text = report()
    assert "aaa" in text and "bbb" in text
    assert "ccc" not in text


def test_per_day_table_separates_days():
    add("chat", 0.1, cost=0.01, tokens_in=1, tokens_out=1)  # today
    add("chat", 30, cost=0.02, tokens_in=1, tokens_out=1)  # one to two days ago
    text = report()
    today = utcnow().strftime("%Y-%m-%d")
    row = next(line for line in text.splitlines() if line.strip().startswith(today))
    assert "0.0100" in row


def test_visitors_are_counted_but_never_named():
    add("chat", 1, client="browser-aaaa-1111", ip="hash-bbbb-2222")
    add("predict", 1, client="browser-cccc-3333", ip="hash-bbbb-2222")
    text = report()
    assert "today" in text and "2 / 1" in text
    for secret in ("browser-aaaa-1111", "browser-cccc-3333", "hash-bbbb-2222"):
        assert secret not in text
