"""Independent numerical and scheduling checks for Team 4's local PPO update."""
import unittest
import numpy as np

from field_credit import RELEASED
from field_verify import get
from .optimizer import backward_one, forward_one, pack_layers, unpack_layers
from .play import games, originally_seen, percentile
from .train import BOARDS, MODES, SCHEDULES, STEPS, coverage, labels, name_of, schedule


class TrainingTests(unittest.TestCase):
    def test_both_designs_use_identical_starts(self):
        seen = set()
        for block in range(3):
            for step in range(STEPS):
                left, right = [list(schedule(block, step, d)) for d in SCHEDULES]
                coverage(left, 'fixed')
                coverage(right, 'balanced')
                overlap = []
                for x, y in zip(left, right, strict=True):
                    self.assertEqual((x['id'], x['seed']), (y['id'], y['seed']))
                    self.assertNotIn(x['seed'], seen)
                    seen.add(x['seed'])
                    self.assertTrue(originally_seen(x))
                    if x == y:
                        overlap.append(x['id'])
                self.assertEqual(tuple(overlap), BOARDS)
                right[0] = right[4]
                with self.assertRaises(ValueError):
                    coverage(right, 'balanced')
        self.assertEqual(len(seen), 576)
        self.assertFalse(seen.intersection(j['seed'] for j in games()))
        self.assertEqual(sum(map(originally_seen, games())), 160)

    def test_credit_across_skipped_reviews(self):
        path = [dict(slot=0, tick=t, logits=[0, 1], action=1, memory=[t]*24, obs={},
                     decision=dict(reward=d), interval=dict(reward=i), terminal=z)
                for t, d, i, z in [(20, .5, .25, 0), (320, .5, .75, 1)]]
        for mode, a, b in zip(MODES, (.25, .5, 0), (.75, .5, 1), strict=True):
            x, y = labels(path, mode)
            self.assertEqual(x['ret'], a + (.995**3)*b)
            self.assertEqual(y['ret'], b)
            self.assertEqual(y['memory'], [320]*24)
            self.assertEqual(labels([], mode), [])

    def test_one_step_derivatives_including_recurrent_gates(self):
        # Each training example uses its stored prior, no gradients through
        # earlier decisions. Test two directional derivatives per layer.
        rng = np.random.default_rng(451)
        model = get(RELEASED)['commander']
        params = unpack_layers(model)
        self.assertEqual(pack_layers(params), model)
        obs = dict(context=rng.normal(size=32), groups=rng.normal(size=(3, 40)),
                   plans=rng.normal(size=(4, 56)))
        memory, direction = rng.normal(size=24), rng.normal(size=4)
        control = memory.copy()
        logits, new, cache = forward_one(params, obs, memory)
        self.assertFalse(np.array_equal(new, control))
        np.testing.assert_array_equal(memory, control)
        gradients = backward_one(params, cache, direction)
        for layer, pair in params.items():
            for index, value in enumerate(pair):
                delta = rng.normal(size=value.shape)
                eps = 1e-5 / np.linalg.norm(delta)
                def probe(sign):
                    candidate = list(pair)
                    candidate[index] = value + sign * eps * delta
                    y, _, _ = forward_one({**params, layer: tuple(candidate)}, obs, memory)
                    return direction @ y
                numeric = (probe(1)-probe(-1))/(2*eps)
                analytic = np.sum(gradients[layer][index]*delta)
                self.assertAlmostEqual(float(numeric), float(analytic), delta=2e-6,
                                       msg=f'{layer}, parameter {index}')
        other = dict(obs, groups=obs['groups'][::-1], plans=obs['plans'][::-1])
        reversed_logits, next_memory, _ = forward_one(params, other, memory)
        np.testing.assert_allclose(reversed_logits[::-1], logits, atol=1e-12)
        np.testing.assert_allclose(next_memory, new, atol=1e-12)

    def test_resample_whole_seeds(self):
        # The per-game outcomes vary, but the 12-game contrast is exactly
        # zero in every seed. Splitting those units would widen the interval.
        teams = {name_of(block, layout, 'decision'):
                 [dict(base=dict(score=int((j['seat'] == 1) ^ (layout == 'fixed'))))
                  for j in games()] for block in range(3) for layout in SCHEDULES}
        self.assertEqual(percentile(teams), dict(mean=0, ci95=[0, 0]))


if __name__ == '__main__':
    unittest.main()
