"""Sample one eligible commander per preselected window and verify every branch."""
from argparse import ArgumentParser
from pathlib import Path

from field_archive import PROOF
from field_credit import (BELLS, CROSSING, DISTRICT, MIRRORED, NORTH, PIN, RELEASED,
                          RIDGE, SALT, VALLEY, WOOD, collect, outcome, read)
from field_verify import require

ROOT = PROOF / 'missions'
MAPS = (NORTH, SALT, BELLS, 'v3_court')
RIVALS = ('command-rules', 'neural-v2', 'fair')
TRANSFER = [(MIRRORED, 'command-rules', 32), (WOOD, 'command-rules', 32), (DISTRICT, 'fair', 8),
            (RIDGE, 'daring-v1', 4), (VALLEY, 'balanced-v1', 4), (CROSSING, 'disciplined-v1', 4)]


def schedule(stage='collection'):
    if stage == 'transfer':
        for k, (board, rival, count) in enumerate(TRANSFER):
            for i in range(count):
                for seat in (0, 1):
                    yield dict(id=board, seed=54_200_000 + 1000*k + i, rival=rival, seat=seat)
        return
    first, count = {'collection': (54_000_000, 512), 'primary': (54_100_000, 64)}[stage]
    for i in range(count):
        for b, board in enumerate(MAPS):
            for o, rival in enumerate(RIVALS):
                for seat in (0, 1):
                    yield dict(id=board, seed=first + 10_000*b + 1000*o + i, rival=rival, seat=seat)


def features(f, count):
    def vector(x, n):
        return len(x) == n and all(-1 <= t <= 1 for t in x)
    m = len(f['members'])
    require(set(f) == {'context', 'members', 'plans'} and vector(f['context'], 56) and m > 0
            and all(vector(u, 80) for u in f['members']) and len(f['plans']) == count
            and all(len(p) == m and all(vector(a, 36) for a in p) for p in f['plans']), 'Feature schema')


def verify(job, r, pin=PIN):
    require(pin == r['weights'] == PIN and all(r[k] == v for k, v in job.items()), 'Wrong run')
    base = r['base']
    outcome(job, base)
    army = r['army']
    require(len(army) == 2 and min(army) > 0 and r['target'] > 0, 'Army size or control target')
    picked = r['decisions']
    windows = [d['window'] for d in picked]
    require(len(r['targets']) == 4 and all(t in range(20+i*500, 520+i*500, 100)
            for i, t in enumerate(r['targets'])) and windows == sorted(set(windows))
            and all(i in range(4) for i in windows), 'Sampling windows')

    def point(p):
        require(len(p['points']) == len(p['present']) == 2 and min(p['points']) >= 0
                and all(0 <= x <= cap for x, cap in zip(p['present'], army)), 'Count outside arena')

    for d in picked:
        n = len(d['names'])
        index = d['index']
        start = d['start']
        tick = start['tick']+1
        window = d['window']
        point(start)
        require(start['winner'] == -1 and tick % 100 == 20 and tick <= base['ticks']
                and r['targets'][window] <= tick < 520 + 500*window and d['slot'] >= 0
                and 0 <= index < n and n == len(set(d['names'])) == len(d['branches']) and n >= 2
                and all(len(d[k]) == 16 for k in ('prefix', 'input', 'outside')), 'Decision receipt')
        features(d['features'], n)
        for j, branch in enumerate(d['branches']):
            samples = branch['samples']
            require(len(samples) == 2 and 0 <= branch['assignments'] <= len(d['features']['members'])
                    and len(branch['orders']) == len(branch['motion']) == 16, 'Physical receipt')
            prev = start
            for duration, p in zip((100, 600), samples):
                point(p)
                elapsed = p['tick'] - start['tick']
                require(p['duration'] == elapsed and 0 < elapsed <= duration
                        and p['winner'] in (-1, 0, 1, 2) and (elapsed == duration or p['winner'] >= 0)
                        and len(p['world']) == 16 and 0 < p['initial'] <= army[job['seat']]
                        and 0 <= p['inside'] <= elapsed*p['initial']
                        and (prev['winner'] < 0 or p == prev)
                        and all(a <= b for a, b in zip(prev['points'], p['points'])), 'Wrong horizon')
                if prev is not start:
                    require(prev['initial'] == p['initial'] and prev['inside'] <= p['inside'],
                            'Original members changed')
                if j == index:
                    require(p['tick'] == min(base['ticks'], start['tick']+duration), 'Short replay')
                    if p['tick'] == base['ticks']:
                        require(p['winner'] == base['winner'] and p['world'] == base['digest']
                                and p['points'] == base.get('points', [0, 0])
                                and p['present'] == base['remaining'], 'Terminal mismatch')
                    else:
                        require(p['winner'] == -1, 'Premature ending')
                prev = p


def records(run):
    yield from read(run / 'collection', list(schedule()), PIN, verify)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--run', type=Path, required=True)
    parser.add_argument('--workers', type=int, default=3)
    args = parser.parse_args()
    collect(args.run / 'collection', list(schedule()), RELEASED, args.workers,
            script='missions/worker', check=verify)
    print(sum(len(r['decisions']) for r in records(args.run)), 'complete menus')
