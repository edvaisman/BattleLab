"""Frozen 1,536-pair forward comparison and six descriptive transfer conditions."""
from argparse import ArgumentParser
from collections import Counter
from functools import partial
from pathlib import Path
from random import Random
from statistics import mean, median

from field_archive import lines, save
from field_compare import paired, seal, summary, verify
from field_credit import PIN, RELEASED, checksum, collect, read
from field_verify import get, require, unpack
from forecast.play import gameplay
from .collect import MAPS, RIVALS, ROOT, TRANSFER, schedule

TEAMS = {'primary': ('released', 'learn', 'once'), 'transfer': ('released', 'learn')}
PRIMARY = [(board, rival, 64) for board in MAPS for rival in RIVALS]
MINIMUM = .01


def validate(job, row, pin, player):
    verify(job, row, pin, player)
    details = row['forecast']
    calls = details['calls']
    changes = details['changes']
    require((player in TEAMS['primary']) and (player != 'released' or calls == details['blocked'] == 0)
            and 0 <= len(changes) <= calls and (player != 'once' or len(changes) <= 1)
            and calls+details['blocked'] <= sum(row['tactics'].values()) and details['blocked'] >= 0
            and 0 <= details['largest'] < float('inf') and len(row['reply']) == 16,
            'Forecast accounting')
    require(bool(changes) == ('change' in row) == (details['largest'] >= MINIMUM),
            'Wrong first intervention')
    previous = -600
    for index, item in enumerate(changes):
        t = item['tick']
        require(20 <= t <= row['base']['ticks'] and t % 100 == 20 and t-previous >= 600
                and item['slot'] >= 0 and item['before'] != item['after']
                and MINIMUM <= item['advantage'] <= details['largest']
                and item['advantage'] == item['value']-item['normal']
                and len(item['observation']) == len(item['receipt']) == 16
                and item['prior'] >= 0 and item['next'] == item['assignments'] >= 0, 'Wrong assignment')
        if not index:
            first = row['change']
            require(all(first[k] == item[k] for k in ('tick','slot','duty'))
                    and first['from'] == item['before'] and first['to'] == item['after'], 'Different choice')
        previous = t


def controls(group):
    for i, (base, model) in enumerate(zip(group['released'], group['learn'], strict=True)):
        if i % 2 and base['rival'] == 'neural-v2':
            mirror = group['released'][i-1]
            require(mirror['base']['digest'] == base['base']['digest']
                    and mirror['base']['score'] + base['base']['score'] == 1
                    and mirror['orders'] == base['reply'] and mirror['reply'] == base['orders'],
                    'Mirror divergence')
        for rows in group.values():
            r = rows[i]
            require(all(base.get(k) == r.get(k) for k in ('id','rival','seed','seat','first','field','common')),
                    'Changed fixture, General or common handoff')
            if 'change' not in r:
                require(gameplay(base) == gameplay(r), 'No change diverged')
        if 'once' in group:
            one = group['once'][i]
            changes = model['forecast']['changes']
            require(one.get('change') == model.get('change')
                    and one['forecast']['changes'] == changes[:1], 'First change differed')
            if len(changes) <= 1:
                require(gameplay(one) == gameplay(model), 'Different effect of single change')


def stats(rows):
    moves = [c for r in rows for c in r['forecast']['changes']]
    times = [r['change']['tick']/20 for r in rows if 'change' in r]
    return dict(**summary(rows), moves=len(moves), firstSeconds=median(times) if times else None,
                reassigned=sum(c['next'] for c in moves), originalAssignments=sum(c['prior'] for c in moves),
                gamesChanged=len(times), calls=sum(r['forecast']['calls'] for r in rows),
                cooldownSkips=sum(r['forecast']['blocked'] for r in rows),
                duration=mean(r['base']['ticks']/20 for r in rows),
                endings=Counter(r['base']['reason'] for r in rows),
                selections=Counter(c['before']+' to '+c['after'] for c in moves))


def interval(groups):
    require(len(groups) == 12 and all(len(x) == 64 for x in groups), 'Bootstrap groups')
    rng = Random(54104)
    result = sorted(sum(sum(rng.choices(x, k=64)) for x in groups)/768 for _ in range(10_000))
    return [result[249], result[9749]]


def analyse(stage, group):
    require(tuple(group) == TEAMS[stage], 'Missing team')
    controls(group)
    totals = {name: stats(rows) for name, rows in group.items()}
    comparisons = {}
    for a, b in [('released', 'learn')] + ([('released', 'once'), ('once', 'learn')] if 'once' in group else []):
        left, right = group[a], group[b]
        complete, _ = paired(left, right)
        complete['changedReply'] = sum(p['reply'] != q['reply'] for p, q in zip(left, right, strict=True))
        entries, blocks = [], []
        for board, rival, size in (PRIMARY if stage == 'primary' else TRANSFER):
            x, y = [[r for r in rows if (r['id'], r['rival']) == (board, rival)] for rows in (left, right)]
            require(len(x) == len(y) == 2*size, 'Matchup size')
            effect, block = paired(x, y)
            blocks.append(block)
            entries.append(dict(board=board, rival=rival, old=stats(x), new=stats(y), change=effect))
        if stage == 'primary':
            complete['ci95'] = interval(blocks)
        comparisons[a+'-'+b] = dict(total=complete if stage == 'primary' else None, byMatchup=entries)
    return dict(teams=totals, contrasts=comparisons)


def run(stage, root, workers):
    from .train import FIT, released_selection
    meta, blob, _ = released_selection()
    pin = meta['sha256']
    require(checksum(RELEASED) == PIN and (FIT/'parity.json').exists(), 'No parity proof')
    cases = list(schedule(stage))
    dest = ROOT / stage
    groups = {}
    for name in TEAMS[stage]:
        check = partial(validate, player=name)
        if root:
            path = root / 'selected.f32'
            save(path, blob)
            log = root / stage / name
            print(stage, name, pin, flush=True)
            collect(log, cases, path, workers, script='missions/play-worker', check=check, args=(name,))
            data = list(read(log, cases, pin, check))
            parts = [lines(dest / f'{name}-{p//384}.jsonl.gz', data[p:p+384])
                     for p in range(0, len(data), 384)]
            seal(dest / (name+'.json'), parts)
        games = unpack(dest, get(dest / (name+'.json')))
        for j, r in zip(cases, games, strict=True):
            check(j, r, pin)
        groups[name] = games
    result = analyse(stage, groups)
    if root:
        seal(dest / 'result.json', result)
    require(result == get(dest / 'result.json'), 'Changed results')
    print(stage, result['contrasts']['released-learn']['total'], flush=True)


if __name__ == '__main__':
    ap = ArgumentParser(description=__doc__)
    ap.add_argument('--run', type=Path)
    ap.add_argument('--stage', nargs='+', choices=tuple(TEAMS), default=list(TEAMS))
    ap.add_argument('--workers', type=int, default=3)
    args = ap.parse_args()
    for part in args.stage:
        run(part, args.run, args.workers)
