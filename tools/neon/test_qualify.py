"""Do not allow cancelled, duplicated or mismatched jobs into the evidence."""
import unittest

import qualify as q


class Checks(unittest.TestCase):
    def setUp(self):
        self.row = dict(i=0, series='fresh', board=q.MAPS[0], seed=q.SEEDS[0], candidate=q.SMALL,
                        seat=0, rival=q.RIVALS[0], winner=1, points=[119, 120], tick=319,
                        reviews=3, accepted=1, candGeneralDecisions=1, candCommanderDecisions=1,
                        reason="control-target", model=q.PINS[q.SMALL], digest="abcd0000efab0000")
        self.jobs = [('fresh', q.MAPS[0], q.SEEDS[0], q.SMALL, q.RIVALS[0], 0)]

    def test_non_matches(self):
        q.check_models([self.row], self.jobs)
        for diff in [dict(reviews=4), dict(accepted=-1), dict(model="other"), dict(board=q.MAPS[1]),
                     dict(winner=0), dict(tick=0), dict(digest="short"), dict(reason="incomplete"),
                     dict(seat=1), dict(i=2), dict(points=[120, 120])]:
            with self.subTest(diff=diff), self.assertRaises(ValueError):
                q.check_models([{**self.row, **diff}], self.jobs)
        for bad in [[], [self.row, self.row]]:
            with self.assertRaises(ValueError):
                q.check_models(bad, self.jobs)
        with self.assertRaises(ValueError):
            q.compare([self.row], [{**self.row, "seat": 1}])

    def test_one_paired_start(self):
        other = dict(self.row, seat=1)
        a = [self.row, other]
        b = [{**r, "points": [120, 100], "winner": 0} for r in a]
        self.assertEqual(q.summary(a)["wins"], 1)
        self.assertEqual(q.summary(a)["starts"], 1)
        self.assertEqual(q.compare(a, b)["betterEqualWorse"], [1, 0, 1])
        self.assertEqual(q.compare(a, b)["startsBetterEqualWorse"], [0, 1, 0])
