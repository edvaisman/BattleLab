"""Cross-check the archived player tapes, physical state and public score changes."""
from copy import deepcopy
import json
from unittest import TestCase

from standby_report import ARCHIVE, ROOT, TARGET, load, report, verify


class StandingOrders(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = load(TARGET)

    def test_results_and_controls(self):
        results = report(self.rows)
        self.assertEqual(results["reproduced"], 28)
        for arm in ("delegate", "early", "standing"):
            self.assertEqual((results[arm]["games"], results[arm]["starts"]), (16, 8))
        self.assertEqual(sum(results["events"].values()), 16)
        self.assertEqual(sum(results["origin"].values()), 16)
        self.assertEqual([results[a]["wins"] for a in ("delegate", "early", "standing")], [9, 14, 14])
        self.assertEqual(results["vsEarly"]["betterEqualWorse"], [1, 14, 1])
        self.assertEqual(results["standing"]["vsDelegating"]["betterEqualWorse"], [6, 9, 1])
        self.assertEqual(results["medianDelay"], 38.375)

    def test_mutations_are_detected(self):
        for index, mutate in (
            (0, lambda r: r.update(digest="0"*16)),
            (1, lambda r: r.update(final="0"*16)),
            (1, lambda r: r.update(prefix="0"*16)),
            (1, lambda r: r["events"][3].update(inside=99)),
            (1, lambda r: r["events"][1]["signal"].update(unit=11)),
            (1, lambda r: r["events"][2].update(at=521)),
            (1, lambda r: r["tape"][0].update(order="supply-center")),
            (56, lambda r: r.update(root="1"*16)),
            (57, lambda r: r["tape"][0].update(tick=522)),
            (58, lambda r: r["tape"].append(r["tape"][0])),
            (-1, lambda r: r.update(opponent="daring-v1")),
        ):
            data = deepcopy(self.rows)
            mutate(data[index])
            with self.assertRaises(ValueError):
                verify(data)
        with self.assertRaises(ValueError):
            verify(self.rows[:-1])

    def test_post_control_is_compared_only_until_the_first_finish(self):
        archive = load(ARCHIVE)
        matched = json.loads((ROOT/"post-balance.json").read_text())
        self.assertEqual([r["key"] for r in matched], ["signal", "cost"])
        for i, run in enumerate(matched):
            self.assertEqual(run["seed"], 68940002+i)
            original = {r["arm"]: r for r in archive if r["seed"] == run["seed"] and not r["seat"]}
            a, b, c = run["results"]
            for gained, prior in zip([a,b,c], ["delegate","only9","onLoss"]):
                self.assertEqual(run["root"], original[prior]["root"])
                for field in ("winner", "points", "tick"):
                    self.assertEqual(gained[field], original[prior][field])
            standing = next(r for r in self.rows if r["arm"] == "standing" and
                            r["seed"] == run["seed"] and not r["seat"])
            self.assertEqual(c["tape"], standing["tape"])
            self.assertEqual(c["events"], standing["events"])
            for delta, other in zip(run["differences"], (b,c)):
                self.assertEqual(delta["arm"], other["arm"])
                self.assertEqual(delta["through"],min(a["tick"],other["tick"]))
                for j, margin in enumerate(delta["margin"]):
                    teams = delta["team"]
                    self.assertAlmostEqual(teams[0]["points"][j]-teams[1]["points"][j], margin)
                    self.assertAlmostEqual(sum(phase[j] for phase in delta["byPhase"]), margin)
                self.assertAlmostEqual(sum(delta["margin"]), delta["net"])
            effect = run["differences"][1]
            self.assertEqual(effect["team"][0]["heldSeconds"][:2],
                             [[5.4,38.45],[-32.35,0.4]][i])
            self.assertEqual(effect["firstMotion"],[1145,1155][i])
            self.assertGreater(effect["firstMotion"], c["events"][2]["at"])
