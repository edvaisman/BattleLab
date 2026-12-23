from copy import deepcopy
import unittest

from anchors import assemble, CASES, MODES
from matches import BENCH, get, schedule, source_hashes, validate


class Witnesses(unittest.TestCase):
    def setUp(self):
        self.data = get(BENCH / "anchors.json")
        self.rows = {
            i: self.data["games"][case][mode]
            for case, group in enumerate(CASES)
            for i, mode in zip(group, MODES, strict=True)
        }

    def test_sources(self):
        self.assertEqual(self.data["sources"], source_hashes())
        self.assertEqual(self.data, assemble(self.rows.__getitem__))

    def test_reject_changed_observer(self):
        for k in ("physical", "orders", "digest"):
            with self.subTest(field=k):
                fake = deepcopy(self.rows)
                where = fake[73]["legacy"] if k == "digest" else fake[73]
                where[k] = "0" * len(where[k])
                with self.assertRaisesRegex(ValueError, "Observer intervention"):
                    assemble(fake.__getitem__)

    def test_reject_bad_tally(self):
        for path in [
            ("candidate", "switched"),
            ("recovery", "completed"),
            ("recovery", "moved"),
            ("census", "own", "casualties"),
            ("legacy", "ordersExecutedN"),
        ]:
            with self.subTest(path=path):
                row = deepcopy(self.rows[73])
                obj = row
                for k in path[:-1]:
                    obj = obj[k]
                obj[path[-1]] += 999
                with self.assertRaises(ValueError):
                    validate(row, schedule()[73][1])

    def test_schedule(self):
        jobs = schedule()
        self.assertEqual(330, len(jobs))
        self.assertEqual(48, sum(k == "blind-fresh" for k, _, _ in jobs))
        self.assertEqual(36, sum(k == "isolate" for k, _, _ in jobs))


if __name__ == "__main__":
    unittest.main()
