"""Adversarial controls on the paired ledger and the later reply experiment."""

from copy import deepcopy
import unittest

from games import schedule, source, validate, verify


class Matched(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = verify()
        cls.jobs = list(schedule())
        cls.original = source()

    def reject(self, i, mutate):
        clone = deepcopy(self.rows[i])
        mutate(clone)
        with self.assertRaises(ValueError):
            validate(self.jobs[i], clone, self.original)

    def test_schedule(self):
        self.assertEqual((64, 41), (len(self.rows), len(self.original)))
        self.assertEqual(sum(m["submitted"].get("eligible", False) for m in self.rows), 30)

    def test_corrupted_early_vote(self):
        self.reject(0, lambda x: x["first"]["once"].update(own=120))
        self.reject(1, lambda x: x["stock"].update(body="a" * 16))
        self.reject(0, lambda x: x["first"]["once"].update(move=24))
        self.reject(0, lambda x: x["first"]["once"].update(reply=20))

    def test_invalid_general(self):
        i = next(i for i, m in enumerate(self.rows) if i >= 44 and m["submitted"]["eligible"])
        self.reject(i, lambda x: x["submitted"]["choice"].update(ownAlive=1501))
        self.reject(i, lambda x: x["before"].update(length=1))
        self.reject(i, lambda x: x["submitted"].update(deltaControlMargin=7000))
        self.reject(i, lambda x: x["arrivals"][0].update(arrived=x["submitted"]["choice"]["tick"] + 1))
        self.reject(i, lambda x: x["transferWork"][1 - self.jobs[i]["seat"]].append({}))
        self.reject(i, lambda x: x["transferWork"][self.jobs[i]["seat"]].clear())
        self.reject(i, lambda x: x["first"].update(reply=x["first"]["own"]))
        self.reject(i, lambda x: x["submitted"]["choice"].update(normalScore=-999))


if __name__ == "__main__":
    unittest.main()
