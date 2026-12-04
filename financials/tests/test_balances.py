"""Current balance per account, and where that number comes from."""

from __future__ import annotations

from datetime import date


def test_balance_source_is_bank_or_calculated(client):
    from app.models import Account, Transaction

    db = client.store().session()
    try:
        bank = Account(key="b", iban="NL00TEST0000000201", kind="checking")
        card = Account(key="CC-1234", card_last4="1234", kind="credit_card")
        db.add_all([bank, card])
        db.flush()
        db.add_all([
            Transaction(account_id=bank.id, booked_on=date(2026, 11, 1), amount_cents=-500,
                        balance_after_cents=12345, import_hash="h-bal-1"),
            Transaction(account_id=card.id, booked_on=date(2026, 11, 1), amount_cents=-700,
                        import_hash="h-bal-2"),
            Transaction(account_id=card.id, booked_on=date(2026, 11, 2), amount_cents=-300,
                        import_hash="h-bal-3"),
        ])
        db.commit()
    finally:
        db.close()

    by_key = {a["key"]: a for a in client.get("/api/accounts/").json()}
    assert by_key["b"]["balance"] == 123.45 and by_key["b"]["balance_source"] == "bank"
    assert by_key["CC-1234"]["balance"] == -10.0 and by_key["CC-1234"]["balance_source"] == "calculated"


def test_card_balance_is_what_is_still_owed_even_with_a_partial_history(client):
    """History starts mid-way: the first settlement (80) paid for purchases we
    never imported, so a plain sum comes out positive. The latest settlement
    (100) paid for 1 and 2 Nov; everything after that is still owed."""
    from app.models import Account, Transaction

    rows = [
        (date(2026, 10, 25), 8000, True),    # settles purchases from before the history
        (date(2026, 11, 1), -4000, False),
        (date(2026, 11, 2), -6000, False),   # statement closes here
        (date(2026, 11, 8), -500, False),    # after the statement, before collection
        (date(2026, 11, 10), 10000, True),   # collection of 1-2 Nov
        (date(2026, 11, 12), -2500, False),
        (date(2026, 11, 15), -1000, False),
    ]
    db = client.store().session()
    try:
        card = Account(key="CC-9999", card_last4="9999", kind="credit_card")
        db.add(card)
        db.flush()
        for i, (d, amt, internal) in enumerate(rows):
            db.add(Transaction(account_id=card.id, booked_on=d, amount_cents=amt,
                               is_internal=internal, import_hash=f"h-card-{i}"))
        db.commit()
    finally:
        db.close()

    card = next(a for a in client.get("/api/accounts/").json() if a["key"] == "CC-9999")
    assert card["balance"] == -40.0  # 5 + 25 + 10


def test_credit_limit_gives_available_credit_and_can_be_cleared(client):
    from app.models import Account, Transaction

    db = client.store().session()
    try:
        card = Account(key="CC-5555", card_last4="5555", kind="credit_card")
        db.add(card)
        db.flush()
        db.add(Transaction(account_id=card.id, booked_on=date(2026, 11, 20), amount_cents=-3643,
                           import_hash="h-limit-1"))
        db.commit()
        card_id = card.id
    finally:
        db.close()

    def card():
        return next(a for a in client.get("/api/accounts/").json() if a["id"] == card_id)

    assert card()["credit_limit"] is None and card()["available_credit"] is None
    assert client.patch(f"/api/accounts/{card_id}", json={"credit_limit": 1000}).status_code == 200
    assert card()["balance"] == -36.43
    assert card()["credit_limit"] == 1000.0
    assert card()["available_credit"] == 963.57
    client.patch(f"/api/accounts/{card_id}", json={"credit_limit": 0})
    assert card()["credit_limit"] is None
