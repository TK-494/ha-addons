"""Overview and drill-down endpoints.

Two reading levels, and the difference matters:

* **household** — internal transfers are excluded, so income and expenses mean
  money entering and leaving the household.
* **one account** — transfers are included, because from that account's side
  the money really did move.

`account_id` switches between them.
"""

from __future__ import annotations

from datetime import date, timedelta
from statistics import median
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import Integer, and_, case, cast, func, or_, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Account, Category, ImportBatch, Rule, Transaction, TransactionSplit
from ..services import periods, recurring, workdays

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


def _period_expr(config: periods.PeriodConfig):
    """SQL expression mapping a booking date to its period label `YYYY-MM`.

    The common case is arithmetic: with a start day of 24, 2026-08-23 belongs
    to 2026-07 and 2026-08-24 to 2026-08. Months whose real boundary differs —
    a salary paid on the Friday because the 25th was a Sunday — get an explicit
    branch covering just the days between the two dates. That keeps the CASE to
    one branch per shifted month instead of one per month in history.
    """
    start_day = config.effective_day
    if start_day <= 1:
        base = func.strftime("%Y-%m", Transaction.booked_on)
    else:
        base = case(
            (
                cast(func.strftime("%d", Transaction.booked_on), Integer) >= start_day,
                func.strftime("%Y-%m", Transaction.booked_on),
            ),
            else_=func.strftime("%Y-%m", func.date(Transaction.booked_on, "start of month", "-1 month")),
        )

    branches = []
    for (year, month), actual in sorted(config.overrides.items()):
        fixed = config.fixed_start(year, month)
        if actual == fixed:
            continue
        label = f"{year:04d}-{month:02d}"
        if actual < fixed:
            # Paid early: the days from the real date up to the fixed one
            # belong to this period, though the arithmetic says the previous.
            branches.append((
                and_(Transaction.booked_on >= actual, Transaction.booked_on < fixed), label
            ))
        else:
            # Paid late: those days still belong to the previous period.
            previous = periods.shift_period(year, month, -1)
            branches.append((
                and_(Transaction.booked_on >= fixed, Transaction.booked_on < actual),
                f"{previous[0]:04d}-{previous[1]:02d}",
            ))

    return case(*branches, else_=base) if branches else base


def _scope(stmt, account_id: Optional[int]):
    """Household scope hides internal transfers; a single-account scope keeps
    them, because that account's own cashflow includes them."""
    if account_id:
        return stmt.where(Transaction.account_id == account_id)
    return stmt.where(Transaction.is_internal.is_(False))


POSITIVE = case((Transaction.amount_cents > 0, Transaction.amount_cents), else_=0)
NEGATIVE = case((Transaction.amount_cents < 0, Transaction.amount_cents), else_=0)


def _range(config: periods.PeriodConfig, **kwargs) -> periods.PeriodRange:
    """`resolve_range`, with a malformed label answered as a 422 rather than a 500."""
    try:
        return periods.resolve_range(config, **kwargs)
    except ValueError as exc:
        raise HTTPException(422, f"Ongeldige periode: {exc}. Gebruik JJJJ-MM.") from exc


@router.get("/periods")
def period_options(db: Session = Depends(get_db)):
    """Everything the period picker needs: the current period, and every
    period from the oldest transaction up to now, newest first, with a
    readable label — so the picker is a plain <select> that works in every
    browser rather than an <input type=month> that does not."""
    config = periods.load_config(db)
    current = periods.period_of(date.today(), config)
    earliest = periods.earliest_period(db, config) or current

    # With the boundary on a salary day, "augustus" runs to late September —
    # so every option carries its real dates, or the list reads as if the
    # current month were missing.
    options = []
    cursor = current
    while cursor >= earliest:
        start, end = periods.period_bounds(*cursor, config)
        options.append({
            "value": periods.label_of(*cursor),
            "label": periods.human_label(*cursor),
            "start": start.isoformat(),
            "end": end.isoformat(),
        })
        cursor = periods.shift_period(*cursor, -1)

    return {
        "current": periods.label_of(*current),
        "earliest": periods.label_of(*earliest),
        "boundary": {"mode": config.mode, "day": config.effective_day},
        "options": options,
    }


@router.get("/summary")
def summary(
    db: Session = Depends(get_db),
    year: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
    from_label: Optional[str] = Query(None, alias="from"),
    to_label: Optional[str] = Query(None, alias="to"),
    account_id: Optional[int] = None,
):
    """KPI row for a period or a range of periods, with the equally long
    stretch before it for comparison."""
    config = periods.load_config(db)
    window = _range(config, from_label=from_label, to_label=to_label, year=year, month=month)
    year, month = window.last

    def totals(r: periods.PeriodRange) -> dict:
        start, end = r.start, r.end
        stmt = _scope(
            select(
                func.coalesce(func.sum(POSITIVE), 0),
                func.coalesce(func.sum(NEGATIVE), 0),
                func.count(),
            ).where(Transaction.booked_on >= start, Transaction.booked_on < end),
            account_id,
        )
        income, expenses, count = db.execute(stmt).one()
        return {
            "income": (income or 0) / 100,
            "expenses": (expenses or 0) / 100,
            "net": ((income or 0) + (expenses or 0)) / 100,
            "transactions": count,
            "start": start.isoformat(),
            "end": end.isoformat(),
        }

    current = totals(window)
    previous = totals(window.previous(config))

    # Income is not one thing. Salary is what you plan on; a Tikkie from a
    # friend, a refund, a sold bike — real money, but not income you can build
    # anything on. Split on the configured payer so the tile can say
    # "waarvan loon", and "overig" stands out when it is bigger than expected.
    # (Transfers from an own account that is *not* registered under
    # Rekeningen also land in "overig" — that is where to look first.)
    salary_stmt = periods._salary_query(config).with_only_columns(
        func.coalesce(func.sum(Transaction.amount_cents), 0)
    ).where(Transaction.booked_on >= window.start, Transaction.booked_on < window.end)
    if account_id:
        salary_stmt = salary_stmt.where(Transaction.account_id == account_id)
    income_salary = (db.scalar(salary_stmt) or 0) if config.salary.configured else None

    # What actually moved into savings this period. Transfers are excluded from
    # income and expenses, so this is the honest "saved" figure — the amount
    # that left the current accounts and stayed inside the household.
    start, end = window.start, window.end
    saved = db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_cents), 0))
        .join(Account, Account.id == Transaction.account_id)
        .where(
            Account.kind == "savings",
            Transaction.is_internal.is_(True),
            Transaction.booked_on >= start,
            Transaction.booked_on < end,
        )
    ) or 0

    savings_accounts = db.scalar(
        select(func.count()).select_from(Account).where(Account.kind == "savings")
    ) or 0

    income = current["income"]
    return {
        "savings_accounts": savings_accounts,
        "year": year,
        "month": month,
        "range": window.to_dict(),
        "scope": "account" if account_id else "household",
        **current,
        "saved": saved / 100,
        "income_salary": income_salary / 100 if income_salary is not None else None,
        "income_other": (income - income_salary / 100) if income_salary is not None else None,
        "savings_rate": round(100 * (income + current["expenses"]) / income, 1) if income > 0 else None,
        "previous": previous,
        "delta_income": round(current["income"] - previous["income"], 2),
        "delta_expenses": round(current["expenses"] - previous["expenses"], 2),
    }


@router.get("/cashflow")
def cashflow(
    db: Session = Depends(get_db),
    months: int = Query(12, ge=1, le=120),
    to_label: Optional[str] = Query(None, alias="to"),
    account_id: Optional[int] = None,
):
    """Income, expenses and net per period — one query for the whole range.

    `to` moves the window: `months` periods ending there instead of now, so
    the chart follows the period you are looking at."""
    config = periods.load_config(db)
    labels = _range(config, to_label=to_label, months=months).labels
    first_start, _ = periods.period_bounds(*labels[0], config)
    _, last_end = periods.period_bounds(*labels[-1], config)

    period = _period_expr(config).label("period")
    stmt = _scope(
        select(
            period,
            func.coalesce(func.sum(POSITIVE), 0),
            func.coalesce(func.sum(NEGATIVE), 0),
        ).where(Transaction.booked_on >= first_start, Transaction.booked_on < last_end),
        account_id,
    ).group_by(period)

    rows = {p: (income, expenses) for p, income, expenses in db.execute(stmt).all()}

    result = []
    for y, m in labels:
        income, expenses = rows.get(f"{y:04d}-{m:02d}", (0, 0))
        result.append({
            "period": f"{y:04d}-{m:02d}",
            "label": f"{m:02d}-{y}",
            "income": (income or 0) / 100,
            "expenses": abs(expenses or 0) / 100,
            "net": ((income or 0) + (expenses or 0)) / 100,
        })
    return result


@router.get("/by-category")
def by_category(
    db: Session = Depends(get_db),
    year: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
    from_label: Optional[str] = Query(None, alias="from"),
    to_label: Optional[str] = Query(None, alias="to"),
    account_id: Optional[int] = None,
    direction: Literal["out", "in"] = "out",
):
    config = periods.load_config(db)
    window = _range(config, from_label=from_label, to_label=to_label, year=year, month=month)
    start, end = window.start, window.end

    amount_filter = Transaction.amount_cents < 0 if direction == "out" else Transaction.amount_cents > 0

    # Whole transactions — everything that has not been split apart.
    split_ids = select(TransactionSplit.transaction_id).distinct()
    whole = _scope(
        select(
            Category.id, Category.name, Category.color,
            func.coalesce(func.sum(Transaction.amount_cents), 0),
            func.count(),
        )
        .join(Category, Category.id == Transaction.category_id, isouter=True)
        .where(
            Transaction.booked_on >= start, Transaction.booked_on < end, amount_filter,
            Transaction.id.not_in(split_ids),
        ),
        account_id,
    ).group_by(Category.id)

    # The parts of split transactions count individually: a salary divided into
    # base pay and travel allowance belongs to both, in the right proportions.
    part_amount = TransactionSplit.amount_cents
    parts = _scope(
        select(
            Category.id, Category.name, Category.color,
            func.coalesce(func.sum(part_amount), 0),
            func.count(),
        )
        .select_from(TransactionSplit)
        .join(Transaction, Transaction.id == TransactionSplit.transaction_id)
        .join(Category, Category.id == TransactionSplit.category_id, isouter=True)
        .where(
            Transaction.booked_on >= start, Transaction.booked_on < end,
            part_amount < 0 if direction == "out" else part_amount > 0,
        ),
        account_id,
    ).group_by(Category.id)

    totals: dict = {}
    for cid, name, color, total, count in db.execute(whole).all() + db.execute(parts).all():
        entry = totals.setdefault(cid, {"name": name, "color": color, "cents": 0, "count": 0})
        entry["cents"] += total or 0
        entry["count"] += count

    return [
        {
            "category_id": cid,
            "name": entry["name"] or "Zonder categorie",
            "color": entry["color"] or "#94a3b8",
            "amount": abs(entry["cents"]) / 100,
            "transactions": entry["count"],
        }
        for cid, entry in sorted(totals.items(), key=lambda kv: -abs(kv[1]["cents"]))
    ]


@router.get("/balance-history")
def balance_history(
    db: Session = Depends(get_db),
    months: int = Query(24, ge=1, le=240),
):
    """Closing balance per account per period, plus the household total.

    Uses the bank's own running balance rather than a cumulative sum of
    amounts, so the line matches the statement exactly.
    """
    config = periods.load_config(db)
    labels = periods.recent_periods(months, config)
    first_start, _ = periods.period_bounds(*labels[0], config)

    period = _period_expr(config).label("period")
    ranked = (
        select(
            Transaction.account_id,
            period,
            Transaction.balance_after_cents,
            func.row_number().over(
                partition_by=[Transaction.account_id, period],
                order_by=[Transaction.booked_on.desc(), Transaction.id.desc()],
            ).label("rn"),
        )
        .where(
            Transaction.balance_after_cents.isnot(None),
            Transaction.booked_on >= first_start,
        )
        .subquery()
    )

    rows = db.execute(
        select(ranked.c.account_id, ranked.c.period, ranked.c.balance_after_cents)
        .where(ranked.c.rn == 1)
    ).all()

    accounts = {
        a.id: a for a in db.scalars(select(Account).where(Account.archived.is_(False))).all()
    }
    by_account: dict[int, dict[str, int]] = {}
    for account_id, period_label, balance in rows:
        by_account.setdefault(account_id, {})[period_label] = balance

    series = []
    for account_id, account in accounts.items():
        points = by_account.get(account_id, {})
        carried = None
        values = []
        for y, m in labels:
            key = f"{y:04d}-{m:02d}"
            # Carry the last known balance through months without activity —
            # a dormant savings account still holds its money.
            carried = points.get(key, carried)
            values.append(None if carried is None else carried / 100)
        series.append({
            "account_id": account_id,
            "label": account.label,
            "kind": account.kind,
            "include_in_networth": account.include_in_networth,
            "values": values,
        })

    totals = []
    for index in range(len(labels)):
        present = [
            s["values"][index] for s in series
            if s["include_in_networth"] and s["values"][index] is not None
        ]
        totals.append(round(sum(present), 2) if present else None)

    return {
        "periods": [f"{m:02d}-{y}" for y, m in labels],
        "series": series,
        "total": totals,
    }


RANGE_LABELS = {1: "deze periode", 3: "3 maanden", 6: "6 maanden", 12: "12 maanden", 0: "alles"}


@router.get("/expense-breakdown")
def expense_breakdown(
    db: Session = Depends(get_db),
    kind: Literal["fixed", "variable", "all"] = "variable",
    months: int = Query(6, ge=0, le=240),
    from_label: Optional[str] = Query(None, alias="from"),
    to_label: Optional[str] = Query(None, alias="to"),
):
    """Expenses over a range, split fixed or variable.

    `from`/`to` name the range outright; without them `months` counts back
    from now, and `months=0` means everything on record. The range matters
    more here than on the overview: a single month of variable spending is
    mostly noise, and "what does this actually cost me" only has an answer
    over several.
    """
    config = periods.load_config(db)
    window = None

    if from_label or to_label:
        window = _range(config, from_label=from_label, to_label=to_label)
        labels = window.labels
        start, end = window.start, window.end
    elif months == 0:
        first = db.scalar(select(func.min(Transaction.booked_on)))
        start = date.fromisoformat(first) if isinstance(first, str) else first
        if start is None:
            start = date.today()
        _, end = periods.period_bounds(*periods.period_of(date.today(), config), config)
        labels = []
    else:
        labels = periods.recent_periods(months, config)
        start, _ = periods.period_bounds(*labels[0], config)
        _, end = periods.period_bounds(*labels[-1], config)

    committed = [g for g in recurring.detect(db, config) if g.is_committed]
    committed_ids = recurring.recurring_transaction_ids(committed)

    rows = db.execute(
        select(
            Transaction.id, Transaction.amount_cents, Transaction.booked_on,
            Transaction.counter_name, Transaction.description, Transaction.counter_iban,
            Transaction.one_off,
            Category.id, Category.name, Category.color,
        )
        .join(Category, Category.id == Transaction.category_id, isouter=True)
        .where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents < 0,
            Transaction.booked_on >= start, Transaction.booked_on < end,
        )
    ).all()

    # Money that goes out to an account that also pays you is rarely spending.
    # It is a savings or investment account the app has not been told about, a
    # joint account, or somebody you settle up with. Counting it as an expense
    # is what makes a variable total exceed an income — so it gets named
    # instead of silently inflating the number.
    incoming = dict(db.execute(
        select(Transaction.counter_iban, func.coalesce(func.sum(Transaction.amount_cents), 0))
        .where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents > 0,
            Transaction.counter_iban.is_not(None), Transaction.counter_iban != "",
            Transaction.booked_on >= start, Transaction.booked_on < end,
        )
        .group_by(Transaction.counter_iban)
    ).all())

    by_category: dict[str, dict] = {}
    by_party: dict[str, dict] = {}
    per_period: dict[str, int] = {}
    total = 0
    fixed_total = 0
    variable_total = 0

    round_trip: dict[str, dict] = {}

    one_off_total = 0
    one_off_count = 0

    for tx_id, amount, booked_on, counter, description, counter_iban, one_off, cid, name, color in rows:
        value = abs(amount)
        is_fixed = tx_id in committed_ids
        if is_fixed:
            fixed_total += value
        else:
            variable_total += value
        if kind == "fixed" and not is_fixed:
            continue
        if kind == "variable" and is_fixed:
            continue

        total += value
        key = name or "Zonder categorie"
        entry = by_category.setdefault(
            key, {"category_id": cid, "name": key, "color": color or "#94a3b8", "cents": 0, "transactions": 0}
        )
        entry["cents"] += value
        entry["transactions"] += 1

        party = (counter or description or "onbekend")[:60]
        pentry = by_party.setdefault(party, {"name": party, "cents": 0, "transactions": 0})
        pentry["cents"] += value
        pentry["transactions"] += 1

        if counter_iban and counter_iban in incoming:
            rentry = round_trip.setdefault(counter_iban, {
                "iban": counter_iban, "name": party,
                "paid_out": 0, "received": incoming[counter_iban], "transactions": 0,
            })
            rentry["paid_out"] += value
            rentry["transactions"] += 1

        if one_off:
            # Counted in the total and in its category — the money did leave —
            # but kept out of the per-month series, which exists to answer
            # "what does a month cost" and cannot answer that with a motorbike
            # in it.
            one_off_total += value
            one_off_count += 1
            continue

        year, month = periods.period_of(
            booked_on if not isinstance(booked_on, str) else date.fromisoformat(booked_on), config
        )
        label = f"{year:04d}-{month:02d}"
        per_period[label] = per_period.get(label, 0) + value

    categories = sorted(
        (
            {
                "category_id": e["category_id"],
                "name": e["name"], "color": e["color"],
                "amount": e["cents"] / 100,
                "transactions": e["transactions"],
                "share": round(100 * e["cents"] / total, 1) if total else 0,
            }
            for e in by_category.values()
        ),
        key=lambda e: -e["amount"],
    )

    if labels:
        trend = [
            {"label": f"{m:02d}-{y}", "amount": per_period.get(f"{y:04d}-{m:02d}", 0) / 100}
            for y, m in labels
        ]
        span = len(labels)
    else:
        trend = [
            {"label": key, "amount": value / 100}
            for key, value in sorted(per_period.items())
        ]
        span = max(1, len(per_period))

    # Median next to the mean, because the mean is the wrong summary for
    # spending: one month with a car repair, a holiday paid up front or a
    # transfer to an account the app does not know about drags it somewhere no
    # month actually was. The median says what a normal month costs, and the
    # gap between the two is itself the signal that something is off.
    trend_values = [row["amount"] for row in trend]
    monthly_median = round(median(trend_values), 2) if trend_values else 0
    busiest = max(trend, key=lambda row: row["amount"], default=None)

    return {
        "kind": kind,
        "range": {
            "months": months,
            "label": window.to_dict()["label"] if window else RANGE_LABELS.get(months, f"{months} maanden"),
            "start": start.isoformat(),
            "end": end.isoformat(),
            "periods": span,
            **({"from": window.to_dict()["from"], "to": window.to_dict()["to"]} if window else {}),
        },
        "total": total / 100,
        "monthly_average": round((total - one_off_total) / 100 / span, 2) if span else 0,
        "monthly_median": monthly_median,
        "one_off": {
            "total": one_off_total / 100,
            "transactions": one_off_count,
        },
        "busiest_period": busiest if busiest and len(trend) > 1 else None,
        "round_trip": {
            "total": sum(e["paid_out"] for e in round_trip.values()) / 100,
            "share": round(100 * sum(e["paid_out"] for e in round_trip.values()) / total, 1)
            if total else 0,
            "parties": sorted(
                (
                    {
                        "iban": e["iban"], "name": e["name"],
                        "paid_out": e["paid_out"] / 100,
                        "received": e["received"] / 100,
                        "net": (e["paid_out"] - e["received"]) / 100,
                        "transactions": e["transactions"],
                    }
                    for e in round_trip.values()
                ),
                key=lambda e: -e["paid_out"],
            )[:8],
        },
        "transactions": sum(e["transactions"] for e in by_category.values()),
        "by_category": categories,
        "top_counterparties": sorted(
            ({"name": e["name"], "amount": e["cents"] / 100, "transactions": e["transactions"]}
             for e in by_party.values()),
            key=lambda e: -e["amount"],
        )[:15],
        "trend": trend,
        "fixed_total": fixed_total / 100,
        "variable_total": variable_total / 100,
        "share_of_expenses": round(100 * total / (fixed_total + variable_total), 1)
        if (fixed_total + variable_total) else None,
    }


@router.get("/cost-structure")
def cost_structure(
    db: Session = Depends(get_db),
    year: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
    months: int = Query(6, ge=1, le=36),
):
    """What lies fixed and what is yours to steer.

    "Recurring" is not the same as "fixed". The supermarket repeats every week
    and the fuel station every fortnight, but nobody collects them — skipping
    them is a decision you can make. A direct-debit mandate is not. So a cost
    counts as fixed when it is mandated, or when it repeats at a genuinely
    stable amount (which catches card subscriptions).
    """
    config = periods.load_config(db)
    if year is None or month is None:
        year, month = periods.period_of(date.today(), config)
    start, end = periods.period_bounds(year, month, config)

    groups = [g for g in recurring.detect(db, config) if g.is_active]
    committed = [g for g in groups if g.is_committed]
    committed_ids = recurring.recurring_transaction_ids(committed)

    items = sorted(
        (
            {
                "label": g.label,
                "category": g.category_name,
                "monthly": abs(g.monthly_equivalent_cents) / 100,
                "amount": abs(g.typical_amount_cents) / 100,
                "interval": g.interval,
                "mandated": bool(g.creditor_id),
                "last_seen": g.last_seen.isoformat(),
                "amount_changed": g.amount_changed,
            }
            for g in committed
        ),
        key=lambda item: -item["monthly"],
    )

    fixed_monthly = sum(item["monthly"] for item in items)

    fixed_by_category: dict[str, float] = {}
    for item in items:
        name = item["category"] or "Zonder categorie"
        fixed_by_category[name] = fixed_by_category.get(name, 0) + item["monthly"]

    # What actually went out this period, split the same way.
    rows = db.execute(
        select(Transaction.id, Transaction.amount_cents, Category.name, Category.color)
        .join(Category, Category.id == Transaction.category_id, isouter=True)
        .where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents < 0,
            Transaction.booked_on >= start, Transaction.booked_on < end,
        )
    ).all()

    period_fixed = 0
    period_variable = 0
    variable_by_category: dict[str, dict] = {}
    for tx_id, amount, name, color in rows:
        if tx_id in committed_ids:
            period_fixed += abs(amount)
            continue
        period_variable += abs(amount)
        key = name or "Zonder categorie"
        entry = variable_by_category.setdefault(
            key, {"name": key, "color": color or "#94a3b8", "amount": 0, "transactions": 0}
        )
        entry["amount"] += abs(amount)
        entry["transactions"] += 1

    for entry in variable_by_category.values():
        entry["amount"] = entry["amount"] / 100

    income = db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_cents), 0)).where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents > 0,
            Transaction.booked_on >= start, Transaction.booked_on < end,
        )
    ) or 0

    total_spend = period_fixed + period_variable
    return {
        "period": {"year": year, "month": month, "start": start.isoformat(), "end": end.isoformat()},
        "monthly_commitment": round(fixed_monthly, 2),
        "items": items,
        "fixed_by_category": sorted(
            ({"name": k, "amount": round(v, 2)} for k, v in fixed_by_category.items()),
            key=lambda entry: -entry["amount"],
        ),
        "period_fixed": period_fixed / 100,
        "period_variable": period_variable / 100,
        "period_total": total_spend / 100,
        "share_fixed": round(100 * period_fixed / total_spend, 1) if total_spend else None,
        "income": income / 100,
        "fixed_share_of_income": round(100 * period_fixed / income, 1) if income else None,
        "left_after_fixed": (income - period_fixed) / 100,
        "variable_by_category": sorted(
            variable_by_category.values(), key=lambda entry: -entry["amount"]
        )[:12],
        "excluded_recurring": len(groups) - len(committed),
    }


@router.get("/fixed-variable")
def fixed_variable(
    db: Session = Depends(get_db),
    months: int = Query(6, ge=1, le=36),
):
    """Recurring commitments versus discretionary spend.

    "What do I actually need per month" is the number this answers, and it is
    only meaningful because recurring detection is real rather than a guess
    from category names.
    """
    config = periods.load_config(db)
    groups = recurring.detect(db, config)
    fixed_ids = recurring.recurring_transaction_ids(groups)

    labels = periods.recent_periods(months, config)
    first_start, _ = periods.period_bounds(*labels[0], config)
    _, last_end = periods.period_bounds(*labels[-1], config)

    period = _period_expr(config).label("period")
    rows = db.execute(
        select(period, Transaction.id, Transaction.amount_cents)
        .where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents < 0,
            # A month-by-month trend with a motorbike in it is a chart of one
            # purchase. Same rule as the expense tabs, or the two disagree.
            Transaction.one_off.is_(False),
            Transaction.booked_on >= first_start,
            Transaction.booked_on < last_end,
        )
    ).all()

    buckets: dict[str, dict[str, int]] = {}
    for period_label, tx_id, amount in rows:
        bucket = buckets.setdefault(period_label, {"fixed": 0, "variable": 0})
        bucket["fixed" if tx_id in fixed_ids else "variable"] += abs(amount)

    result = []
    for y, m in labels:
        bucket = buckets.get(f"{y:04d}-{m:02d}", {"fixed": 0, "variable": 0})
        result.append({
            "period": f"{y:04d}-{m:02d}",
            "label": f"{m:02d}-{y}",
            "fixed": bucket["fixed"] / 100,
            "variable": bucket["variable"] / 100,
        })

    active = [g for g in groups if g.is_active]
    return {
        "months": result,
        "recurring_count": len(active),
        "monthly_commitment": round(sum(abs(g.monthly_equivalent_cents) for g in active) / 100, 2),
    }


RECURRING_SORTS = ("monthly", "amount", "last_seen", "first_seen", "label", "occurrences")


@router.get("/recurring")
def recurring_payments(
    db: Session = Depends(get_db),
    only_active: bool = True,
    search: Optional[str] = Query(None, max_length=100),
    interval: Optional[str] = Query(None, max_length=20),
    category: Optional[str] = Query(None, max_length=80),
    kind: Optional[Literal["fixed", "variable"]] = None,
    source: Optional[Literal["mandate", "name"]] = None,
    changed_only: bool = False,
    min_monthly: Optional[float] = None,
    max_monthly: Optional[float] = None,
    sort: Literal["monthly", "amount", "last_seen", "first_seen", "label", "occurrences"] = "monthly",
    desc: bool = True,
):
    """Detected subscriptions and standing charges, filterable.

    The unfiltered list is long enough that scanning it stops being useful, and
    the questions people actually ask are narrow: what do my monthly
    subscriptions cost together, which annual policies are coming up, what
    changed price. Totals are computed over the *filtered* set so those
    questions get a number rather than a list to add up by hand.
    """
    config = periods.load_config(db)
    everything = recurring.detect(db, config)
    if only_active:
        everything = [g for g in everything if g.is_active]

    # Facet counts come from the pre-filter set, so the dropdown still shows
    # what else is available once a filter is on.
    intervals: dict[str, int] = {}
    categories: dict[str, int] = {}
    for group in everything:
        intervals[group.interval] = intervals.get(group.interval, 0) + 1
        name = group.category_name or "Zonder categorie"
        categories[name] = categories.get(name, 0) + 1

    groups = everything
    if search:
        needle = search.strip().lower()
        groups = [
            g for g in groups
            if needle in g.label.lower() or needle in (g.category_name or "").lower()
        ]
    if interval:
        groups = [g for g in groups if g.interval == interval]
    if category:
        groups = [g for g in groups if (g.category_name or "Zonder categorie") == category]
    if kind == "fixed":
        groups = [g for g in groups if g.is_committed]
    elif kind == "variable":
        groups = [g for g in groups if not g.is_committed]
    if source == "mandate":
        groups = [g for g in groups if g.creditor_id]
    elif source == "name":
        groups = [g for g in groups if not g.creditor_id]
    if changed_only:
        groups = [g for g in groups if g.amount_changed]
    if min_monthly is not None:
        groups = [g for g in groups if abs(g.monthly_equivalent_cents) >= min_monthly * 100]
    if max_monthly is not None:
        groups = [g for g in groups if abs(g.monthly_equivalent_cents) <= max_monthly * 100]

    keys = {
        "monthly": lambda g: abs(g.monthly_equivalent_cents),
        "amount": lambda g: abs(g.typical_amount_cents),
        "last_seen": lambda g: g.last_seen,
        "first_seen": lambda g: g.first_seen,
        "label": lambda g: g.label.lower(),
        "occurrences": lambda g: g.occurrences,
    }
    groups.sort(key=keys[sort], reverse=desc)

    monthly_total = sum(abs(g.monthly_equivalent_cents) for g in groups) / 100
    return {
        "items": [recurring.serialise(g) for g in groups],
        "count": len(groups),
        "total_count": len(everything),
        "monthly_total": round(monthly_total, 2),
        "yearly_total": round(monthly_total * 12, 2),
        "fixed_total": round(
            sum(abs(g.monthly_equivalent_cents) for g in groups if g.is_committed) / 100, 2
        ),
        "facets": {
            "intervals": [
                {"value": k, "count": v}
                for k, v in sorted(intervals.items(), key=lambda kv: -kv[1])
            ],
            "categories": [
                {"value": k, "count": v}
                for k, v in sorted(categories.items(), key=lambda kv: -kv[1])
            ],
        },
    }


@router.get("/top-counterparties")
def top_counterparties(
    db: Session = Depends(get_db),
    year: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
    months: int = Query(1, ge=1, le=120),
    limit: int = Query(10, ge=1, le=50),
):
    config = periods.load_config(db)
    if year is None or month is None:
        year, month = periods.period_of(date.today(), config)
    labels = periods.recent_periods(months, config) if months > 1 else [(year, month)]
    start, _ = periods.period_bounds(*labels[0], config)
    _, end = periods.period_bounds(*labels[-1], config)

    name = func.coalesce(func.nullif(Transaction.counter_name, ""), Transaction.description)
    stmt = (
        select(name, func.sum(Transaction.amount_cents), func.count())
        .where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents < 0,
            Transaction.booked_on >= start,
            Transaction.booked_on < end,
        )
        .group_by(name)
        .order_by(func.sum(Transaction.amount_cents))
        .limit(limit)
    )
    return [
        {"name": counterparty, "amount": abs(total or 0) / 100, "transactions": count}
        for counterparty, total, count in db.execute(stmt).all()
    ]


@router.get("/year-over-year")
def year_over_year(db: Session = Depends(get_db), years: int = Query(3, ge=2, le=9)):
    """Per-year totals and a month-by-month comparison. Worth having only
    because the Rabobank export reaches back to 2018."""
    current_year = date.today().year
    first = current_year - years + 1

    rows = db.execute(
        select(
            func.strftime("%Y", Transaction.booked_on),
            func.strftime("%m", Transaction.booked_on),
            func.coalesce(func.sum(POSITIVE), 0),
            func.coalesce(func.sum(NEGATIVE), 0),
        )
        .where(
            Transaction.is_internal.is_(False),
            Transaction.booked_on >= date(first, 1, 1),
        )
        .group_by(func.strftime("%Y", Transaction.booked_on), func.strftime("%m", Transaction.booked_on))
    ).all()

    per_year: dict[int, dict] = {}
    for year_text, month_text, income, expenses in rows:
        year = int(year_text)
        entry = per_year.setdefault(year, {"year": year, "income": 0, "expenses": 0, "months": [0] * 12})
        entry["income"] += (income or 0) / 100
        entry["expenses"] += abs(expenses or 0) / 100
        entry["months"][int(month_text) - 1] = abs(expenses or 0) / 100

    return sorted(per_year.values(), key=lambda e: e["year"])


@router.get("/category/{category_id}")
def category_detail(
    category_id: int,
    db: Session = Depends(get_db),
    months: int = Query(12, ge=1, le=120),
):
    category = db.get(Category, category_id)
    if category is None:
        raise HTTPException(404, "Categorie niet gevonden.")

    config = periods.load_config(db)
    labels = periods.recent_periods(months, config)
    first_start, _ = periods.period_bounds(*labels[0], config)
    _, last_end = periods.period_bounds(*labels[-1], config)

    period = _period_expr(config).label("period")
    rows = dict(db.execute(
        select(period, func.coalesce(func.sum(Transaction.amount_cents), 0))
        .where(
            Transaction.category_id == category_id,
            Transaction.is_internal.is_(False),
            Transaction.booked_on >= first_start,
            Transaction.booked_on < last_end,
        )
        .group_by(period)
    ).all())

    trend = [
        {"label": f"{m:02d}-{y}", "amount": abs(rows.get(f"{y:04d}-{m:02d}", 0) or 0) / 100}
        for y, m in labels
    ]

    name = func.coalesce(func.nullif(Transaction.counter_name, ""), Transaction.description)
    merchants = db.execute(
        select(name, func.sum(Transaction.amount_cents), func.count())
        .where(
            Transaction.category_id == category_id,
            Transaction.booked_on >= first_start,
        )
        .group_by(name)
        .order_by(func.sum(Transaction.amount_cents))
        .limit(10)
    ).all()

    amounts = [point["amount"] for point in trend]
    active = [a for a in amounts if a > 0]
    return {
        "category": {"id": category.id, "name": category.name, "color": category.color},
        "trend": trend,
        "average": round(sum(active) / len(active), 2) if active else 0,
        "total": round(sum(amounts), 2),
        "merchants": [
            {"name": n, "amount": abs(total or 0) / 100, "transactions": count}
            for n, total, count in merchants
        ],
    }


@router.get("/counterparty")
def counterparty_detail(
    db: Session = Depends(get_db),
    name: str = Query(..., min_length=2, max_length=200),
):
    needle = f"%{name.strip()}%"
    condition = or_(Transaction.counter_name.ilike(needle), Transaction.description.ilike(needle))

    total, count, first, last = db.execute(
        select(
            func.coalesce(func.sum(Transaction.amount_cents), 0),
            func.count(),
            func.min(Transaction.booked_on),
            func.max(Transaction.booked_on),
        ).where(condition, Transaction.is_internal.is_(False))
    ).one()

    config = periods.load_config(db)
    period = _period_expr(config).label("period")
    history = db.execute(
        select(period, func.coalesce(func.sum(Transaction.amount_cents), 0))
        .where(condition, Transaction.is_internal.is_(False))
        .group_by(period)
        .order_by(period)
    ).all()

    return {
        "name": name,
        "total": abs(total or 0) / 100,
        "transactions": count,
        "first_seen": first if isinstance(first, str) else (first.isoformat() if first else None),
        "last_seen": last if isinstance(last, str) else (last.isoformat() if last else None),
        "history": [{"label": p, "amount": abs(amount or 0) / 100} for p, amount in history],
    }


class AssignGroup(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    category_id: int
    # A rule means the next import lands correctly too; without one you are
    # signing up to do this again next month.
    create_rule: bool = True


@router.post("/uncategorised/assign")
def assign_group(payload: AssignGroup, db: Session = Depends(get_db)):
    """Categorise a whole worklist group at once.

    Matching uses the same expression the grouping does, so what you clicked is
    exactly what gets changed — no wider, no narrower.
    """
    if db.get(Category, payload.category_id) is None:
        raise HTTPException(422, "Categorie bestaat niet.")

    grouped = func.coalesce(func.nullif(Transaction.counter_name, ""), Transaction.description)
    targets = db.scalars(
        select(Transaction).where(
            grouped == payload.name,
            Transaction.category_id.is_(None),
            Transaction.is_internal.is_(False),
        )
    ).all()

    for tx in targets:
        tx.category_id = payload.category_id
        tx.category_locked = True

    rule_id = None
    if payload.create_rule and targets:
        sample = targets[0]
        field = "counter_name" if sample.counter_name.strip() else "description"
        value = payload.name[:200]
        exists = db.scalar(
            select(Rule.id).where(
                Rule.field == field, Rule.operator == "contains",
                func.lower(Rule.value) == value.lower(),
            ).limit(1)
        )
        if exists is None:
            rule = Rule(
                priority=1, field=field, operator="contains", value=value,
                category_id=payload.category_id, origin="transaction",
                source_transaction_id=sample.id,
            )
            db.add(rule)
            db.flush()
            rule_id = rule.id

    db.commit()
    return {"updated": len(targets), "rule_id": rule_id}


@router.get("/uncategorised")
def uncategorised(db: Session = Depends(get_db), limit: int = Query(25, ge=1, le=100)):
    """Worklist: what the rules did not catch, biggest amounts first, so the
    money that matters gets handled before the €2 coffees."""
    name = func.coalesce(func.nullif(Transaction.counter_name, ""), Transaction.description)
    rows = db.execute(
        select(name, func.sum(Transaction.amount_cents), func.count(), func.max(Transaction.id))
        .where(Transaction.category_id.is_(None), Transaction.is_internal.is_(False))
        .group_by(name)
        .order_by(func.abs(func.sum(Transaction.amount_cents)).desc())
        .limit(limit)
    ).all()

    total, amount = db.execute(
        select(
            func.count(),
            func.coalesce(func.sum(func.abs(Transaction.amount_cents)), 0),
        ).where(Transaction.category_id.is_(None), Transaction.is_internal.is_(False))
    ).one()

    categorised = db.scalar(
        select(func.count()).select_from(Transaction)
        .where(Transaction.category_id.isnot(None), Transaction.is_internal.is_(False))
    ) or 0

    return {
        "total_uncategorised": total,
        "total_amount": (amount or 0) / 100,
        "categorised": categorised,
        # What fraction of the ledger is already sorted — the number that tells
        # you whether working this list is nearly done or barely started.
        "progress": round(100 * categorised / (categorised + total), 1) if (categorised + total) else 100.0,
        "groups": [
            {
                "name": n,
                "amount": (amount or 0) / 100,
                "transactions": count,
                "sample_transaction_id": sample_id,
            }
            for n, amount, count, sample_id in rows
        ],
    }


STALE_MIN_DAYS = 10
STALE_GAP_FACTOR = 3
# Below this rhythm a commitment can fall more than once in one period
# (weekly, fortnightly); from here on it is once per period at most.
SHORT_CADENCE_DAYS = 25


def _coverage_of(db: Session, account: Account, today: date) -> dict:
    """How current one account's data is — and whether that is a problem.

    Two things a plain "days since the last transaction" gets wrong:

    * The data is as fresh as the last *export* that covered the account, not
      the last booking. A CSV uploaded yesterday says everything up to
      yesterday, even if the last movement was two months ago.
    * Quiet accounts are quiet. A savings account that moves once a month is
      not stale after ten days; a current account that moves daily is. So the
      threshold is the account's own rhythm — three times its typical gap
      between transactions over the past year, and never under ten days.
    """
    last = db.scalar(
        select(func.max(Transaction.booked_on)).where(Transaction.account_id == account.id)
    )
    last_tx = date.fromisoformat(last) if isinstance(last, str) else last

    # Newest upload in which this account appeared.
    uploaded = db.scalar(
        select(func.max(ImportBatch.uploaded_at))
        .join(Transaction, Transaction.import_batch_id == ImportBatch.id)
        .where(Transaction.account_id == account.id, ImportBatch.committed.is_(True))
    )
    if isinstance(uploaded, str):
        uploaded = date.fromisoformat(uploaded[:10])
    elif uploaded is not None:
        uploaded = uploaded.date()

    current_through = max(d for d in (last_tx, uploaded) if d) if (last_tx or uploaded) else None

    # The account's own rhythm: median gap between booking days, last year.
    days = db.scalars(
        select(Transaction.booked_on)
        .where(Transaction.account_id == account.id, Transaction.booked_on >= today - timedelta(days=365))
        .distinct()
        .order_by(Transaction.booked_on)
    ).all()
    days = [date.fromisoformat(d) if isinstance(d, str) else d for d in days]
    gaps = sorted((b - a).days for a, b in zip(days, days[1:]))
    typical_gap = gaps[len(gaps) // 2] if gaps else None
    threshold = max(STALE_MIN_DAYS, STALE_GAP_FACTOR * typical_gap) if typical_gap else STALE_MIN_DAYS

    behind = (today - current_through).days if current_through else None
    return {
        "account_id": account.id,
        "label": account.label,
        "last_transaction": last_tx.isoformat() if last_tx else None,
        "last_upload": uploaded.isoformat() if uploaded else None,
        "current_through": current_through.isoformat() if current_through else None,
        "days_behind": behind,
        "typical_gap_days": typical_gap,
        "stale_after_days": threshold,
        "stale": behind is not None and behind > threshold,
    }


@router.get("/available")
def available(
    db: Session = Depends(get_db),
    year: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
):
    """How much of this period is still yours to spend, and how long it has to
    last.

    "Income minus what you spent" is not the answer: the rent has not gone out
    yet on the 3rd. So the recurring commitments still due before the period
    ends are subtracted too — otherwise the figure looks generous exactly when
    it should not.

    Income is reported split into fixed and variable, because a travel
    allowance is not something to build a standing commitment on.
    """
    config = periods.load_config(db)
    if year is None or month is None:
        year, month = periods.period_of(date.today(), config)
    start, end = periods.period_bounds(year, month, config)
    today = date.today()

    # ── how far the data actually reaches ───────────────────────────────────
    accounts = db.scalars(select(Account).where(Account.archived.is_(False))).all()
    coverage = []
    for account in accounts:
        c = _coverage_of(db, account, today)
        coverage.append(c)

    dated = [c for c in coverage if c["last_transaction"]]
    data_through = max((c["current_through"] for c in dated), default=None)
    stale = [c for c in dated if c["stale"]]

    # ── income, split into what you can and cannot count on ─────────────────
    def income_parts() -> tuple[int, int]:
        fixed = variable = 0

        split_ids = select(TransactionSplit.transaction_id).distinct()
        rows = db.execute(
            select(Transaction.amount_cents, Category.variable_income)
            .join(Category, Category.id == Transaction.category_id, isouter=True)
            .where(
                Transaction.is_internal.is_(False),
                Transaction.amount_cents > 0,
                Transaction.booked_on >= start, Transaction.booked_on < end,
                Transaction.id.not_in(split_ids),
            )
        ).all()
        part_rows = db.execute(
            select(TransactionSplit.amount_cents, Category.variable_income)
            .select_from(TransactionSplit)
            .join(Transaction, Transaction.id == TransactionSplit.transaction_id)
            .join(Category, Category.id == TransactionSplit.category_id, isouter=True)
            .where(
                Transaction.is_internal.is_(False),
                TransactionSplit.amount_cents > 0,
                Transaction.booked_on >= start, Transaction.booked_on < end,
            )
        ).all()

        for amount, is_variable in rows + part_rows:
            if is_variable:
                variable += amount
            else:
                fixed += amount
        return fixed, variable

    fixed_income, variable_income = income_parts()

    spent = abs(db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_cents), 0)).where(
            Transaction.is_internal.is_(False),
            Transaction.amount_cents < 0,
            Transaction.booked_on >= start, Transaction.booked_on < end,
        )
    ) or 0)

    # ── recurring commitments still to come in this period ──────────────────
    # Only genuine commitments (`is_committed`: a direct-debit mandate, or an
    # amount so stable it is a subscription). Recurring detection also finds
    # the supermarket and the takeaway — those repeat, but nobody is going to
    # collect them, and counting them as money already spoken for makes the
    # free figure look far worse than it is.
    groups = [g for g in recurring.detect(db, config) if g.is_active and g.is_committed]
    upcoming = []
    for group in groups:
        cadence = max(round(group.cadence_days or 30.0), 1)
        if cadence >= SHORT_CADENCE_DAYS and any(start <= value < end for value in group.dates):
            # Monthly or slower: once per period. Without this a debit on the
            # 1st with a 30-day rhythm would be expected again on the 31st.
            continue
        expected = group.last_seen + timedelta(days=cadence)
        # Roll forward rather than clamp: a date before the period start means
        # the cadence has lapped, not that it is due today.
        while expected < start:
            expected += timedelta(days=cadence)
        # Every occurrence left in the period: a weekly debit already taken
        # once this month still has three to go.
        while expected < end:
            upcoming.append({
                "label": group.label,
                "amount": abs(group.typical_amount_cents) / 100,
                "expected": expected.isoformat(),
                "category": group.category_name,
            })
            if cadence >= SHORT_CADENCE_DAYS:
                break
            expected += timedelta(days=cadence)
    upcoming.sort(key=lambda item: item["expected"])
    committed = int(round(sum(item["amount"] for item in upcoming) * 100))

    income_total = fixed_income + variable_income
    # ── money put aside ──────────────────────────────────────────────────────
    # A transfer to your own savings account is neither income nor spending,
    # so without this it would still count as spendable: €700 saved at the
    # start of the period made the figure €700 too generous. Net, so money
    # taken back out of savings adds to what is left.
    saved = db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_cents), 0))
        .join(Account, Account.id == Transaction.account_id)
        .where(
            Account.kind == "savings",
            Transaction.is_internal.is_(True),
            Transaction.booked_on >= start, Transaction.booked_on < end,
        )
    ) or 0

    free = income_total - spent - committed - saved

    days_left = max(0, (end - max(today, start)).days)
    salary = periods.next_salary_estimate(db, config)

    return {
        "period": {"year": year, "month": month, "start": start.isoformat(), "end": end.isoformat()},
        "data_through": data_through,
        "coverage": sorted(coverage, key=lambda c: c["last_transaction"] or ""),
        "stale_accounts": stale,
        "income": {
            "total": income_total / 100,
            "fixed": fixed_income / 100,
            "variable": variable_income / 100,
        },
        "spent": spent / 100,
        "committed": committed / 100,
        "saved": saved / 100,
        "upcoming": upcoming[:12],
        "available": free / 100,
        "days_left": days_left,
        "per_day": round(free / 100 / days_left, 2) if days_left else None,
        "next_salary": salary,
    }
