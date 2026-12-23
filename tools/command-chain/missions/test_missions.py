import unittest
from copy import deepcopy
from random import Random

import torch

from .collect import features, schedule
from .model import Mission, WIDTHS, batch, flat_bytes, objective, pair_loss, restore, stable, utility
from .play import interval
from .source import Example, partition, signature, targets
from .train import RUNS, select


def example(units, choices):
    rng = Random(13*units+choices)
    def row(n):
        return [rng.uniform(-1, 1) for _ in range(n)]
    f = dict(context=row(56), members=[row(80) for _ in range(units)],
             plans=[[row(36) for _ in range(units)] for _ in range(choices)])
    features(f, choices)
    return Example(f, [row(8) for _ in range(choices)], ['continue','near','drive','spread'][:choices],
                   1, (0, 0), signature(f))


class MissionTests(unittest.TestCase):
    def setUp(self):
        stable()

    def test_schedule_separation(self):
        known = set()
        for stage, n in [('collection', 12_288), ('primary', 1_536), ('transfer', 168)]:
            rows = list(schedule(stage))
            self.assertEqual(len(rows), n)
            for a, b in zip(rows[::2], rows[1::2], strict=True):
                self.assertEqual(a, {**b, 'seat': 0})
                self.assertEqual(b['seat'], 1)
                self.assertNotIn(a['seed'], known)
                known.add(a['seed'])
        self.assertEqual(list(map(partition, [54_001_383,54_001_384,54_001_447,54_001_448])),
                         ['fit','tune','tune','check'])
        self.assertEqual(interval([[.5]*64]*12), [.5, .5])

    def test_labels_use_pre_action_counts(self):
        r = dict(seat=0, target=1000, army=[40, 80])
        before = dict(points=[150, 50], present=[25, 70])
        samples = [dict(points=[200, 100], present=[21, 62], winner=-1, inside=250, initial=10, duration=100),
                   dict(points=[225, 125], present=[20, 35], winner=0, inside=4000, initial=10, duration=500)]
        y = targets(r, before, dict(samples=samples))
        self.assertEqual(y, [0., 0., .25, 0, 0., .3125, .8, 1])
        self.assertEqual(targets({**r, 'seat':1}, before, dict(samples=samples))[4:],
                         [0., -.3125, .8, -1])
        self.assertAlmostEqual(utility(torch.tensor(y)).item(), 1+.45*.3125)

    def test_orders_attached_to_members_and_permutations(self):
        a = example(3, 4)
        b = deepcopy(a)
        b.features['members'].reverse()
        for plan in b.features['plans']:
            plan.reverse()
        b.features['plans'].reverse()
        self.assertEqual(signature(b.features), a.signature)
        c = deepcopy(a)
        c.features['plans'][0].reverse()
        self.assertNotEqual(signature(c.features), a.signature)
        net = Mission(64)
        x, y, z = net(batch([a, b, c])).unbind()
        torch.testing.assert_close(x, y.flip(0), atol=1e-6, rtol=0.)
        self.assertGreater(float((x-z).detach().abs().max()), 1e-6)

    def test_no_prediction_from_answer_keys_or_padding(self):
        a, b = example(1,2), example(3,4)
        data = batch([a,b])
        net = Mission(64)
        pred = net(data)
        changed = data._replace(identities=1-data.identities, labels=torch.randn_like(data.labels),
                                original=data.original*0)
        self.assertTrue(torch.equal(pred, net(changed)))
        self.assertFalse(torch.equal(pred, Mission(64, True)(data)))
        single = net(batch([a]))
        torch.testing.assert_close(pred[0,:2], single[0], atol=1e-6, rtol=0.)
        data.units[~data.present] = 1e3
        data.orders[~data.legal] = 1e3
        torch.testing.assert_close(pred[data.legal], net(data)[data.legal], atol=1e-6, rtol=0.)
        loss = objective(net(data), data)
        loss.backward()
        for p in net.parameters():
            self.assertTrue(torch.isfinite(p.grad).all())

    def test_checkpoint_sizes_and_rejection(self):
        for h, n in zip(WIDTHS, [53129,405129,2092169], strict=True):
            frozen = flat_bytes(Mission(h))
            self.assertEqual(len(frozen), 4*n)
            self.assertEqual(flat_bytes(restore(h, frozen)), frozen)
            with self.assertRaises(ValueError):
                restore(h, frozen[:-1])

    def test_equal_menu_weight_and_selection(self):
        err = torch.tensor([[0., 2., 99.], [1., 2., 3.]])
        legal = torch.tensor([[True,True,False],[True,True,True]])
        # 4 for the single pair in menu A, (1+1+4)/3 for B.
        self.assertAlmostEqual(pair_loss(err, legal).item(), 3.)
        items = [dict(name=n, width=w, chosen=dict(epoch=2, tune=1 if n[0]=='w' else 0))
                 for n, w in RUNS.items()]
        self.assertEqual(select(list(reversed(items)))['name'], 'w64')
        with self.assertRaises(ValueError):
            select(items[1:])


if __name__ == '__main__':
    unittest.main()
