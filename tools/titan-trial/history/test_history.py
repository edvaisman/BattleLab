"""Verify the 54 replay comparisons, all 158 integration controls and disambiguation."""
from copy import deepcopy
import json
import unittest

from rebuild import ROOT, reconstruct
from replay import check, compare, references
from formations import scenarios, verify


class Versions(unittest.TestCase):
    def test_per_game_identity(self):
        blobs, meta = reconstruct()
        self.assertEqual(len(set(blobs.values())), 3)
        self.assertEqual(meta['differentPrior'], 46)
        self.assertEqual(meta['ambiguousInitial'], 167)
        rows = [json.loads(r) for r in (ROOT/'replayed.jsonl').read_bytes().splitlines()]
        result = check(rows, meta)
        self.assertEqual(len(rows), 54)
        self.assertEqual(result['prior']['exact'], list(range(5)))
        self.assertEqual(result['prior'], result['alternative'])
        self.assertEqual(result['alternativeDiffers'], [])
        self.assertEqual(result['final']['exact'], list(range(5, 16)))
        self.assertEqual([r['index'] for r in rows if r['label']=='final'
                          and r['match']['outcome']!='neural'], [2])
        self.assertEqual({**meta, 'results': result}, json.loads((ROOT/'summary.json').read_bytes()))
        for key, value in [('weights', meta['sha256']['final']), ('different', ['ticks']), ('index', 1)]:
            with self.assertRaises(ValueError):
                check([{**rows[0], key: value}, *rows[1:]], meta)

    def test_reject_wrong_context_and_count(self):
        _, _, ref = next(references())
        for key in ('aliveN', 'seed', 'neuralSide'):
            with self.assertRaises(ValueError):
                compare({**ref, key: ref[key]+1}, ref)

    def test_integrations_and_blind_control(self):
        rows = [json.loads(r) for r in (ROOT.parent/'formations.jsonl').read_bytes().splitlines()]
        schedule = list(scenarios())
        self.assertEqual(len(rows), 158)
        self.assertEqual(verify(rows, schedule),
                         json.loads((ROOT.parent/'recurrent-differences.json').read_bytes()))
        for phase, key in [('resume','digest'),('null','stats'),('hold','held'),('wipe','wipes')]:
            broken = deepcopy(rows)
            case = next(r for r in broken if r['phase']==phase and r['build']=='recurrent')
            if key == 'stats':
                case['game'][key]['calls'] = 1
            else:
                case['game'][key] = 'invalid!'*2 if key=='digest' else 0
            with self.assertRaises(ValueError):
                verify(broken, schedule)


if __name__ == '__main__':
    unittest.main()
