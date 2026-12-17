"""Run with python3 -B tools/profiles/test_qualify.py."""
import unittest
from qualify import follow_up
from followthrough import membership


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


class OwnershipTest(unittest.TestCase):
    def setUp(self):
        def review(tick, slot, move):
            return dict(side=0, tick=tick, reserves=[], unavailable=[],
                        commanders=[dict(slot=slot, members=[0])],
                        units=[dict(i=0, side=0, held=False, locked=False)],
                        transfers=[dict(move, unit=0, to=slot)], orders=[dict(i=0, slot=slot)])
        self.ledger = [
            review(20, 0, {"from": -1}),
            review(120, 1, {"from": 0}),
            review(220, 2, {"from": -1, "reserveSince": 199}),
        ]
        self.trace = dict(formations=[dict(side=0, i=0, held=True)], reviews=self.ledger,
                          summary=dict(counts=dict(transferred=2)))

    def test_three_sources(self):
        counts, via = membership(self.trace)
        self.assertEqual(counts, dict(openingReserves=1, active=1, fromRecovery=1, reassigned=2))
        self.assertEqual((len(via), via[0]["prior"], via[0]["reserveSince"]), (1, 1, 199))

    def test_false_source(self):
        for source in (-1, 2):
            self.ledger[1]["transfers"][0]["from"] = source
            with self.assertRaises(AssertionError):
                membership(self.trace)

    def test_missing_move_or_false_recovery_time(self):
        self.ledger[2]["transfers"][0]["reserveSince"] = 119
        with self.assertRaises(AssertionError):
            membership(self.trace)
        self.ledger[2]["transfers"].clear()
        with self.assertRaises(AssertionError):
            membership(self.trace)

    def test_player_hold_and_duplicate(self):
        self.ledger[1]["units"][0]["locked"] = True
        with self.assertRaisesRegex(AssertionError, "locked member"):
            membership(self.trace)
        self.ledger[1]["units"][0]["locked"] = False
        self.ledger[1]["unavailable"] = [0]
        with self.assertRaisesRegex(AssertionError, "bad roster"):
            membership(self.trace)

    def test_recipient(self):
        self.ledger[1]["orders"][0]["slot"] = 0
        with self.assertRaises(AssertionError):
            membership(self.trace)


if __name__ == "__main__":
    unittest.main()
