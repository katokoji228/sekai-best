import json
import unittest

from scripts.refresh_fund_data import build_snapshot, format_snapshot, verify_progress


class FundDataTest(unittest.TestCase):
    def setUp(self):
        self.fund = {
            "TstarCd": "312901", "FundCd": "18312991", "MsFundCd": "1999010702",
            "KIJYUNKAGAKU": "8387", "BunpaiList": [
                {"KessanDate": "20261124", "Bunpai": "150"},
                {"KessanDate": "20261023", "Bunpai": "150"},
            ],
        }
        self.detail = {"KijyunDate": "20261211", "FundList": [self.fund]}
        self.archive = b'''<morningstarXML><fund code="1999010702"><distribution_history>
            <date_y value="2026"><date_m value="10"><date_d value="23" dst="50"/></date_m></date_y>
            <date_y value="1999"><date_m value="12"><date_d value="24" dst="0"/></date_m></date_y>
        </distribution_history></fund></morningstarXML>'''

    def snapshot(self):
        return build_snapshot(json.dumps(self.detail).encode("cp932"), self.archive, "2026-12-14")

    def test_merges_recent_updates_preserving_zero_and_actual_dates(self):
        snapshot = json.loads(format_snapshot(self.snapshot()))
        self.assertEqual(snapshot["nav"], {"date": "2026-12-11", "amount": 8387})
        self.assertEqual(snapshot["checkedOn"], "2026-12-14")
        self.assertEqual(snapshot["rows"], [["2026-11-24", 150], ["2026-10-23", 150], ["1999-12-24", 0]])

    def test_rejects_wrong_fund(self):
        self.fund["FundCd"] = "18311991"
        with self.assertRaises(ValueError):
            self.snapshot()

    def test_rejects_missing_amounts_and_future_dates(self):
        self.fund["KIJYUNKAGAKU"] = ""
        with self.assertRaises(ValueError):
            self.snapshot()
        self.fund["KIJYUNKAGAKU"] = "8387"
        self.detail["KijyunDate"] = "20261215"
        with self.assertRaises(ValueError):
            self.snapshot()

    def test_rejects_archive_truncation_or_price_date_regression(self):
        before = self.snapshot()
        verify_progress(before, before)
        with self.assertRaises(ValueError):
            verify_progress({**before, "rows": before["rows"][:-1]}, before)
        with self.assertRaises(ValueError):
            verify_progress({**before, "nav": {"date": "2026-12-10", "amount": 8000}}, before)


if __name__ == "__main__":
    unittest.main()
