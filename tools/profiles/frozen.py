"""One diagnostic block using the registered learner sampler and no training."""
import argparse
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'command-chain'))
from schedule import field_manifest, profile_fixture

SEED = 8_952_000   # development, outside the Ridge and sealed evaluation schedules


def run(root, weights, expected):
    pool = field_manifest()
    field = json.loads((root/'field.json').read_text())
    assert {k: field[k] for k in pool} == pool
    model = weights.read_bytes()
    assert sha256(model).hexdigest() == expected
    requests = [dict(id='v3_contested_ridge', feedback='decision', evaluate=True,
                     sameOpening=False, seed=SEED, sampleSeed=SEED+i,
                     **profile_fixture(i, pool, SEED)) for i in range(10)]
    assert sorted((r['rival'], r['rivalSeat']) for r in requests) == sorted(product(pool['profiles'], (0, 1)))
    requests[0]['model'] = json.loads(model)
    data = ''.join(json.dumps(r, separators=(',', ':'))+'\n' for r in requests)
    output = subprocess.check_output(['node', '--import', 'tsx', 'tools/command-chain/rollout.ts'],
                                     input=data, text=True)
    games = []
    for req, line in zip(requests, output.splitlines(), strict=True):
        row = json.loads(line)
        assert all(row[k] == req[k] for k in ['id', 'seed', 'rival', 'rivalSeat'])
        assert row['field'] == pool['field'] and row['referenceChoices'] > 0
        assert row['winner'] in (0, 1, 2) and row['reason'] and row['ticks'] > 0
        assert row['learner']['seat'] == 1 - req['rivalSeat']
        assert row['learner']['commander'] > 0 and row['learner']['general'] > 0
        games.append(row)
    assert weights.read_bytes() == model and field_manifest() == pool
    out = root / 'results' / 'frozen.json'
    result = dict(field=field, weights=expected, seed=SEED, fixture='one uniform development block',
                  games=games)
    if out.exists():
        assert json.loads(out.read_text()) == result
    else:
        with out.open('x') as f:
            f.write(json.dumps(result, indent=2, allow_nan=False)+'\n')
    for g in games:
        print(g['rival'], g['learner']['seat'], g['winner'], g['control'], g['losses'])


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('root', type=Path)
    p.add_argument('weights', type=Path)
    p.add_argument('expected')
    args = p.parse_args()
    run(args.root, args.weights, args.expected)
