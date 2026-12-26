"""Make a misleading memory or sampling comparison fail before reporting."""
import copy
import gzip
import json
from pathlib import Path
import unittest

from experience_report import ALIGNED, EXTRA, TARGET, analyze, check


def rows(path):
    return [json.loads(line) for line in gzip.decompress(path.read_bytes()).splitlines()]


class Experience(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.first = rows(TARGET)
        cls.next = rows(ALIGNED)

    def test_paired_reports(self):
        comparisons = analyze(self.first, self.next)
        self.assertEqual(len(self.first)+len(self.next), 728)
        for p in ("fresh", "supply"):
            self.assertTrue(all(not r["changedWinners"] for r in comparisons[p].values()))
        self.assertEqual(comparisons["sameGeneration"]["gen3"]["differentHistory"], 8)
        self.assertEqual(comparisons["sameGeneration"]["gen3"]["differentPresent"], 4)
        self.assertEqual(comparisons["published"]["forgetBoth"]["better"], 3)
        self.assertEqual(comparisons["reversed"]["forgetBoth"]["better"], 0)

    def test_corruptions(self):
        for k, v in [("reset", 2), ("fingerprint", "none"), ("prefix", "0"*16),
                     ("first", "1"*16), ("resets", [5000, 0]), ("winner", -1),
                     ("reason", ""), ("accepted", 9999), ("seat", 2)]:
            with self.subTest(k):
                alt = copy.deepcopy(self.next[:6]) + self.next[6:]
                self.assertEqual(alt[5]["team"], "alignedReset")
                alt[5][k] = v
                with self.assertRaises(ValueError):
                    check(alt, EXTRA, self.first)
        with self.assertRaises(ValueError):
            check(self.first[1:])
        with self.assertRaises(ValueError):
            check(self.first[:1] + self.first[:-1])

    def test_every_exploratory_step_counted(self):
        src = TARGET.parent / "exploration"
        for run, expected, outside in [("original", 2647, 196), ("matched", 2540, 355)]:
            doc = json.loads((src / (run+"-alignment.json")).read_text())
            results = json.loads((src / "matched.json" if run == "matched" else
                                  Path(__file__).resolve().parents[1] / "v4-s3-t10/RESULTS.json").read_text())
            total = plain = 0
            for gen in results["stages"]["generations"][1:]:
                for role in ("general", "commander"):
                    a = doc[str(gen["generation"])][role]
                    steps = gen["update_metrics"][role]["steps"]
                    total += steps
                    self.assertTrue(all(m["choices"] == steps for m in a.values()))
                    plain += a["plain"]["outside_clip_band"]
                    self.assertEqual(a["exploration_int8"]["outside_clip_band"], 0)
                    self.assertLess(a["exploration_int8"]["max_abs_ratio_error"], .00015)
            self.assertEqual((total, plain), (expected, outside))


if __name__ == "__main__":
    unittest.main()
