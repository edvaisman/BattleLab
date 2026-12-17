"""Generate complete matched games for one frozen pair. Deterministic rows."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from hashlib import sha256
import json
import math
from pathlib import Path
from queue import Queue
import subprocess
import time

from series import DEV

REFERENCE = '89f00783e781d3bcd96eaea600789e1e873f37b4236959823f79439192cdaa5a'
WORLDS = [(b, o) for b, o, _ in DEV] + [('neon_north_market_peer_40v40', 'free')]


def worlds(n=160, first=9_000_000):
    # Group by board in small blocks to keep workers busy and memory bounded.
    for block in range(first, first+n, 8):
        for board, opening in reversed(WORLDS):
            for seed in range(block, min(block+8, first+n)):
                for side in (0, 1):
                    yield dict(id=board, seed=seed, seat=side, opening=opening)


def validate(job, data):
    if data['reference'] != REFERENCE or any(data[k] != v for k, v in job.items()):
        raise ValueError('Wrong game or reference policy')
    if bool(data.get('common')) != (job['opening'] == 'release'):
        raise ValueError('Common opening missing or unexpected')

    def check(r):
        winner = r['winner']
        score = .5 if winner == 2 else int(winner == job['seat'])
        expected = score + .25 * r['control'] + .1 * r['strength']
        if (winner not in [0, 1, 2] or r['score'] != score or not r['reason'] or not r['digest']
                or r['ticks'] < 20 or abs(r['control']) > 1 or abs(r['strength']) > 1
                or not math.isclose(r['utility'], expected, abs_tol=1e-12)):
            raise ValueError('Incomplete or inconsistent outcome')
    check(data['base'])
    seen = set()
    for b in data['branches']:
        check(b['result'])
        role = 'general' if b['slot'] < 0 else 'commander'
        size = 40 if role == 'general' else 24
        a, j, logits = b['chosen'], b['alternative'], b['logits']
        if (b['role'] != role or role in seen or len(b['memory']) != size or len(b['next']) != size
                or len(logits) != len(b['obs']['plans']) or len(b['labels']) != len(logits)
                or not 0 <= j < len(logits) or j == a or a != logits.index(max(logits))
                or not b['prefix'] or b['tick'] < data['time'][role] or b['tick'] % 100 != 20
                or b['tick'] > min(data['base']['ticks'], b['result']['ticks'])
                or (job['opening'] == 'release' and b['tick'] < 120)
                or not math.isclose(b['advantage'], b['result']['utility']-data['base']['utility'],
                                    abs_tol=1e-12)):
            raise ValueError('Illegal choice, timing or outcome label')
        seen.add(role)
    return data


def read(path, jobs, complete):
    i = 0
    common = None
    for i, line in enumerate(path.open(), 1):
        if i > len(jobs):
            raise ValueError('Extra world')
        job = jobs[i-1]
        row = validate(job, json.loads(line))
        if job['seat'] and common != row.get('common'):
            raise ValueError('Opposite seats did not start from identical releases')
        common = row.get('common')
        yield row
    if complete and i != len(jobs):
        raise ValueError('Missing worlds')


def collect(out, weights, n, first, workers, resume):
    if sha256(weights.read_bytes()).hexdigest() != REFERENCE:
        raise ValueError('Expected guided update 20 from the development protocol')
    jobs, start, counts = list(worlds(n, first)), time.monotonic(), Counter()
    out.parent.mkdir(exist_ok=True, parents=True)
    if out.exists() and not resume:
        raise FileExistsError('Use a new path or --resume')
    done = sum(1 for _ in read(out, jobs, False)) if out.exists() else 0
    with ExitStack() as stack:
        queue = Queue()
        command = ['node', '--import', 'tsx', 'tools/command-chain/pairs.ts', str(weights)]
        for _ in range(workers):
            queue.put(stack.enter_context(subprocess.Popen(
                command, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)))
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=workers))
        f = stack.enter_context(out.open('a'))

        def run(job):
            proc = queue.get()
            try:
                proc.stdin.write(json.dumps(job)+'\n')
                proc.stdin.flush()
                line = proc.stdout.readline()
                if not line:
                    raise RuntimeError(f'Paired worker failed during {job}')
                return validate(job, json.loads(line))
            finally:
                queue.put(proc)

        # Bound queued work after a simulation error. The output is a prefix
        # of an immutable schedule even if workers finish out of order.
        window = 8 * workers
        for at in range(done, len(jobs), window):
            for i, r in enumerate(pool.map(run, jobs[at:at+window]), at):
                print(json.dumps(r, allow_nan=False, separators=(',', ':')), file=f, flush=True)
                counts['games'] += 1 + len(r['branches'])
                counts['changed'] += sum(b['changedOrders'] for b in r['branches'])
                counts['flips'] += sum(b['result']['winner'] != r['base']['winner'] for b in r['branches'])
                if (i+1) % 16 == 0:
                    print(i+1, '/', len(jobs), r['id'], round(time.monotonic()-start), dict(counts), flush=True)
    assert sum(1 for _ in read(out, jobs, True)) == len(jobs)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--weights', type=Path, required=True)
    p.add_argument('--workers', type=int, default=4)
    p.add_argument('--count', type=int, default=160)
    p.add_argument('--first', type=int, default=9_000_000)
    p.add_argument('--resume', action='store_true')
    args = p.parse_args()
    if min(args.workers, args.count) < 1 or args.first < 9_000_000 or args.first + args.count > 9_100_000:
        p.error('Use positive counts in the training range')
    collect(args.out, args.weights, args.count, args.first, args.workers, args.resume)
