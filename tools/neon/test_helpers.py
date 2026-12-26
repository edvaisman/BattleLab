"""Recompute totals from archived games and challenge the comparisons."""
from copy import deepcopy
from unittest import TestCase

from helper_report import MOBILE, POSITIONS, SOURCE, SURVIVORS, load, mounted, report, survivors


class HelperChoices(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.candidates = load(SOURCE)
        cls.runs = load(MOBILE)
        cls.presence = load(POSITIONS)
        cls.repeats = load(SURVIVORS)

    def test_off_center_choices(self):
        trials = report(self.candidates)
        self.assertEqual([len(g["branches"]) for g in trials], [9]*4)
        # These are examples selected after play, not a validation set.
        margins = [[a[5]-a[6] for a in g["branches"]] for g in trials]
        self.assertEqual(margins[0], [-50, -155, -46, -99, 91, 23, -139, 56, 85])
        self.assertEqual(margins[3], [-38, -229, -30, -137, -1, 20, -17, -48, -26])

    def test_missing_or_false_choices(self):
        for mutate in (
            lambda r: r.pop(1),
            lambda r: r.append(r[-1]),
            lambda r: r[2].update(group="side1_3"),
            lambda r: r[3].update(root="0"*16),
            lambda r: r[8].update(dispatch=None),
            lambda r: r[11].update(firstMotion=123),
            lambda r: r[12]["tape"][0].update(order="hold"),
            lambda r: r[13].update(at=520),
            lambda r: r[26].update(role="block"),
            lambda r: r[-2].update(left=0),
            lambda r: r[-1].update(left=0),
        ):
            data = deepcopy(self.candidates)
            mutate(data)
            with self.assertRaises(ValueError):
                report(data)

    def test_arrival_and_occupancy(self):
        results = mounted(self.runs, self.presence)
        self.assertEqual(results["vsSpears"]["betterEqualWorse"], [1, 13, 2])
        self.assertEqual(results["games"]["wins"], 13)
        self.assertEqual(results["control"]["wins"], 14)
        self.assertEqual(results["outcomes"], {"arrived": 16})
        self.assertEqual(results["alreadyInside"], 4)
        self.assertEqual(results["faster"], 16)
        self.assertEqual(results["outsideMedian"], 3.25)
        self.assertEqual(results["mountedLeft"], [111, 1587])

    def test_false_measurements(self):
        for mutate in (
            lambda r, p: r.pop(),
            lambda r, p: p.reverse(),
            lambda r, p: p[0]["before"].update(inside=200),
            lambda r, p: p[0]["after"].update(inside=0),
            lambda r, p: p[0]["call"]["signal"].update(unit=12),
            lambda r, p: r[0]["tape"][0].update(group="side0_9"),
            lambda r, p: r[0]["events"].pop(),
            lambda r, p: r[-1]["events"][-1].update(inside=1),
            lambda r, p: r[-1]["events"][2].update(at=2000),
            lambda r, p: r[1].update(winner=1-r[1]["winner"]),
        ):
            runs, presence = deepcopy(self.runs), deepcopy(self.presence)
            mutate(runs, presence)
            with self.assertRaises(ValueError):
                mounted(runs, presence)

    def test_survivors_at_same_horizon(self):
        totals = survivors(self.repeats, self.runs)
        self.assertEqual(totals["cavalry"]["call"]["riders"], 1587)
        self.assertEqual(totals["cavalry"]["finish"]["riders"], 111)
        self.assertEqual([r["matched"]["riders"] for r in self.repeats[6:9]], [72, 73, 0])
        self.assertEqual([r["matched"]["army"] for r in self.repeats[12:15]], [918, 901, 913])
        self.assertEqual([r["finish"]["army"] for r in self.repeats[12:15]], [918, 892, 872])

    def test_mixed_horizons_or_different_tapes(self):
        for mutate in (
            lambda r: r.pop(),
            lambda r: r[0].update(digest="0"*16),
            lambda r: r[1]["call"].update(riders=99),
            lambda r: r[2]["matched"].update(tick=2757),
            lambda r: r[0]["matched"].update(riders=101),
            lambda r: r[2]["matched"].update(army=1000),
            lambda r: r[5]["finish"].update(army=0),
            lambda r: r[14].update(matched=r[14]["finish"]),
        ):
            repeats = deepcopy(self.repeats)
            mutate(repeats)
            with self.assertRaises(ValueError):
                survivors(repeats, self.runs)
