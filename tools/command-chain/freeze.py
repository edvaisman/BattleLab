"""Check a training ledger and freeze a specific pair before playing games."""
import argparse
import hashlib
import json
from pathlib import Path
from schedule import field_manifest, fixture


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(data):
    return json.dumps(data, separators=(',', ':'), allow_nan=False).encode()


def frozen(source):
    model = json.loads(source.read_bytes())
    if set(model) != {'version', 'general', 'commander'} or model['version'] != 2:
        raise ValueError('Expected both v2 actors')
    for role, h in [('general', 40), ('commander', 24)]:
        layers = model[role]
        dims = dict(group=41*h, groupGate=h+1, plan=57*h, planGate=h+1,
                    input=(33+2*h)*3*h, recurrent=(h+1)*3*h, actor=(3*h+1)*2*h, logit=2*h+1)
        if layers.keys() != dims.keys():
            raise ValueError('Invalid actor components')
        for k, n in dims.items():
            if len(layers[k]) != n or not all(abs(v) <= 100 for v in layers[k]):
                raise ValueError(f'Invalid {role} layer {k}')
            layers[k] = [round(x, 6) for x in layers[k]]
    return encode(model)


def verify(folder, step):
    config = json.loads((folder / 'config.json').read_bytes())
    league = config.get('league', False)
    pool = config.get('opponents')
    if bool(pool) != (config.get('curriculum') == 'ridge') or (pool and (
            league or config.get('feedback') != 'decision' or config['batch'] % 10 or
            config['schedule'] != ['v3_contested_ridge'] or pool != field_manifest())):
        raise ValueError('Unknown reference profiles or field revision')
    rotation = league or bool(pool)
    if config.get('feedback', 'interval') not in ('interval', 'decision') or (
            league and (config.get('feedback') != 'decision' or config.get('curriculum') != 'mixed')):
        raise ValueError('Unknown feedback or opponent schedule')
    raw = (folder / 'progress.jsonl').read_bytes().splitlines()
    if step < 0 or len(raw) < max(1, step):
        raise ValueError('Incomplete training run')
    first = config['first']
    count = config['batch']
    boards = config['schedule']
    path = lambda i: folder / f'policy-{i:04d}.json'
    previous = sha(path(0).read_bytes())
    if json.loads(raw[0])['before'] != previous or config.get('init_sha256', previous) != previous:
        raise ValueError('Wrong initial actor')
    for i, line in enumerate(raw[:step]):
        row = json.loads(line)
        actual = sha(path(i+1).read_bytes())
        if (row['step'] != i+1 or row['before'] != previous or row['after'] != actual or
                len(row['matches']) != count or row['games'] != count):
            raise ValueError('Missing games or broken checkpoint chain')
        if ('fixtures' in row) != rotation or len(row.get('fixtures', [])) != (count if rotation else 0):
            raise ValueError('Invalid fixture list')
        for j, (board, seed, ticks, winner, reason, forced) in enumerate(row['matches'], i*count):
            if (seed != first+j or board != boards[j % len(boards)] or ticks <= 0 or
                    winner not in (0, 1, 2) or not reason or forced != (not pool and (j+j//len(boards)) % 3 == 0)):
                raise ValueError('Training game mismatch')
            if rotation:
                scheduled = fixture(j, boards, league, pool, config.get('seed'))
                rival, seat, common = row['fixtures'][j % count]
                if (rival != scheduled.get('rival') or seat != scheduled.get('rivalSeat') or
                        bool(common) != scheduled['matched'] or
                        (common is not None and (not isinstance(common, str) or len(common) != 16))):
                    raise ValueError('Training opponent mismatch')
        for k in ('general', 'commander'):
            if (row[k]['decisions'] <= 0 or not 0 <= row[k]['max_logit_error'] <= 2e-5 or
                    row[k]['decisions'] != sum(v for key, v in row['choices'].items() if key.startswith(k+'/'))):
                raise ValueError('Bad decision count or parity failure')
        previous = actual
    return path(step)


def freeze(folder, step, target):
    data = frozen(verify(folder, step))
    if target.exists() and data != target.read_bytes():
        raise ValueError('Refusing to replace a different frozen actor')
    target.parent.mkdir(exist_ok=True, parents=True)
    target.write_bytes(data)
    print(step, target, len(data), sha(data))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('step', type=int)
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    freeze(args.folder, args.step, args.target)
