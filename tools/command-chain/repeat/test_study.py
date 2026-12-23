"""Revalidate the shipped comparison and deliberately corrupt the receipts."""

import copy
from pathlib import Path
import os
import unittest

from study import ARMS, BELLS, PINNED, ROOT, get, jobs, recover, unpack, verify


class RepeatEvidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schedule = list(jobs())
        if "REPEAT_SAMPLE" in os.environ:
            cls.rows = [get(Path(os.environ["REPEAT_SAMPLE"]) / f"{i:05d}.json") for i in range(4)]
        else:
            cls.rows = unpack(ROOT, get(ROOT / "index.json")["parts"])

    def test_registered_pairs(self):
        self.assertEqual(len(self.schedule), 1024)
        self.assertEqual(sum(x["id"] == BELLS for x in self.schedule), 512)
        self.assertEqual(sum(x["control"] for x in self.schedule), 12)
        self.assertEqual(len({(x["seed"], x["seat"]) for x in self.schedule}), len(self.schedule))
        for i, s in enumerate(self.schedule[::2]):
            self.assertEqual(self.schedule[2 * i + 1], dict(s, seat=1))
        for j, r in zip(self.schedule, self.rows):
            verify(j, r, PINNED)

    def test_ending_checks(self):
        if len(self.rows) < len(self.schedule):
            self.skipTest("Partial local replay")
        summary = recover()
        self.assertEqual((summary["endings"], summary["duplicate"], summary["null"]), (4096, 48, 12))
        for b in summary["boards"].values():
            for mode in ARMS[1:]:
                agg = b["total"][mode]
                self.assertEqual(sum(agg[k] for k in ("better", "same", "worse")), agg["n"])
                self.assertEqual(agg["eligible"], sum(p[mode]["eligible"] for p in b["seats"]))
                self.assertEqual(
                    agg["new"]["accepted"], sum(v[mode]["new"]["accepted"] for v in b["rivals"].values())
                )

    def test_mismatched_witness(self):
        for field, value in [
            ("gap", 0),
            ("incoming", "broken"),
            ("observed", ""),
            ("prefix", "bad"),
            ("arrivals", -1),
            ("cover", -1),
            ("focus", 9),
            ("next", ""),
        ]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                r = copy.deepcopy(self.rows[0])
                r["witness"][field] = value
                verify(self.schedule[0], r, PINNED)

    def test_wrong_assignment_and_timing(self):
        for key, arm in [
            ("orders", "wait"),
            ("reply", "space"),
            ("motion", "cover"),
            ("control", "wait"),
            ("people", "space"),
        ]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                r = copy.deepcopy(self.rows[0])
                r["games"][arm]["diff"][key] = r["witness"]["tick"] - 1
                verify(self.schedule[0], r, PINNED)
        r = copy.deepcopy(self.rows[0])
        self.assertNotEqual(r["games"]["natural"]["at"], r["games"]["wait"]["at"])
        r["games"]["wait"]["at"] = r["games"]["natural"]["at"]
        with self.assertRaises(ValueError):
            verify(self.schedule[0], r, PINNED)

    def test_wrong_replacement_or_outcome(self):
        for which in ["seat", "score", "index", "count", "weights", "control", "arm"]:
            r = copy.deepcopy(self.rows[0])
            g = r["games"]["wait"]
            if which == "seat":
                g["seat"] = 1 - g["seat"]
            if which == "score":
                g["base"]["score"] = 7
            if which == "index":
                g["changes"][0]["issued"] = r["witness"]["cover"]
            if which == "count":
                g["changes"] *= 2
            if which == "weights":
                r["weights"] = "missing"
            if which == "control":
                r["control"] = False
            if which == "arm":
                r["games"].pop("natural")
            with self.subTest(which=which), self.assertRaises(ValueError):
                verify(self.schedule[0], r, PINNED)

    def test_one_skip_identical_to_every_skip_with_one_repeat(self):
        # Skipping one advance can itself change the number of later repeats.
        i = next(i for i, r in enumerate(self.rows) if r["games"]["space"]["repeats"] == 1)
        r = copy.deepcopy(self.rows[i])
        self.assertEqual(r["games"]["space"]["repeats"], 1)
        self.assertEqual(r["games"]["space"], r["games"]["wait"])
        r["games"]["space"]["base"]["digest"] = "0" * 16
        with self.assertRaises(ValueError):
            verify(self.schedule[i], r, PINNED)


if __name__ == "__main__":
    unittest.main()
