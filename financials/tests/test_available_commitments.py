"""Fixed costs still to come in "Nog te besteden".

Dates here are relative to the real today and the current period, so these
tests do not age out of the "active" window the way fixed-date fixtures do.
"""

from __future__ import annotations

import calendar
import itertools
from datetime import date, timedelta

CREDITOR = "NL00ZZZ999999999999"
_seq = itertools.count(1)


def _shift_months(day: date, months: int) -> date:
    month_index = day.year * 12 + day.month - 1 + months
    year, month = divmod(month_index, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _add(client, rows):
    """rows: (booked_on, amount_cents, mandate_ref)"""
    from app.models import Account, Transaction

    db = client.store().session()
    try:
        account = db.query(Account).filter_by(key="vast").one_or_none()
        if account is None:
            account = Account(key="vast", iban="NL00TEST0000000077", display_name="Vast")
            db.add(account)
            db.flush()
        for booked_on, amount, mandate in rows:
            db.add(Transaction(
                account_id=account.id, booked_on=booked_on, amount_cents=amount,
                description="Premie", counter_name="Verzekeraar", creditor_id=CREDITOR,
                mandate_ref=mandate, import_hash=f"h-commit-{next(_seq)}",
            ))
        db.commit()
    finally:
        db.close()


def _period(client):
    p = client.get("/api/dashboard/available").json()["period"]
    return date.fromisoformat(p["start"]), date.fromisoformat(p["end"])


def _available(client):
    return client.get("/api/dashboard/available").json()


def test_a_weekly_commitment_reserves_every_remaining_week(client):
    start, end = _period(client)
    last = start  # taken once this period already
    _add(client, [(last - timedelta(days=7 * i), -2500, "W1") for i in range(20)])

    expected = []
    day = last + timedelta(days=7)
    while day < end:
        expected.append(day.isoformat())
        day += timedelta(days=7)

    data = _available(client)
    got = sorted(u["expected"] for u in data["upcoming"] if u["amount"] == 25.0)
    assert got == expected
    assert data["committed"] == 25.0 * len(expected)


def test_a_monthly_commitment_taken_this_period_is_not_reserved_again(client):
    start, _ = _period(client)
    _add(client, [(_shift_months(start, -i), -10000, "M1") for i in range(6)])
    assert not [u for u in _available(client)["upcoming"] if u["amount"] == 100.0]


def test_two_mandates_at_one_creditor_are_two_commitments(client):
    """Policy A is collected this period; policy B is not yet. Grouped per
    creditor, A's collection used to count as B's too."""
    start, end = _period(client)
    a_dates = [_shift_months(start, -i) for i in range(6)]                        # incl. this period
    b_dates = [_shift_months(start + timedelta(days=20), -i) for i in range(1, 7)]  # not yet this period
    _add(client, [(d, -5000, "POLIS-A") for d in a_dates] + [(d, -8000, "POLIS-B") for d in b_dates])

    upcoming = _available(client)["upcoming"]
    b = [u for u in upcoming if u["amount"] == 80.0]
    assert len(b) == 1 and start <= date.fromisoformat(b[0]["expected"]) < end
    assert not [u for u in upcoming if u["amount"] == 50.0]


def test_a_renewed_mandate_continues_the_same_stream(client):
    """Old mandate stops, new one starts: one stream, not two half ones."""
    start, _ = _period(client)
    old = [(_shift_months(start, -i), -4000, "OUD") for i in range(4, 9)]
    new = [(_shift_months(start, -i), -4000, "NIEUW") for i in range(1, 4)]
    _add(client, old + new)

    items = client.get("/api/dashboard/recurring").json()["items"]
    streams = [i for i in items if i["label"] == "Verzekeraar"]
    assert len(streams) == 1
    assert streams[0]["key"] == f"creditor:{CREDITOR.lower()}"


def _savings_flow(client, saved_cents):
    """Salary in, then `saved_cents` moved checking → savings (negative: back out)."""
    from app.models import Account, Transaction

    start, _ = _period(client)
    db = client.store().session()
    try:
        pay = Account(key="pay", iban="NL00TEST0000000101", display_name="Betaal", kind="checking")
        sav = Account(key="sav", iban="NL00TEST0000000102", display_name="Spaar", kind="savings")
        db.add_all([pay, sav])
        db.flush()
        rows = [
            (pay, 200000, False, ""),
            (pay, -saved_cents, True, sav.iban),
            (sav, saved_cents, True, pay.iban),
        ]
        for account, amount, internal, counter in rows:
            db.add(Transaction(
                account_id=account.id, booked_on=start, amount_cents=amount, description="x",
                counter_iban=counter, is_internal=internal, import_hash=f"h-sav-{next(_seq)}",
            ))
        db.commit()
    finally:
        db.close()
    return _available(client)


def test_money_moved_to_savings_is_not_spendable(client):
    data = _savings_flow(client, 70000)
    assert data["saved"] == 700.0
    assert data["available"] == 2000.0 - 700.0 - data["committed"]


def test_money_taken_from_savings_adds_to_what_is_left(client):
    data = _savings_flow(client, -30000)
    assert data["saved"] == -300.0
    assert data["available"] == 2000.0 + 300.0 - data["committed"]
