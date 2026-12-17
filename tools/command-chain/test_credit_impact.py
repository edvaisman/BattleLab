"""Falsification checks for the independent reward timing comparison."""
from copy import deepcopy
from unittest import TestCase

import torch
from credit_impact import advantages, changes, prove_same


class CreditImpact(TestCase):
    def test_compare_only_rewards(self):
        a = [dict(seed=9, winner=0, general=[[dict(tick=20, choice=1, memory=[0.], reward=.5)]],
                  commander=[[], [dict(tick=120, choice=2, reward=.25)]])]
        b = deepcopy(a)
        b[0]['general'][0][0]['reward'] = -.5
        b[0]['commander'][1][0]['reward'] = 2
        self.assertEqual(prove_same(a, b), prove_same(b, a))
        self.assertEqual(a[0]['general'][0][0]['reward'], .5)
        for field, value in [('tick', 120), ('choice', 2), ('memory', [1.])]:
            mismatch = deepcopy(b)
            mismatch[0]['general'][0][0][field] = value
            with self.assertRaisesRegex(ValueError, 'Non-reward'):
                prove_same(a, mismatch)
        b[0]['winner'] = 1
        with self.assertRaisesRegex(ValueError, 'Non-reward'):
            prove_same(a, b)

    def test_missed_review_and_path_boundaries(self):
        games = [
            dict(commander=[
                [dict(reward=2, tick=20), dict(reward=1, tick=220), dict(reward=3, tick=320)],
                [],
                [dict(reward=-1, tick=20)],
            ]),
            dict(commander=[[dict(reward=8, tick=20)]]),
        ]
        vals = [4., 2., 1., 5., 7.]
        a2 = 2.
        a1 = -1. + .995 * (1 + .96 * a2)
        a0 = -2. + .995**2 * (2 + .96 * a1)
        actual = advantages(games, 'commander', vals)
        torch.testing.assert_close(actual, torch.tensor([a0, a1, a2, -6., 1.]))
        for invalid in (vals[:-1], vals+[0.]):
            with self.assertRaisesRegex(ValueError, 'sequence length'):
                advantages(games, 'commander', invalid)
        games[0]['commander'][0][1]['tick'] = 20
        with self.assertRaisesRegex(ValueError, 'Out-of-order'):
            advantages(games, 'commander', vals)

    def test_count_changed_values_separately_from_magnitude(self):
        a = torch.tensor([0., .25, .5, 0.])
        b = torch.tensor([.5, 0., .5, 0.])
        self.assertEqual(changes(a, b), dict(changed=2, mean_abs=.1875, max_abs=.5))
        for x, y in [(a, b[:1]), (a[:0], b[:0]), (a, a*float('inf')), (a*float('nan'), b)]:
            with self.assertRaisesRegex(ValueError, 'Invalid paired'):
                changes(x, y)
