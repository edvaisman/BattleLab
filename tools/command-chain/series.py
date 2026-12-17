"""CPU paired-match scheduler. Uses only the Python standard library."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import time

DISTRICT = 'v3_district'
SALT = 'neon_salt_plain_standard'
BELLS = 'neon_four_bells_standard'
COURT = 'v3_court'
MIRRORED = 'neon_four_bells_mirrored'
WOOD = 'neon_long_orchard_wooded'
DEV = [(DISTRICT, 'release', 8), (DISTRICT, 'free', 5),
       (SALT, 'free', 20), (BELLS, 'free', 20), (COURT, 'free', 12),
       ('neon_league_games', 'free', 12), ('neon_long_orchard_clearing', 'free', 12)]
V1 = '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90'


def generate(args):
    if args.plan == 'screen':
        tasks = [(b, opening, count * args.scale) for b, opening, count in DEV]
    elif args.plan == 'primary':
        tasks = [(DISTRICT, 'release', 100)]
    elif args.plan == 'transfer':
        tasks = [(x, 'free', 100) for x in [DISTRICT, SALT, BELLS, MIRRORED, WOOD]]
    elif args.plan == 'field':
        tasks = [('mixed', 'free', 16), ('challenge', 'free', 40), ('peer', 'free', 40),
                 ('neon_north_market_peer_40v40', 'free', 40)]
    else:
        tasks = [(i, args.opening, args.pairs) for i in args.game]
    jobs = []
    for board, opening, n in tasks:
        if args.plan in ['primary', 'transfer']:
            first = 30_000_000
        elif args.plan == 'field':
            first = 31_000_000
        else:
            first = args.first
        for seed in range(first, first + n):
            jobs.append(dict(id=board, seed=seed, opening=opening,
                             candidate=args.candidate, opponent=args.opponent))
    return jobs


def check(job, data, weights):
    if any(job[k] != data[k] for k in job) or data['version'] != 1 or data['v1'] != V1:
        raise ValueError('Match settings changed')
    if data['weights'] != weights:
        raise ValueError('Checkpoint changed')
    games = data['games']
    if [g['seat'] for g in games] != [0, 1] or any(
            g['winner'] not in (0, 1, 2) or g['tick'] < 20 or not g['reason'] or
            not g['digest'] or not g['orders'] for g in games):
        raise ValueError('Missing complete outcomes')
    if job['opening'] == 'release':
        if not games[0]['common'] or games[0]['common'] != games[1]['common']:
            raise ValueError('Mismatched releases')
    elif any('common' in g for g in games):
        raise ValueError('Unexpected opening control')


def play(args, worker_file='tools/command-chain/bench.ts'):
    jobs = generate(args)
    if not jobs:
        raise ValueError('No games selected')
    target = args.out
    target.parent.mkdir(parents=True, exist_ok=True)
    weights = sha256(args.weights.read_bytes()).hexdigest() if args.weights else None
    done = {}
    if target.exists():
        if not args.resume:
            raise FileExistsError('Choose a new file or use --resume')
        for index, line in enumerate(target.read_text().splitlines()):
            row = json.loads(line)
            check(jobs[index], row, weights)
            done[index] = row
    if len(done) == len(jobs):
        return
    command = ['node', '--import', 'tsx', worker_file]
    if args.weights:
        command += ['--weights', str(args.weights)]
    start = time.monotonic()
    with ExitStack() as stack:
        runners = [stack.enter_context(subprocess.Popen(
            command, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)) for _ in range(args.workers)]
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=len(runners)))
        out = stack.enter_context(target.open('a'))

        def take(worker, indexed):
            i, job = indexed
            worker.stdin.write(json.dumps(job)+'\n')
            worker.stdin.flush()
            reply = worker.stdout.readline()
            if not reply:
                raise RuntimeError(f'Worker failed on {job}')
            row = json.loads(reply)
            check(job, row, weights)
            return i, row

        # Interleave seeds across independent pipes. Rows are always saved
        # in original order, even on a resume with a different worker count.
        for k in range(len(done), len(jobs), args.workers):
            chunk = list(enumerate(jobs[k:k+args.workers], k))
            for i, row in pool.map(take, runners, chunk):
                assert i == len(done)
                done[i] = row
                print(json.dumps(row, separators=(',', ':'), allow_nan=False), file=out, flush=True)
            print(len(done), '/', len(jobs), jobs[k]['id'], round(time.monotonic()-start, 2), 's', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', choices=['screen', 'primary', 'transfer', 'field', 'custom'], default='screen')
    parser.add_argument('--weights', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--candidate', default='both')
    parser.add_argument('--opponent', default='fair')
    parser.add_argument('--game', action='append', default=[])
    parser.add_argument('--opening', choices=['free', 'release'], default='free')
    parser.add_argument('--scale', type=int, default=1)
    parser.add_argument('--pairs', default=1, type=int)
    parser.add_argument('--first', type=int, default=16_500_000)
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--resume', action='store_true')
    options = parser.parse_args()
    if options.scale < 1 or options.workers < 1 or options.pairs < 1 or options.first < 1:
        parser.error('Use positive counts and seeds')
    play(options)
