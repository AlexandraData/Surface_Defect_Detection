"""Print how much the app was used and what the AI features cost. Counts only: no browser ids, no IP hashes.

Locally, from the project root:
    .venv\\Scripts\\python -m backend.usage_report
On the server (Session Manager shell):
    sudo bash /opt/surface/current/deploy/usage.sh

Usage events are deleted after 30 days (see db.USAGE_RETENTION_DAYS), so "last 30 days" is everything there is.
"""
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import select

from backend.db import SessionLocal, UsageEvent, aware, init_db, utcnow
from backend.limits import AI_ENDPOINTS, DAILY_BUDGET_USD

DAYS_SHOWN = 14
WINDOW_DAYS = 30


def _per_endpoint(events, title):
    totals = defaultdict(lambda: [0, 0, 0, 0.0])  # requests, input tokens, output tokens, cost
    for e in events:
        t = totals[e.endpoint]
        t[0] += 1
        t[1] += e.input_tokens or 0
        t[2] += e.output_tokens or 0
        t[3] += e.cost_usd or 0.0
    lines = ["", title, f"  {'endpoint':<10} {'requests':>9} {'input tok':>10} {'output tok':>11} {'cost USD':>9}"]
    for endpoint in sorted(totals):
        n, tin, tout, cost = totals[endpoint]
        lines.append(f"  {endpoint:<10} {n:>9} {tin:>10} {tout:>11} {cost:>9.4f}")
    if not totals:
        lines.append("  (no requests)")
    return lines


def _ai_cost(events):
    return sum((e.cost_usd or 0.0) for e in events if e.endpoint in AI_ENDPOINTS)


def build_report(events, now):
    """The report as text. `events` = all usage events from the last 30 days; `now` = current UTC time."""
    events = [(e, aware(e.created_at)) for e in events]
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)

    def since(start):
        return [e for e, at in events if at >= start]

    today_events = since(today)
    lines = _per_endpoint(today_events, "Today (UTC)")
    lines.append(f"  AI spending today: ${_ai_cost(today_events):.4f} of the ${DAILY_BUDGET_USD:.2f} daily budget")
    lines += _per_endpoint(since(now - timedelta(days=7)), "Last 7 days")

    # One row per day, today first. The AI cost is chat + summaries only (the paid calls).
    lines += ["", f"Per day, last {DAYS_SHOWN} days (UTC)", f"  {'date':<11} {'requests':>9} {'AI requests':>12} {'AI cost USD':>12}"]
    for back in range(DAYS_SHOWN):
        start = today - timedelta(days=back)
        day = [e for e, at in events if start <= at < start + timedelta(days=1)]
        ai = [e for e in day if e.endpoint in AI_ENDPOINTS]
        lines.append(f"  {start:%Y-%m-%d}  {len(day):>9} {len(ai):>12} {_ai_cost(day):>12.4f}")

    month = since(now - timedelta(days=WINDOW_DAYS))
    spent = _ai_cost(month)
    lines += ["", f"Last {WINDOW_DAYS} days: AI cost ${spent:.2f} (about ${spent / WINDOW_DAYS:.3f} a day)"]

    # What one answer costs: only calls that finished (a failed call has no tokens recorded).
    answered = [e for e in month if e.endpoint in AI_ENDPOINTS and (e.input_tokens or 0) > 0]
    for endpoint in AI_ENDPOINTS:
        done = [e for e in answered if e.endpoint == endpoint]
        if done:
            n = len(done)
            lines.append(
                f"  one {endpoint}: {sum(e.input_tokens for e in done) / n:.0f} tokens in, "
                f"{sum(e.output_tokens for e in done) / n:.0f} out, ${sum(e.cost_usd for e in done) / n:.4f} on average ({n} answered)"
            )

    # Which prompt text produced the answers (a change here after a release is expected).
    by_version = defaultdict(int)
    for e in month:
        if e.endpoint in AI_ENDPOINTS:
            by_version[e.prompt_version or "(none)"] += 1
    if by_version:
        lines += ["", f"AI requests by prompt version, last {WINDOW_DAYS} days"]
        lines += [f"  {version:<14} {n:>6}" for version, n in sorted(by_version.items(), key=lambda kv: -kv[1])]

    # Only how many, never who.
    lines += ["", "Visitors (distinct browsers / distinct IP addresses)"]
    for title, start in (("today", today), ("last 7 days", now - timedelta(days=7)), (f"last {WINDOW_DAYS} days", now - timedelta(days=WINDOW_DAYS))):
        part = since(start)
        browsers = len({e.client_id for e in part if e.client_id})
        ips = len({e.ip_hash for e in part})
        lines.append(f"  {title:<14} {browsers:>6} / {ips}")
    return "\n".join(lines)


def main() -> None:
    init_db()
    now = utcnow()
    with SessionLocal() as db:
        events = db.scalars(select(UsageEvent).where(UsageEvent.created_at >= now - timedelta(days=WINDOW_DAYS))).all()
    print(build_report(events, now))


if __name__ == "__main__":
    main()
