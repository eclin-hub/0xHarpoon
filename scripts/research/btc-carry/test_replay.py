import io
import unittest
import zipfile
from replay import D, cash_reference, replay, stamp


def tape():
    start = stamp("2024-01-01")
    return {"s": {start: (100, 100), start+D: (110, 110)},
            "p": {start: (100, 100), start+D: (112, 112)},
            "m": {start+i*3600000: (100, 100) for i in range(25)},
            "f": {start+i*3600000: .01 for i in (-8, 0, 8, 16, 24)}}


class BasisReplayTests(unittest.TestCase):
    def run_replay(self, market, mode):
        return replay(market, "2024-01-01", "2024-01-02", .01, mode)

    def test_fill_friction_basis_and_settlement_ownership(self):
        r = self.run_replay(tape(), "always")
        self.assertEqual((r["basisPnl"], r["funding"], r["fills"]), (-2, 3, 4))
        self.assertAlmostEqual(r["cost"], 4.22)
        self.assertAlmostEqual(r["net"], -3.22)

    def test_zero_idle_and_strictly_prior_funding_signal(self):
        market = tape()
        market["f"][stamp("2024-01-01")-8*3600000] = -.01
        self.assertEqual(self.run_replay(market, "gate")["fills"], 0)
        self.assertEqual(self.run_replay(market, "cash")["net"], 0)

    def test_cash_reference_has_separate_base_and_excludes_end_date(self):
        file = io.BytesIO()
        with zipfile.ZipFile(file, "w") as archive:
            archive.writestr("rf.csv", ",Mkt-RF,SMB,HML,RF\n20240101,0,0,0,0.10\n20240102,0,0,0,0.45\n")
        r = cash_reference(file.getvalue(), "2024-01-01", "2024-01-02", 300)
        self.assertEqual(r["observations"], 1)
        self.assertAlmostEqual(r["netUsd"], .30)

    def test_missing_settlement_mark_is_not_fabricated(self):
        market = tape()
        del market["m"][stamp("2024-01-01")+8*3600000]
        r = self.run_replay(market, "always")
        self.assertEqual(r["missingFundingMarks"], 1)
        self.assertEqual(r["funding"], 2)
    def test_treasury_cash_uses_prior_date_and_true_calendar_days(self):
        from datetime import date
        from replay import treasury_reference
        rates={date(2023, 12, 29):.0365, date(2024, 1, 1):.073}
        r=treasury_reference(rates,"2023-12-30","2024-01-02",300)
        self.assertEqual(r["observations"],3)
        self.assertAlmostEqual(r["totalReturn"],1.0001**3-1)
