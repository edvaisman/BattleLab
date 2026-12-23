"""Cross-check the new archives, including changed ordering and role mixups."""
from unittest import TestCase

import qualify as q


class Panels(TestCase):
    def test_all_archives(self):
        for name in ("continuation", "clean", "capacity", "memory", "teachers", "teacher_staff",
                     "replication", "forecast", "followup"):
            with self.subTest(name=name):
                rows = q.load(q.archive(name))
                verify = q.SETS[name]
                self.assertTrue(verify(rows, False))
                for wrong in (rows[1:], rows[:1] + rows[:-1]):
                    with self.assertRaises(ValueError):
                        verify(wrong, True)

    def test_wrong_model_and_stolen_memory(self):
        for name in ("capacity", "teachers", "teacher_staff", "memory", "continuation", "clean"):
            rows = q.load(q.archive(name))
            rows[-1]["model"] = "replacement"
            with self.assertRaises(ValueError):
                q.SETS[name](rows, True)
        rows = q.load(q.archive("memory"))
        rows[0]["counts"][1] = 1
        with self.assertRaises(ValueError):
            q.memory(rows, True)

    def test_different_start_and_bad_score(self):
        for key, value in [("changes", 10000), ("opponent", "other"), ("phases", [0,0,0]),
                           ("prefix", "1"*16), ("commander","neural-v2")]:
            rows = q.load(q.archive("forecast"))
            rows[1][key] = value
            with self.assertRaises(ValueError, msg=key):
                q.forecast(rows, True)

    def test_opening_alone(self):
        rows = q.load(q.archive("replication"))
        summary = q.openings(rows, False, True)
        result = [[g["ordinary"]["wins"], g["exchanged"]["wins"]] for g in summary.values()]
        self.assertEqual(result, [[1, 14], [15, 0]])
        rows[0]["exchanged"]["before"] = "mismatch"
        with self.assertRaises(ValueError):
            q.openings(rows, True, True)
