"""Mutate the legal menu, transfer record and physical chain in the archer example."""

from copy import deepcopy
import json
import unittest

from archers import ROOT, check, read


class CrossedOrders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = read(ROOT / "archers.json")
        cls.example = json.loads((ROOT / "examples/08.json").read_bytes())
        check(cls.original, cls.example)

    def setUp(self):
        self.data = deepcopy(self.original)

    def reject(self):
        with self.assertRaises(ValueError):
            check(self.data, self.example)

    def test_real_choices(self):
        self.data["initial"][1]["proof"]["choices"].pop()
        self.reject()

    def test_same_report(self):
        self.data["initial"][2]["order"]["signal"]["received"] -= 1
        self.reject()

    def test_only_right_post_moves(self):
        self.data["initial"][1]["orders"][0][0]["x"] -= 0.96
        self.reject()

    def test_same_opposing_orders(self):
        self.data["initial"][1]["orders"][1].append({"unit": 13})
        self.reject()

    def test_common_time(self):
        self.data["compare"][0]["through"] -= 1
        self.reject()

    def test_reaction_is_later(self):
        changes = self.data["compare"][-1]["changes"]
        changes["answer"]["tick"] = changes["opponent"]["tick"]
        self.reject()

    def test_physical_chain(self):
        a, b, c, d = self.data["outcomes"]
        self.assertEqual(a["ending"], b["ending"])
        self.assertEqual(c["ending"], d["ending"])
        self.assertNotEqual(a["ending"]["winner"], d["ending"]["winner"])
        for r in self.data["compare"][:2]:
            self.assertEqual(set(r["changes"]), {"army", "right_post"})
        for r in self.data["compare"][2:]:
            q = r["changes"]
            self.assertEqual(q["kinematicsA"]["unit"], 3)
            self.assertEqual(q["left_spent"], dict(unit=3, tick=1309, before=62, after=25))
            self.assertEqual(q["hp"]["unit"], 11)
            self.assertEqual(q["deaths"]["tick"], 1323)


if __name__ == "__main__":
    unittest.main()
