"""Print how much the AI features were used and what they cost.

Run from the project root:
    .venv\\Scripts\\python -m backend.usage_report
"""
from datetime import timedelta

from sqlalchemy import func, select

from backend.db import SessionLocal, UsageEvent, init_db, utcnow
from backend.limits import DAILY_BUDGET_USD


def main() -> None:
    init_db()
    now = utcnow()
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    with SessionLocal() as db:
        for title, since in (("Today (UTC)", today), ("Last 7 days", now - timedelta(days=7))):
            rows = db.execute(
                select(
                    UsageEvent.endpoint,
                    func.count(),
                    func.coalesce(func.sum(UsageEvent.input_tokens), 0),
                    func.coalesce(func.sum(UsageEvent.output_tokens), 0),
                    func.coalesce(func.sum(UsageEvent.cost_usd), 0.0),
                )
                .where(UsageEvent.created_at >= since)
                .group_by(UsageEvent.endpoint)
                .order_by(UsageEvent.endpoint)
            ).all()
            print(f"\n{title}")
            print(f"  {'endpoint':<10} {'requests':>9} {'input tok':>10} {'output tok':>11} {'cost USD':>9}")
            for endpoint, n, tokens_in, tokens_out, cost in rows:
                print(f"  {endpoint:<10} {n:>9} {tokens_in:>10} {tokens_out:>11} {cost:>9.4f}")
            if not rows:
                print("  (no requests)")
            if since == today:
                spent = sum(row[4] for row in rows if row[0] in ("chat", "summarize"))
                print(f"  AI spending today: ${spent:.4f} of the ${DAILY_BUDGET_USD:.2f} daily budget")


if __name__ == "__main__":
    main()
