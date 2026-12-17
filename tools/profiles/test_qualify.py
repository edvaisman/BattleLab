"""Run with python3 -B tools/profiles/test_qualify.py."""
import unittest
from qualify import follow_up


class RevisionTest(unittest.TestCase):
    def setUp(self):
        self.effects = {(100, 2): {"i": 2, "end": 170, "stop": "superseded", "engaged": 122},
                        (170, 2): {"entry": 192, "arrived": 220}}
        before = dict(side=1, groupId="foot", issuer="1/0", post=1, task="secure")
        self.orders = {(100, 2): before, (170, 2): dict(before, method="push")}

    def run_case(self, horizon=220):
        return follow_up(self.effects, self.orders, (100, 2), horizon)

    def test_same_context(self):
        r = self.run_case()
        self.assertTrue(r["same_command"] and r["next_in_window"])
        self.assertEqual((r["revised"], r["next_entry"], r["next_sustained"]), (170, 192, 220))
        self.assertNotIn("arrived", self.effects[(100, 2)])
        self.assertFalse(self.run_case(219)["next_in_window"])

    def test_different_context(self):
        for k, v in [("post", 2), ("issuer", "1/1")]:
            old = self.orders[(170, 2)]
            self.orders[(170, 2)] = dict(old, **{k: v})
            r = self.run_case()
            self.assertFalse(r["same_command"] or r["next_in_window"])
            self.orders[(170, 2)] = old

    def test_routing_or_locks(self):
        for stop in ["routing", "locked", "reserve", "finish"]:
            self.effects[(100, 2)]["stop"] = stop
            r = self.run_case()
            self.assertIsNone(r["revised"])
            self.assertIsNone(r["next_entry"])
            self.assertFalse(r["next_in_window"])

    def test_wrong_recipient(self):
        self.orders[(170, 2)]["groupId"] = "different"
        with self.assertRaises(AssertionError):
            self.run_case()


if __name__ == "__main__":
    unittest.main()
