"""Check the actor's probability ratio for exploratory choices."""
import math
import unittest

import numpy as np
import train


class Sampling(unittest.TestCase):
    def test_log_prob_and_gradient_include_the_uniform_arm(self):
        rng = np.random.default_rng(647)
        worst = 0
        for size in (2, 5, 11):
            x = rng.normal(0, 2, size)
            for temp, eps in ((1.0, 0.0), (1.15, 0.10), (1.50, 0.25), (1.0, 1.0)):
                def draw(z, a):
                    return train.draw_log_probability(z, a, temp, eps)
                expected = (1-eps)*train.softmax(x/temp)+eps/size
                for a in range(size):
                    lp, g = draw(x, a)
                    self.assertAlmostEqual(math.exp(lp), expected[a], places=13)
                    self.assertAlmostEqual(g.sum(), 0)
                    for j in range(size):
                        h = np.zeros(size)
                        h[j] = 1e-5
                        numerical = (draw(x+h, a)[0]-draw(x-h, a)[0])/2e-5
                        worst = max(worst, abs(g[j]-numerical))
        self.assertLess(worst, 1e-8)

    def test_bad_sampler(self):
        for t, e in [(float('nan'), .1), (0, .1), (1, -.1), (1, 1.1)]:
            with self.assertRaises(ValueError):
                train.draw_log_probability(np.zeros(3), 0, t, e)


if __name__ == "__main__":
    unittest.main()
