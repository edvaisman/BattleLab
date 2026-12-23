"""The player hold and the synthetic training perturbation answer different questions."""
from copy import deepcopy
from unittest import TestCase
import school_report as s


class Handback(TestCase):
    def setUp(self):
        self.rows = s.load(s.ARCHIVE)

    def test_credit_distinguishes_arrival_from_holding(self):
        r = s.audit(self.rows)
        self.assertEqual(r["reference"], [1, 2, 2, 3])
        self.assertEqual((r["held"]["onRoster"], r["held"]["atObjective"], r["held"]["heldObjective"]),
                         (112, 85, 37))
        self.assertEqual((r["withoutNewOrder"]["games"], r["withoutNewOrder"]["atObjective"]), (26, 22))
        self.assertEqual((r["lostLead"], r["gainedLead"]), (24, 9))

    def test_reject_incomplete_swapped_or_early_results(self):
        for issue in ("missing", "duplicate", "side", "lock", "recipient", "diverged", "early", "lost"):
            rows = deepcopy(self.rows)
            b = rows[0]["pair"][1]
            if issue == "missing":
                rows.pop()
            if issue == "duplicate":
                rows[1] = rows[0]
            if issue == "side":
                b["seat"] ^= 1
            if issue == "lock":
                b["locked"] -= 1
            if issue == "recipient":
                b["group"] = rows[7]["pair"][1]["group"]
            if issue == "diverged":
                b["prefix"] = "0"*16
            if issue == "early":
                b["effect"]["atObjective"] = 399
            if issue == "lost":
                b["effect"]["lost"] = b["effect"]["firstMove"]
            with self.subTest(issue=issue), self.assertRaises(ValueError):
                s.audit(rows)
