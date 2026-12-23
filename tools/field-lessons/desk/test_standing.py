"""Run from the repository root with python3 -B tools/field-lessons/desk/test_standing.py."""

import json
import unittest
from copy import deepcopy

from standing import RULE, ROOT, describe, differences, interval, start, validate


def sample():
    # Deliberately tiny synthetic receipt with one interruption and one transfer.
    report = dict(
        tick=1020, signal=dict(cause="pressure", source=5, sector=0, observed=980, received=1000)
    )
    job = dict(unit=1, slot=0, method="brace", task="secure", partner=-1, x=0, z=3)
    end = dict(
        tick=4100,
        winner=0,
        reason="control-target",
        own=2400,
        other=2001,
        losses=280,
        withdrawn=10,
        otherLosses=300,
        otherWithdrawn=0,
    )
    return {
        "index": 0,
        "setup": start(0),
        "control": True,
        "plan": dict(RULE),
        "receipt": dict(
            rule=dict(RULE),
            start=920,
            expires=2120,
            reviews=1,
            blocked=0,
            first=deepcopy(report),
            order=dict(
                **report,
                original=dict(id="protect", focus=1),
                changed=True,
                transfers=[{"unit": 1, "from": 1, "to": 0}],
            ),
        ),
        "with": end,
        "without": dict(end, winner=1, other=2400, own=1800, losses=330),
        "execution": [
            dict(
                unit=1,
                slot=0,
                method="brace",
                initial=200,
                present=200,
                start=41,
                nearest=24,
                replaced=1220,
                through=1220,
            )
        ],
        "ordinary": [],
        "accepted": dict(assigned=[job], without=[], changed=[1], other=[]),
        "effect": dict(own=1020, rival=1220, subsequent=1320, until=4100),
        "final": {"with": "a" * 64, "without": "b" * 64, "check": "b" * 64},
    }


class Receipt(unittest.TestCase):
    def test_checks(self):
        r = sample()
        validate(r, 0)
        self.assertEqual(differences(r)["casualties"], -50)
        self.assertEqual(describe([r])["missed"], {"replaced": 1})
        self.assertEqual(describe([r])["better"], [0])
        for path, value in [
            (("index",), 1),
            (("setup", "side"), 1),
            (("plan", "seconds"), 120),
            (("with", "winner"), 1),
            (("with", "losses"), 1499),
            (("receipt", "first", "signal", "source"), 10),
            (("receipt", "order", "signal", "observed"), 920),
            (("receipt", "order", "signal", "received"), 1040),
            (("receipt", "reviews"), 2),
            (("receipt", "order", "tick"), 1140),
            (("receipt", "order", "transfers", 0, "from"), 0),
            (("receipt", "order", "transfers", 0, "to"), 1),
            (("effect", "rival"), 1020),
            (("effect", "subsequent"), 1220),
            (("execution", 0, "through"), 4050),
            (("execution", 0, "nearest"), 12),
            (("execution", 0, "method"), "push"),
            (("accepted", "assigned", 0, "unit"), 2),
            (("accepted", "changed"), []),
            (("final", "check"), "a" * 64),
        ]:
            with self.subTest(path=path):
                row = deepcopy(r)
                obj = row
                for key in path[:-1]:
                    obj = obj[key]
                obj[path[-1]] = value
                with self.assertRaises(ValueError):
                    validate(row, 0)

    def test_no_override(self):
        r = sample()
        r["with"] = dict(r["without"])
        r["final"]["with"] = r["final"]["without"]
        r["receipt"].pop("order")
        r["receipt"]["blocked"] = 1
        r["execution"] = []
        r["accepted"] = dict(assigned=[], without=[], changed=[], other=[])
        r["effect"] = dict(until=4100)
        validate(r, 0)
        r["effect"]["motion"] = 1025
        with self.assertRaises(ValueError):
            validate(r, 0)

    def test_pairing(self):
        rows = [dict(sample(), index=i) for i in range(64)]
        for r in rows[1::2]:
            r["with"], r["without"] = r["without"], r["with"]
        self.assertEqual(interval(rows), [0, 0])
        rows[1]["index"] = 0
        with self.assertRaises(ValueError):
            interval(rows)


class Examples(unittest.TestCase):
    def load(self, branch):
        return {p.stem: json.loads(p.read_bytes()) for p in (ROOT / "examples" / branch).glob("*.json")}

    def test_all_choices(self):
        menu = self.load("menu")
        self.assertEqual(
            set(menu),
            {
                "continue-continue",
                "protect-near",
                "protect-spread",
                "press-spread",
                "press-drive",
                "reinforce-combine",
                "reinforce-deploy",
                "reinforce-near",
                "reinforce-drive",
                "reinforce-spread",
            },
        )
        base = menu["protect-near"]
        for name, r in menu.items():
            self.assertEqual(name, r["key"])
            self.assertEqual(r["trainedGeneral"] and r["trainedTactic"], name == "protect-near")
            self.assertEqual(r["end"]["winner"], int(name in ("protect-near", "reinforce-spread")))
            self.assertEqual(r["end"]["reason"], "control-target")
            self.assertEqual(r["baselineWork"], base["orders"])
            self.assertEqual([m["unit"] for m in r["orders"]], [m["unit"] for m in r["moves"]])
            self.assertEqual(
                len(r["orders"]),
                0 if name == "continue-continue" else 1 if name.startswith("reinforce-") else 2,
            )
            for job, m in zip(r["orders"], r["moves"], strict=True):
                self.assertEqual(
                    [job["slot"], job["partner"], job["method"]], [m["slot"], m["partner"], m["method"]]
                )
                self.assertEqual([job["x"], job["z"]], [m["destX"], m["destZ"]])
                self.assertEqual(m.get("arrived"), 1020 if m["closest"] <= 12 else None)
            if r is not base:
                self.assertTrue(
                    1020
                    < r["rival"]["tick"]
                    < r["follow"]["tick"]
                    < min(r["end"]["tick"], base["end"]["tick"])
                )
        for a, b in zip(base["orders"], menu["protect-spread"]["orders"], strict=True):
            self.assertEqual(dict(a, x=b["x"]), b)
            self.assertAlmostEqual(abs(a["x"] - b["x"]), 3.98222222222, places=6)

    def test_fork_matches_uninterrupted_world(self):
        traces, menu = self.load("trace"), self.load("menu")
        for key in ("balanced-v1", "daring-v1"):
            a, b = (traces[key + "-" + name] for name in ("with", "without"))
            self.assertEqual((a["before"], a["order"]), (b["before"], b["order"]))
            self.assertEqual(a["work"][0]["reviews"][1], b["work"][0]["reviews"][1])
            self.assertNotEqual(a["work"][0]["reviews"][0], b["work"][0]["reviews"][0])
            self.assertEqual(a["work"][0]["reviews"][0]["id"], "reinforce")
            for t in [a, b]:
                self.assertEqual(t["order"]["order"]["tick"], t["work"][0]["tick"])
                for f in t["units"]:
                    self.assertEqual(f["last"] + 1 - f["first"], sum(f["durations"].values()))
                    self.assertLessEqual(f["events"]["supported"], f["events"]["spent"])
            if key == "daring-v1":
                self.assertEqual(a["end"], menu["reinforce-combine"]["end"])
                self.assertEqual(b["end"], menu["protect-near"]["end"])
                self.assertEqual(a["units"][0]["closest"], 30.516)
            else:
                self.assertEqual([t["units"][0]["events"]["supported"] for t in (a, b)], [0, 51])
                self.assertEqual([t["units"][0]["last"] for t in (a, b)], [2119, 2119])


if __name__ == "__main__":
    unittest.main()
