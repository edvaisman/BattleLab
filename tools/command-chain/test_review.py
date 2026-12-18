"""Integrity checks for the portable report. All inputs are small fixtures."""
from hashlib import sha256
import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from recompute import cases, filehash, load
from review.evidence import named
from review.records import allowed
from review.report import check_stays


class ReviewChecks(unittest.TestCase):
    def test_archive_inputs(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            for name in ['../folder/battle.json', '/tmp/map.json', 'odd.ext', 'dir/../a.json']:
                with self.assertRaises(ValueError):
                    allowed(name)
            allowed('maps/sample-1.json')
            (root/'a.json').write_text('{"key": "game"}')
            (root/'link.json').symlink_to(root/'a.json')
            with self.assertRaises(ValueError):
                named(root, 'link.json')
            (root/'test.json').write_text('{"local": "/home/private"}')
            with self.assertRaises(ValueError):
                named(root, 'test.json')
            self.assertEqual(json.loads(named(root, 'a.json')), {'key': 'game'})

    def test_identical_raw_and_compressed_sources(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            for name, value in [('a.json', {'round': 1}), ('a.jsonl', [{'seat': 0}, {'seat': 1}])]:
                rows = [value] if name.endswith('.json') else value
                raw = b''.join((json.dumps(x)+'\n').encode() for x in rows)
                for prefix in ['plain', 'compressed']:
                    path = root/(prefix+name)
                    if prefix == 'plain':
                        path.write_bytes(raw)
                    else:
                        Path(str(path)+'.gz').write_bytes(gzip.compress(raw))
                    self.assertEqual(filehash(path), sha256(raw).hexdigest())
                    parsed = cases(path) if name.endswith('.jsonl') else load(root, path.name)
                    self.assertEqual(parsed, value)

    def test_unchanged_orders_match_a_physical_replay(self):
        games, stays = {}, []
        for seed in range(31000000, 31000040):
            result = dict(winner=0, tick=140, digest=str(seed))
            games['challenge', seed, 1] = dict(result=[{},result], orders=[0,2], reviews=2)
            stays.append(dict(seed=seed, reasons={'No unassigned work this review':1,
                                                  'No eligible change for this review':1},
                              replies=2, firstEntry=101, mostInside=5, result=result))
        self.assertEqual(check_stays(games,stays), dict(noChange=40, noWork=40, entry=[101,101], peak=[5,5]))
        for key, changed in [('firstEntry',141), ('mostInside',0), ('replies',3), ('seed',31000019),
                             ('reasons',{'unusual':2}), ('result',dict(stays[3]['result'], digest='wrong'))]:
            copy = list(stays)
            copy[3] = dict(copy[3], **{key:changed})
            with self.assertRaises(AssertionError):
                check_stays(games,copy)


if __name__ == '__main__':
    unittest.main()
