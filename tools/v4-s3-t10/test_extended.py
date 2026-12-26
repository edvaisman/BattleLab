"""Test selection and accounting independently of the training loop."""
from copy import deepcopy
from unittest import TestCase

import verify_extended as check
import extended as e


class Extended(TestCase):
    def test_recount(self):
        report = check.summary(check.ROOT)
        self.assertEqual(report["selected"], 1)
        self.assertEqual(report["training"], {"general": 4987, "commander": 4572})
        arm = report["evaluation"]["selected"]
        self.assertEqual(arm["vsFrozen"], [0, 27, 1])
        self.assertEqual(arm["winsBySeat"], [3, 10])

    def test_reject_repeated_and_impossible_actions(self):
        dev = check.read(check.ROOT, "development")
        matches = [r for r in dev if r["id"].startswith("growth")]
        actions = check.read(check.ROOT, "training")
        self.assertEqual(len(matches), 360)
        for index, value in [(0, 102960200), (1, 4), (2, 7), (3, 21),
                             (4, 1), (5, -1), (6, .1), (7, float("nan"))]:
            fake = actions[0].copy()
            fake[index] = value
            with self.assertRaises(ValueError):
                check.verify_actions(matches, [fake]+actions[1:])
        with self.assertRaises(ValueError):
            check.verify_actions(matches, actions[:1]+actions)

    def test_test_games_keep_seats_and_opponents(self):
        _, files, _, _ = check.development(check.ROOT)
        start = 432 + e.ARMS.index("selected") * 28
        games = check.read(check.ROOT, "games")[start:start+28]
        for key, wrong in [("seed", 102700000), ("recordSide", 1), ("split", "dev"),
                           ("endTick", 0), ("model0", "original"), ("maxTelescopeError", 1.)]:
            modified = deepcopy(games)
            modified[0][key] = wrong
            schedule = e.evaluation("selected", e.test_policy("selected", files, 1), True)
            with self.assertRaises(ValueError):
                check.verify_games(modified, schedule)
