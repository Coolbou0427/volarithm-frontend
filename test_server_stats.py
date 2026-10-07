import tempfile
import unittest
from datetime import date
from unittest.mock import patch

import server


class PublicProfitTests(unittest.TestCase):
    def test_five_dollars_bought_two_dollars_sold_is_three_dollar_loss(self):
        records = [
            {
                "ts": "2026-07-20T12:00:00-04:00",
                "event": "BUY_UP",
                "size": 10,
                "price": 0.50,
                "usd": 5.00,
            },
            {
                "ts": "2026-07-20T13:00:00-04:00",
                "event": "SELL_UP",
                "size": 4,
                "price": 0.50,
                "usd": 2.00,
            },
        ]

        result = server._ledger_cash_pnl(records, date(2026, 7, 20))

        self.assertEqual(result["bought"], 5.00)
        self.assertEqual(result["sold"], 2.00)
        self.assertEqual(result["cash_pnl"], -3.00)

    def test_explicit_redemption_is_cash_in(self):
        records = [
            {"ts": "2026-07-20T12:00:00-04:00", "event": "BUY_DOWN", "usd": 5.00},
            {"ts": "2026-07-21T12:01:00-04:00", "event": "REDEEM", "usd": 4.00},
        ]

        result = server._ledger_cash_pnl(records, date(2026, 7, 20))

        self.assertEqual(result["redeemed"], 4.00)
        self.assertEqual(result["cash_pnl"], -1.00)

    def test_only_complete_shares_are_marked(self):
        positions = [
            {"size": "5.9", "curPrice": "0.40"},
            {"size": "0.99", "curPrice": "0.95"},
            {"size": "2.0", "currentValue": "1.50"},
        ]

        self.assertAlmostEqual(server._whole_share_value(positions), 3.50)

    def test_public_total_ignores_manual_adjustment_and_historical_base(self):
        users = {
            "_bot_config": {
                "start_date": "2026-07-20",
                "profile_pnl_adjustment": 1000,
            },
            "_trading_config": {
                "accounts": [{
                    "name": "Example",
                    "enabled": True,
                    "wallet_owner": "0x0000000000000000000000000000000000000001",
                }],
            },
        }
        records = [
            {"ts": "2026-07-20T12:00:00-04:00", "event": "BUY_UP", "usd": 5.00},
            {"ts": "2026-07-20T13:00:00-04:00", "event": "SELL_UP", "usd": 2.00},
        ]
        with (
            patch.object(server, "_load_users", return_value=users),
            patch.object(server, "_read_jsonl", return_value=records),
            patch.object(server, "_fetch_positions", return_value=[{"size": 0.99, "curPrice": 1.0}]),
        ):
            result = server.calculate_fresh_stats()

        self.assertEqual(result["total_profit"], "$-3.00")
        self.assertEqual(result["total_profit_with_base"], "$-3.00")
        self.assertEqual(result["base_profit"], "$0.00")


class ServerPortTests(unittest.TestCase):
    def test_http_defaults_to_port_80(self):
        self.assertEqual(server._server_bind_settings({})["port"], 80)

    def test_https_defaults_to_port_443(self):
        with tempfile.NamedTemporaryFile() as certificate, tempfile.NamedTemporaryFile() as key:
            settings = server._server_bind_settings({
                "SSL_CERT_PATH": certificate.name,
                "SSL_KEY_PATH": key.name,
            })
        self.assertTrue(settings["use_https"])
        self.assertEqual(settings["port"], 443)

    def test_explicit_port_still_overrides_default(self):
        self.assertEqual(server._server_bind_settings({"PORT": "8080"})["port"], 8080)


if __name__ == "__main__":
    unittest.main()
