"""Structural and statistical checks. No training outputs or game starts needed."""
from copy import deepcopy
from math import nan
from unittest import TestCase

import torch

from .model import Forecast, WIDTHS, batch, flat_bytes, pair_loss, restore, stable
from .play import jobs
from .score import decisions
from .source import inputs, partition, digest
from .train import select, EXPERIMENTS


def artificial(n, g):
    return [[.1]*56, [[.2+i/8]*40 for i in range(g)], [[.01-j/9]*56 for j in range(n)]]


class TestForecast(TestCase):
    def setUp(self):
        stable()
        self.d = batch([(artificial(2, 1), [[0.,0.,0.],[1.,.7,.3]], 1, None),
                        (artificial(4, 3), [[.5,0.,0.]]*4, 0, None)])
        self.model = Forecast(WIDTHS[0])

    def test_pair_average(self):
        z = torch.tensor([[0., 2., 9999., -8.], [0., 1., 2., 3.]])
        # 4 on one menu and (1+4+9+1+4+1)/6 on the other.
        self.assertAlmostEqual(pair_loss(z, self.d.legal).item(), (4+20/6)/2, places=6)
        self.assertEqual(0., pair_loss(z*0+123., self.d.legal).item())

    def test_masks_and_order(self):
        with torch.no_grad():
            x = self.model(self.d)
            m = self.d._replace(labels=torch.randn_like(self.d.labels), original=1-self.d.original,
                    plans=self.d.plans.flip(1), groups=self.d.groups.flip(1),
                    legal=self.d.legal.flip(1), present=self.d.present.flip(1))
            p = self.model(m).flip(1)
            torch.testing.assert_close(x, p)
            m.groups[~m.present] = 80.
            m.plans[~m.legal] = -90.
            torch.testing.assert_close(x[self.d.legal], self.model(m).flip(1)[self.d.legal])
            self.assertTrue(torch.equal(self.d.labels[1], self.d.scrambled().labels[1]))
            self.assertFalse(self.d.independent().context[:, -24:].any())
            self.assertTrue(self.d.context[:, -24:].any())

    def test_round_trip(self):
        raw = flat_bytes(self.model)
        copy = restore(WIDTHS[0], raw)
        self.assertEqual(flat_bytes(copy), raw)
        self.assertTrue(torch.equal(self.model(self.d), copy(self.d)))
        self.assertRaises(ValueError, restore, WIDTHS[0], raw[:-4])
        self.assertRaises(ValueError, restore, WIDTHS[0], bytes([255])*len(raw))

    def test_threshold(self):
        values = torch.tensor([[.049, 0, 40, 89], [0, .05, .02, 0]])
        self.assertEqual([1,1], decisions(values, self.d.legal, self.d.original, .05).tolist())
        self.assertEqual([0,1], decisions(values, self.d.legal, self.d.original, 0).tolist())
        self.assertEqual([1,0], decisions(values*0, self.d.legal, self.d.original, 0).tolist())

    def test_no_label_or_metadata_leak(self):
        obs = dict(context=[0]*32, groups=[[1]*40,[2]*40], plans=[[0]*56,[1]*56])
        row = dict(obs=obs, prior=[0]*24, labels=['a','b'])
        x = inputs(row)
        self.assertEqual(x, inputs(dict(row, scores=[5,12], selected=1, tick=6500, side=1,
                                       seed=3894, memory=[9]*24)))
        q = deepcopy(row)
        q['obs']['groups'].reverse()
        q['obs']['plans'].reverse()
        self.assertEqual(digest(x), digest(inputs(q)))
        q['obs']['context'][0] = nan
        self.assertRaises(ValueError, inputs, q)
        self.assertRaises(ValueError, inputs, dict(row, obs=dict(obs, winner=0)))

    def test_schedule_selection_and_boundaries(self):
        for n, key in [(0,'fit'),(63,'fit'),(64,'tune'),(79,'tune'),(80,'retrospective')]:
            self.assertEqual(key, partition(dict(id='neon_four_bells_standard',seed=9_400_000+n)))
        self.assertEqual('transfer', partition(dict(id='v3_contested_ridge',seed=9_401_003)))
        self.assertEqual((1440,400), tuple(len(jobs(stage)) for stage in ['primary','transfer']))
        self.assertFalse({j['seed'] for j in jobs('primary')} & {j['seed'] for j in jobs('transfer')})
        entries = [dict(name=k, width=h, selected=dict(tune=.2 if k.startswith('w') else .1))
                   for k, h in EXPERIMENTS.items()]
        self.assertEqual('w56', select(entries)['name'])
        entries[-3]['selected']['tune'] = .05
        self.assertEqual('w536', select(entries)['name'])
