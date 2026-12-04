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
