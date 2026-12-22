"""Training boundaries, counterfactual data integrity and frozen-weight checks."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import torch

from field_credit import (PIN, RELEASED, PLANS, collect, fixtures, read,
                          validate, validation)
from field_fit import center, decode, deterministic, fit, portable, prepare
from parity import check


class FieldTraining(unittest.TestCase):
    def test_nonoverlapping_splits_and_exchanged_seats(self):
        used = set()
        for name in PLANS:
            rows = list(fixtures(name))
            self.assertEqual([r['seat'] for r in rows], [0, 1]*(len(rows)//2))
            seeds = {r['seed'] for r in rows}
            self.assertEqual(2*len(seeds), len(rows))
            self.assertFalse(used & seeds)
            used.update(seeds)
            for a, b in zip(rows[::2], rows[1::2]):
                self.assertEqual(dict(a, seat=1), b)
                self.assertEqual(validation(a), validation(b))
            if name.startswith('train'):
                self.assertEqual(sum(map(validation, rows)), 288)
                self.assertLess(max(seeds), 10_000_000)
        self.assertEqual(len(list(fixtures('primary'))), 1440)
        self.assertEqual(len(list(fixtures('transfer'))), 400)

    def test_paired_scores_require_the_same_opening_and_two_seats(self):
        from field_compare import interval, paired
        def game(seed, seat, score):
            return dict(seed=seed, seat=seat, id='board', player='released', rival='neural-v2',
                        orders='abc', first='x', field='original', base=dict(score=score))
        old = [game(34, 0, .5), game(34, 1, 1), game(35, 0, 0), game(35, 1, 0)]
        new = [dict(r, player='learn', change={'tick': 20}, orders='z', base=dict(score=w))
               for r, w in zip(old, [1, .5, 1, 1])]
        effect, pairs = paired(old, new)
        self.assertEqual(pairs, [0, 1])
        self.assertEqual((effect['up'], effect['down'], effect['delta']), (3, 1, .5))
        self.assertEqual(interval([pairs]), [0., 1.])
        self.assertEqual(interval([[1.], [-1.]]), [0., 0.])
        with self.assertRaisesRegex(ValueError, 'comparison'):
            paired(old[:-1], new)
        for key in ('first', 'common', 'rival', 'seat', 'seed'):
            bad = deepcopy(new)
            bad[2][key] = 'unexpected'
            with self.assertRaisesRegex(ValueError, 'Different'):
                paired(old, bad)
        quiet = [dict(x, change=None) for x in new]
        with self.assertRaisesRegex(ValueError, 'identical choices'):
            paired(old, quiet)

    def test_masked_credit_cancels_shared_events(self):
        reward = torch.tensor([[1., 1., 100.], [2., 3., 4.]])
        mask = torch.tensor([[True, True, False], [True, True, True]])
        expected = torch.tensor([[0., 0., 0.], [-1., 0., 1.]])
        self.assertTrue(torch.equal(center(reward, mask), expected))
        self.assertTrue(torch.equal(center(9 + reward, mask), expected))

    def test_real_menus_reproducible_and_tamper_evident(self):
        deterministic(372)
        jobs = [dict(id='neon_salt_plain_standard', seat=i % 2, seed=19990200 + i//2,
                     rival='self' if i < 4 else 'fair') for i in range(8)]
        with TemporaryDirectory() as d:
            path = Path(d)
            collect(path, jobs, RELEASED, 1)
            first = list(read(path, jobs, PIN))
            (path/'00000.json').unlink()
            collect(path, jobs, RELEASED, 2)
            self.assertEqual(first, list(read(path, jobs, PIN)))
            with self.assertRaisesRegex(ValueError, 'Schedule'):
                collect(path, list(reversed(jobs)), RELEASED, 1)
        menus = [r for r in first if r['branches']]
        self.assertGreater(len(menus), 2)
        row = menus[0]
        job = next(j for j in jobs if j['seed'] == row['seed'] and j['seat'] == row['seat'])
        for bad in ('null', 'missing', 'wrong', 'score'):
            change = deepcopy(row)
            if bad == 'null':
                change['base']['digest'] = '0'*16
            elif bad == 'missing':
                change['branches'].pop()
            elif bad == 'wrong':
                change['weights'] = 'other'
            else:
                change['branches'][0]['utility'] += .1
            with self.assertRaises(ValueError):
                validate(job, change, PIN)
        model = decode(RELEASED.read_bytes())
        policy = model['commander']
        cases = [r['decision'] for r in menus]
        self.assertTrue(check(policy, cases)['exact_after_rounding'])
        shifted = deepcopy(cases)
        shifted[0]['memory'][0] += .004
        with self.assertRaises(ValueError):
            check(policy, shifted)
        data = prepare(policy, menus)
        train, valid = torch.arange(len(menus)-2), torch.arange(len(menus)-2, len(menus))
        with self.assertRaisesRegex(ValueError, 'disjoint'):
            fit(policy, data, train, train, 1)
        fit(policy, data, train, valid, 2)
        output = json.loads(portable(model))
        source = json.loads(RELEASED.read_bytes())
        self.assertEqual(output['general'], source['general'])
        for key, values in source['commander'].items():
            if key not in ('actor', 'logit'):
                self.assertEqual(output['commander'][key], values)
        with torch.no_grad():
            model['general'].logit.bias[0] += .2
        with self.assertRaisesRegex(ValueError, 'Frozen'):
            portable(model)


if __name__ == '__main__':
    unittest.main()
