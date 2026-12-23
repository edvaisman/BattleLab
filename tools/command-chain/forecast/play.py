"""Locked forward test of a learned value estimate. See the pre-fit plan."""
import argparse
from collections import Counter
from functools import partial
from pathlib import Path
from random import Random
from statistics import mean, median

from field_archive import lines, save
from field_compare import seal, verify, summary, paired
from field_credit import TEST, TRANSFER, PIN, RELEASED, checksum, collect, read
from field_verify import require, unpack, get
from .source import DEST

ALL = ('released', 'rules', 'learn', 'once')
STAGES = {'primary': (53_020_000, TEST, ALL),
          'transfer': (53_030_000, TRANSFER, ('released', 'learn'))}


def jobs(stage):
    start, boards, _ = STAGES[stage]
    return [dict(id=board, rival=rival, seed=start + 1000*k+i, seat=side)
            for k, (board, rival, n) in enumerate(boards) for i in range(n) for side in (0, 1)]


def validate(job, row, pin, player):
    verify(job, row, pin, player)
    f = row['forecast']
    changes = f['interventions']
    require((player in ALL) and (player in ('learn', 'once') or not f['calls'])
            and 0 <= len(changes) <= f['calls'] and 0 <= f['largest'] <= 1.701
            and ((f['calls'] > 0 and f['maxPlans'] >= 2) or
                 (f['calls'] == f['maxPlans'] == f['largest'] == 0)), 'Inconsistent forecast accounting')
    require(bool(changes) == ('change' in row) == (f['largest'] >= .05)
            and (player != 'once' or len(changes) <= 1), 'Missing override')
    prev = (-1, -1)
    for i, item in enumerate(changes):
        index = item['tick'], item['slot']
        require(item['tick'] <= row['base']['ticks'] and item['tick'] % 100 == 20
                and item['slot'] >= 0 and index > prev and item['before'] != item['after']
                and .05 <= item['lead'] <= f['largest']
                and item['forecast'] - item['original'] == item['lead']
                and 2 <= item['proposals'] <= f['maxPlans'] and len(item['receipt']) == 16,
                'Illegal override')
        if not i:
            change = row['change']
            mapping = dict(tick='tick', slot='slot', duty='duty', before='from', after='to', receipt='input')
            require(all(item[k] == change[v] for k, v in mapping.items()), 'Wrong first change')
        prev = index


def gameplay(row):
    return {k: v for k, v in row.items() if k not in ('player', 'weights', 'forecast')}


def controls(groups):
    released = groups['released']
    for i, (a, b) in enumerate(zip(released, groups['learn'], strict=True)):
        if i % 2 and a['rival'] == 'neural-v2':
            require(a['base']['digest'] == released[i-1]['base']['digest']
                    and a['base']['score'] + released[i-1]['base']['score'] == 1,
                    'Released mirror diverged')
        for matches in groups.values():
            r = matches[i]
            require(all(a.get(k) == r.get(k) for k in ('seed','id','seat','rival','field','common','first')),
                    'General or opening differed')
        if 'change' not in b:
            require(gameplay(a) == gameplay(b), 'Unchanged policy diverged')
        if 'once' not in groups:
            continue
        once = groups['once'][i]
        records = b['forecast']['interventions']
        require(once.get('change') == b.get('change') and once['forecast']['interventions'] == records[:1],
                'Single override differs')
        if len(records) <= 1:
            require(gameplay(once) == gameplay(b), 'No second change, different finish')


def percentile(strata):
    require(all(len(block) == 120 for block in strata) and len(strata) == len(TEST),
            'Unexpected bootstrap groups')
    rng = Random(53110)
    sample = sorted(sum(sum(rng.choices(block, k=120)) for block in strata)/(120*len(strata))
                    for _ in range(10000))
    return [sample[250], sample[9749]]


def stats(rows):
    overrides = [x for r in rows for x in r['forecast']['interventions']]
    times = [r['change']['tick']/20 for r in rows if 'change' in r]
    return dict(**summary(rows), changes=len(overrides), gamesChanged=len(times),
                seconds=mean(r['base']['ticks']/20 for r in rows),
                firstChangeSeconds=median(times) if times else None,
                forecastCalls=sum(r['forecast']['calls'] for r in rows),
                largestAdvantage=max(r['forecast']['largest'] for r in rows),
                controlMarginSeconds=mean(r['base']['margin']/20 for r in rows),
                revisions=Counter(x['before']+' to '+x['after'] for x in overrides),
                finish=Counter(r['base']['reason'] for r in rows))


def analyse(stage, groups):
    _, blocks, players = STAGES[stage]
    require(tuple(groups) == players, 'Incomplete test')
    controls(groups)
    sets = {k: stats(v) for k, v in groups.items()}
    contrasts = {}
    for earlier, later in [('released', name) for name in players[1:]] + (
            [('once','learn')] if 'once' in players else []):
        a, b = groups[earlier], groups[later]
        effect, _ = paired(a, b)
        blocks_by_seed = []
        pos = 0
        entries = []
        for board, opponent, size in blocks:
            end = pos+2*size
            left, right = a[pos:end], b[pos:end]
            require(len(left) == len(right) == 2*size and
                    all(row['id'] == board and row['rival'] == opponent for row in left), 'Wrong matchup')
            result, sample = paired(left, right)
            blocks_by_seed.append(sample)
            entries.append(dict(board=board, opponent=opponent, before=stats(left), after=stats(right),
                                paired=result))
            pos = end
        require(pos == len(a) == len(b), 'Unexpected count')
        if stage == 'primary':
            effect['ci95'] = percentile(blocks_by_seed)
        contrasts[earlier+'-'+later] = dict(total=effect, matchups=entries)
    return dict(teams=sets, comparisons=contrasts)


def verify_stage(stage, pin):
    dest = DEST / stage
    trials = jobs(stage)
    groups = {}
    for name in STAGES[stage][2]:
        rows = unpack(dest, get(dest / (name+'.json')))
        for job, row in zip(trials, rows, strict=True):
            validate(job, row, pin, name)
        groups[name] = rows
    scores = analyse(stage, groups)
    require(scores == get(dest / 'result.json'), 'Match summary changed')
    print(stage, scores['comparisons']['released-learn']['total'], flush=True)
    return scores


def run(stage, folder, workers, only=None):
    from .score import unpack as frozen
    lock, raw = frozen()
    require(checksum(RELEASED) == PIN and (DEST/'parity.json').exists(), 'Incomplete model evidence')
    pin = lock['sha256']
    if folder:
        trials = jobs(stage)
        dest = DEST / stage
        path = folder / 'selected.f32'
        save(path, raw)
        groups = {}
        for name in STAGES[stage][2]:
            if only and name not in only:
                continue
            check = partial(validate, player=name)
            root = folder / stage / name
            print(stage, name, pin[:12], flush=True)
            collect(root, trials, path, workers, 'forecast/worker', check, (name,))
            rows = list(read(root, trials, pin, check))
            parts = [lines(dest / f'{name}-{i//320+1}.jsonl.gz', rows[i:i+320])
                     for i in range(0, len(rows), 320)]
            seal(dest / (name+'.json'), parts)
            groups[name] = rows
            print(stage, name, stats(rows), flush=True)
        if only:
            return
        seal(dest / 'result.json', analyse(stage, groups))
    return verify_stage(stage, pin)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--run', type=Path)
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--stage', choices=list(STAGES), nargs='+', default=list(STAGES))
    ap.add_argument('--only', choices=list(ALL), nargs='+')
    cfg = ap.parse_args()
    for name in cfg.stage:
        run(name, cfg.run, cfg.workers, cfg.only)
