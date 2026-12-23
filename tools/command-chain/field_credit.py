"""Seed schedule and resumable collection of whole commander menus or matches."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import argparse
import json
import math
from pathlib import Path
from queue import Queue
import subprocess
from threading import Event
from time import monotonic

from series import SALT, BELLS, DISTRICT, MIRRORED, WOOD

RELEASED = Path('packages/simulation-core/src/v3/chain/weights.json')
PIN = '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd'
NORTH = 'neon_north_market_peer_40v40'
SMALL = (NORTH, SALT, BELLS)
RIDGE, VALLEY, CROSSING = 'v3_contested_ridge', 'v4_wooded_valley', 'v3_mixed_crossing'
FIELD = (RIDGE, VALLEY, CROSSING)
TRAIN = [(b, o, 96) for b in SMALL for o in ('self', 'command-rules', 'fair')] + [
    (DISTRICT, 'fair', 16), (RIDGE, 'daring-v1', 4), (VALLEY, 'balanced-v1', 4)]
TEST = [(b, o, 120) for b in SMALL for o in ('command-rules', 'neural-v2')]
TRANSFER = [(MIRRORED, 'command-rules', 64), (WOOD, 'command-rules', 64),
            (DISTRICT, 'fair', 48), (RIDGE, 'daring-v1', 8), (VALLEY, 'balanced-v1', 8),
            (CROSSING, 'disciplined-v1', 8)]
PLANS = {'train'+str(i): (9_300_000+i*100_000, TRAIN) for i in (1, 2, 3)}
PLANS.update(dev=(19_500_000, [(b, o, 48) for b, o, _ in TEST]),
             primary=(33_000_000, TEST), transfer=(34_000_000, TRANSFER))


def fixtures(stage):
    first, boards = PLANS[stage]
    for k, (board, rival, n) in enumerate(boards):
        for i in range(n):
            for seat in (0, 1):
                yield dict(id=board, rival=rival, seed=first+1000*k+i, seat=seat)


def validation(job):
    return job['id'] in SMALL and job['seed'] % 1000 >= 80


def encode(x):
    return json.dumps(x, allow_nan=False, separators=(',', ':'))


def checksum(path):
    return sha256(path.read_bytes()).hexdigest()


def outcome(job, r):
    winner, seat = r['winner'], job['seat']
    score = .5 if winner == 2 else int(winner == seat)
    utility = score + .25*r['control'] + .1*r['strength']
    if (winner not in (0, 1, 2) or r['score'] != score or len(r['digest']) != 16
            or r['ticks'] < 20 or not r['reason'] or not abs(r['strength']) <= 1
            or not abs(r['control']) <= 1 or not math.isclose(utility, r['utility'], abs_tol=1e-12)
            or (r.get('points') and r['margin'] != r['points'][seat]-r['points'][1-seat])):
        raise ValueError('Incomplete or inconsistent result')


def validate(job, row, pin):
    if row['weights'] != pin or any(row[k] != v for k, v in job.items()):
        raise ValueError('Wrong team or fixture')
    if (row['field'] != ('profiles-v8' if job['id'] in FIELD else 'original')
            or bool(row.get('common')) != (job['id'] == DISTRICT)):
        raise ValueError('Unexpected field rules or opening')
    outcome(job, row['base'])
    arms = row['branches']
    if 'decision' not in row:
        if arms:
            raise ValueError('Missing choice')
        return
    d = row['decision']
    if (d['side'] != job['seat'] or d['slot'] < 0 or d['tick'] < row['start']
            or d['tick'] % 100 != 20 or d['tick'] > row['base']['ticks']
            or len(arms) < 2 or len(arms) != len(d['scores'])
            or [r['label'] for r in arms] != d['labels']
            or len(d['prior']) != 24 or len(d['memory']) != 24
            or len(d['obs']['plans']) != len(arms)
            or d['scores'].index(max(d['scores'])) != d['selected']
            or not all(len(row[k]) == 16 for k in ('prefix', 'input', 'others'))):
        raise ValueError('Incomplete or inconsistent menu')
    for r in arms:
        outcome(job, r)
        if r['ticks'] < d['tick'] or len(r['motion']) != 16:
            raise ValueError('Incomplete branch')
    if any(arms[d['selected']][k] != v for k, v in row['base'].items()):
        raise ValueError('Null replay changed')


def read(folder, jobs, pin, check=validate):
    for i, job in enumerate(jobs):
        row = json.loads((folder/f'{i:05d}.json').read_bytes())
        check(job, row, pin)
        yield row


def collect(folder, jobs, weights, workers, script='field-worker', check=validate, args=()):
    """One fixed process per worker. Scheduling and interruptions cannot reorder training."""
    if workers <= 0 or checksum(RELEASED) != PIN:
        raise ValueError('Check worker count and released pair')
    folder.mkdir(parents=True, exist_ok=True)
    pin = checksum(weights)
    schedule = encode(dict(weights=pin, worker=script, args=args, jobs=jobs))
    manifest = folder/'schedule.json'
    if manifest.exists() and manifest.read_text() != schedule:
        raise ValueError('Schedule changed on resume')
    manifest.write_text(schedule)
    queue = Queue()
    # The row index comes from the schedule, independent of the worker count.
    for i, job in enumerate(jobs):
        path = folder/f'{i:05d}.json'
        if path.exists():
            check(job, json.loads(path.read_bytes()), pin)
        else:
            queue.put((job, path))
    missing = queue.qsize()
    if not missing:
        return
    command = ['node', '--import', 'tsx', 'tools/command-chain/'+script+'.ts', str(weights), *args]
    start = monotonic()
    stop = Event()

    def run(i):
        with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as p:
            try:
                while not stop.is_set():
                    work = queue.get()
                    if work is None:
                        break
                    job, path = work
                    p.stdin.write(encode(job)+'\n')
                    p.stdin.flush()
                    line = p.stdout.readline()
                    if not line:
                        raise RuntimeError(f'Worker {i} failed on {job}')
                    check(job, json.loads(line), pin)
                    temp = path.with_suffix('.tmp')
                    temp.write_text(line)
                    temp.replace(path)
                    n = missing + workers - queue.qsize()
                    if n % 50 == 0 or job['id'] in (*FIELD, DISTRICT):
                        print(f'{path.name} {job["id"]} {monotonic()-start:.1f}s', flush=True)
            except BaseException:
                stop.set()
                raise
            finally:
                p.stdin.close()
        if p.returncode:
            raise RuntimeError(f'Worker {i} exited with {p.returncode}')

    for _ in range(workers):
        queue.put(None)
    print(f'{missing}/{len(jobs)} starts to play on {workers} processes', flush=True)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(run, range(workers)))
    if checksum(weights) != pin:
        raise ValueError('Model changed during collection')
    print(f'Complete, {monotonic()-start:.1f}s', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--round', type=int, choices=[1, 2, 3], required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--workers', type=int, default=4)
    cfg = parser.parse_args()
    rnd = cfg.round
    ref = RELEASED if rnd == 1 else cfg.out/f'round{rnd-1}'/'team.json'
    collect(cfg.out/f'round{rnd}'/'menus', list(fixtures(f'train{rnd}')), ref, cfg.workers)
