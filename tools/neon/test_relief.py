"""Always include the refused handovers and match the order tape."""
from copy import deepcopy
from unittest import TestCase

import handback_report as h
import relief_report as r


class Relief(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.controls = h.load(h.WEST)
        cls.handover = h.load(h.TARGET)
        cls.worlds = r.load(r.RELIEF)
        cls.extra = r.load(r.FRESH)

    def test_center_is_a_tradeoff(self):
        study = h.report(self.handover, self.controls)
        self.assertEqual(study["lossRelease"]["moreSpears"], 12)
        self.assertEqual([study[k]["wins"] for k in ("delegate", "spears", "lossRelease")], [6, 5, 2])
        results = r.summarize(self.worlds)["atLoss"]
        self.assertEqual((results["tooLate"], results["refused"]), (2, 2))
        self.assertEqual([results[k]["centerLeft"] for k in ("now", "wait")], [853, 438])
        self.assertEqual([results[k]["wins"] for k in ("now", "wait")], [10, 10])
        fresh = r.independent(self.extra, self.worlds)["fresh"]
        self.assertEqual([fresh[k]["wins"] for k in r.PLAN], [10, 7, 12, 14, 13, 13])
        self.assertEqual(fresh["onLoss"]["alreadyDeployed"], 16)

    def test_preserve_same_world_and_activation(self):
        for label in ("digest", "tick", "recipient", "lock"):
            panel = deepcopy(self.handover)
            row = panel[0]
            if label == "digest":
                row["original"]["digest"] = "a"*16
            if label == "tick":
                row["when"] += 1
            if label == "recipient":
                row["orders"][-1]["group"] = "side1_9"
            if label == "lock":
                row["accepted"] = False
            with self.assertRaises(ValueError, msg=label):
                h.check_rows(panel, self.controls)

    def test_handover_only_after_actual_arrival(self):
        for label in ("count", "post", "time", "replay"):
            panel = deepcopy(self.worlds)
            row = next(w for w in panel if w["call"] == "atLoss" and w["arrival"])
            if label == "count":
                row["arrival"]["inside"] = 99
            if label == "post":
                row["arrival"]["post"] = 0
            if label == "time":
                row["arrival"]["tick"] -= 1
            if label == "replay":
                row["held"]["orders"][-1]["tick"] += 1
            with self.assertRaises(ValueError, msg=label):
                r.verify_relief(panel)

    def test_missing_or_invented_orders_cannot_earn_credit(self):
        for label in ("prefix", "late", "tape", "different", "dropped"):
            rows = deepcopy(self.extra)
            row = rows[27]
            if label == "prefix":
                row["root"] = "a"*16
            if label == "late":
                row["orders"][0]["tick"] += 1
            if label == "tape":
                row["tape"] = []
            if label == "different":
                row["orders"][0]["group"] = "side1_9"
            if label == "dropped":
                rows.pop()
            with self.assertRaises(ValueError, msg=label):
                r.independent(rows, self.worlds)
