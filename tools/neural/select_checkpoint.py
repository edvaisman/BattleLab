"""Replay the fixed development schedule from a completed 100-update self-play run."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from freeze import frozen
from training_log import record

DISTRICT = 'v3_district'
SALT = 'neon_salt_plain_standard'
BELLS = 'neon_four_bells_standard'


def score(row, game=DISTRICT):
    wins, draws, losses = row['win_draw_loss'][game]
    return (wins + draws / 2) / (wins + draws + losses)


def finalists(rows):
    # Exclude the initialization and preserve the prescribed tie breaks.
    return sorted((r for r in rows if r['update'] > 0), key=lambda r: (
        -score(r), -score(r, SALT), -score(r, BELLS), r['update']))[:2]


def evaluate(folder, out, workers, step, extended=False):
    weights = frozen(folder / f'policy-{step:04d}.json')
    actor = out / f'actor-{step:04d}.json'
    sha = sha256(weights).hexdigest()
    if actor.exists() and actor.read_bytes() != weights:
        raise ValueError('Training checkpoint changed between rounds')
    actor.write_bytes(weights)
    if extended:
        games, pairs, first = [DISTRICT], 48, 11000000
    else:
        games, pairs, first = [SALT, BELLS, DISTRICT], 12, 10001000
    target = out / (('extended' if extended else 'screen') + str(step))
    subprocess.run(['node', '--import', 'tsx', 'tools/neural/bench.ts',
                    '--candidate', str(actor), '--opponent', 'fair', '--out', str(target),
                    '--first', str(first), '--pairs', str(pairs), '--workers', str(workers),
                    *games], check=True, stdout=subprocess.DEVNULL)
    report = json.loads((target / 'summary.json').read_text())
    if report['config'] != dict(first=first, pairs=pairs, ids=games, opponent='fair',
                                candidate=dict(mode='neural-v1', sha256=sha)):
        raise ValueError('Incorrect development comparison')
    results = {r['id']: [r['win'], r['draw'], r['loss']] for r in report['results']}
    if list(results) != games or any(sum(v) != pairs * 2 for v in results.values()):
        raise ValueError('Missing development games')
    print('Update', step, 'at', first, results, flush=True)
    return dict(update=step, sha256=sha, first_seed=first, pairs=pairs, win_draw_loss=results)


def select(folder, out, workers):
    if len(record(folder, 100)['updates']) != 100 or workers <= 0:
        raise ValueError('Expected 100 completed updates and positive worker count')
    out.mkdir(parents=True, exist_ok=False)
    screen = [evaluate(folder, out, workers, i) for i in range(0, 101, 20)]
    leaders = [evaluate(folder, out, workers, r['update'], True) for r in finalists(screen)]
    chosen = max(leaders, key=score)
    result = dict(screen=screen, finalists=leaders, selected=chosen['update'])
    (out / 'development.json').write_text(json.dumps(result, indent=2) + '\n')
    print('Selected update', chosen['update'], chosen['sha256'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('training', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--workers', type=int, default=4)
    args = parser.parse_args()
    select(args.training, args.out, args.workers)
