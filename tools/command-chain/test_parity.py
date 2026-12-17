"""Run actual TS observations through an independent CPU actor."""
from copy import deepcopy
from pathlib import Path
import json
import subprocess
import tempfile
import unittest

import torch
from freeze import frozen
from learn import Actor, WIDTHS, bundle, encode
from parity import audit


class RecurrentParity(unittest.TestCase):
    def test_exported_pair_and_negative_controls(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'pair.json'
            samples = Path(tmp)/'cases.jsonl'
            torch.manual_seed(7924)
            torch.set_num_threads(1)
            torch.set_default_dtype(torch.float64)
            actors = {k: Actor(width) for k,width in WIDTHS.items()}
            path.write_text(encode(bundle(actors)))
            weights = frozen(path)
            path.write_bytes(weights)
            cmd = ['node','--import','tsx','tools/command-chain/profile.ts',
                   '--weights',str(path),'--samples',str(samples),'--game','peer',
                   '--game','neon_salt_plain_standard','--ticks','1520','--iterations','2']
            profile = json.loads(subprocess.check_output(cmd))
            self.assertEqual(profile['params'], {'general':32243,'commander':13587})
            cases = [json.loads(x) for x in samples.read_text().splitlines()]
            verdict = audit(weights,cases,profile)
            self.assertEqual(len(cases),verdict['sample_count'])
            for role in verdict['roles'].values():
                self.assertTrue(role['exact_after_rounding'])
                self.assertTrue(all(role['seats']))
                self.assertGreater(role['repeated'],0)
            for key in ('prior','scores','selected'):
                edits = deepcopy(cases)
                if key == 'selected':
                    edits[0][key] = -1
                else:
                    edits[0][key][0] += .2
                with self.assertRaises(ValueError):
                    audit(weights,edits,profile)
            with self.assertRaisesRegex(ValueError,'Missing decision'):
                audit(weights,cases[:-1],profile)
            with self.assertRaisesRegex(ValueError,'Unexpected policy'):
                audit(weights+b' ',cases,profile)


if __name__ == '__main__':
    unittest.main()
