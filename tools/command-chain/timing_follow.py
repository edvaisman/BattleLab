"""Exploratory Four Bells replay on all update-40 pairs, including no-op branches."""
import argparse
import math
from collections import Counter
from functools import partial
from pathlib import Path

from field_archive import lines
from field_compare import seal, summary
from field_credit import BELLS, checksum, collect, outcome, read
from field_verify import get, require, unpack
from timing_eval import jobs, PROTOCOL, compare, model

ARMS = ('interval', 'decision', 'switchGeneral', 'switchCommander', 'once', 'repeat')
ROOT = PROTOCOL / 'step40'
REPORT = ROOT / 'four-bells'


def historical():
    trials = [j for j in jobs('step40') if j['id'] == BELLS]
    copies = {}
    pins = []
    for arm in ARMS[:2]:
        meta = get(ROOT / (arm+'.json'))
        pins.append(meta['weights'])
        rows = [r for r in unpack(ROOT, meta['files']) if r['id'] == BELLS]
        for j, r in zip(trials, rows, strict=True):
            require(arm == r.pop('team') and pins[-1] == r.pop('weights') == r.pop('commander'),
                    'Unexpected team or model')
            require(all(r[k] == v for k, v in j.items()), 'Unexpected schedule')
            copies[arm, j['seed'], j['seat']] = r
    require(len(trials) == 160 and pins[0] != pins[1], 'Wrong reference sample')
    return trials, copies, pins


def check(job, row, pin, expected, other):
    require(row['weights'] == pin and row['other'] == other and
            all(row[k] == v for k, v in job.items()), 'Changed intervention')
    t = row['trials']
    require(tuple(t) == ARMS, 'Unexpected sample')
    for arm, r in t.items():
        m, counts, log = r['match'], r['tally'], r['trace']
        outcome(job, m['base'])
        require(all(m[k] == v for k, v in job.items()) and
                m['first'] == t['decision']['match']['first'], 'First plan differs')
        require(all(type(v) is int and v >= 0 for v in counts.values()), 'Invalid statistic')
        require(counts['interrupted'] == len(log) == counts['blocked'] + counts['unitsKeepable']
                and sum(b['keepable'] for b in log) == counts['unitsKeepable']
                and sum(b['inside'] for b in log) == counts['inObjective']
                and sum(b['shift'] < 1e-6 for b in log) == counts['sameGoal']
                and sum(b['progress'] > 1 for b in log) == counts['progressed']
                and all(b['prior'] < b['tick'] <= m['base']['ticks'] for b in log), 'Bad replacement')
        require(m['accepted'] == counts['reachedAtIssue']+counts['startedOutside']
                and counts['startedOutside'] == counts['interrupted']+counts['arrivedLater']
                + counts['invalidated']+counts['pending'], 'Unaccounted orders')
        require(('first' in r) == bool(counts['eligible']), 'Missing first opportunity')
        if arm in ARMS[:2]:
            require(m == expected[arm, job['seed'], job['seat']], 'Historical match failed')
        if arm in ARMS[-2:]:
            require(r.get('first') == t['decision'].get('first'), 'Different intervention point')
            n = min(1, counts['eligible']) if arm == 'once' else counts['eligible']
            require(n == counts['changed'], 'Wrong intervention count')
            if not n:
                require(r == t['decision'], 'Null intervention changed play')
            else:
                require(m['orders'] != t['decision']['match']['orders'], 'Kept order did not differ')
        else:
            require(not counts['changed'], 'Unplanned intervention')
    if t['repeat']['tally']['changed'] == 1:
        require(t['once'] == t['repeat'], 'One real change should match exactly')


def analyse(rows):
    groups, totals = {}, {}
    for arm in ARMS:
        runs = [r['trials'][arm] for r in rows]
        groups[arm] = [r['match'] for r in runs]
        counts = Counter()
        for r in runs:
            counts.update(r['tally'])
        totals[arm] = dict(**summary(groups[arm]), totals=counts,
                           opportunities=sum('first' in r for r in runs),
                           changes=sum(r['tally']['changed'] > 0 for r in runs))
    delta = {k: compare(groups['decision'], v)[0] for k, v in groups.items() if k != 'decision'}
    return dict(teams=totals, fromCorrected=delta)


def report_check(rows):
    """Verify the recorded input at the first legal continuation and both causal traces."""
    seen=Counter()
    ticks=Counter()
    examples=[]
    just_arrived=[]
    for row,entry in zip(rows,get(REPORT/'opportunities.json'),strict=True):
        require(all(row[k]==entry[k]for k in ('id','seed','seat','rival')), 'Observation order')
        trial=row['trials']
        first=trial['decision'].get('first')
        if not first:
            require('view' not in entry and 'detail' not in entry,'Opportunity without decision')
            continue
        v=entry['view']
        require(all(v[k]==first[k]for k in ('tick','slot','from','duty')) and
                v['tactical'][v['request']]=='continue' and v['from']!='continue' and
                len(v['dispatch'])==len(v['details'])==len(first['tasks'])==1 and
                len(v['input'])==len(v['output'])==16 and
                len(v['tactical'])==len(v['logits']) and math.isclose(
                    max(v['logits'])-v['logits'][v['request']],v['lead'],abs_tol=2e-8),
                'Incorrect first choice')
        u=v['details'][0]
        require(math.isclose(math.dist(u['position'],u['old']),u['distance'],abs_tol=2e-8)
                and math.isclose(math.dist(u['old'],u['new']),u['change'],abs_tol=2e-8)
                and 0<u['lastAssigned']<v['tick'], 'Invalid prior movement')
        # Mission.prepare refreshes formation centroids before the review.
        # The original offline tracker used the previous completed tick.
        if u['distance']<=12:
            just_arrived.append((entry['seed'],entry['seat'],v['tick'],u['id']))
        points=lambda name: trial[name]['match']['base']['score']
        signal=v['dispatch'][0]
        seen[signal,points('repeat')-points('decision')]+=1
        ticks[v['tick']]+=1
        is_detail=entry['seat']==1 and entry['seed'] in (36004003,36004006)
        require(is_detail==('detail' in entry)==('features' in v),'Missing detailed case')
        if not is_detail:
            continue
        d=entry['detail']
        require(first['tick']==d['firstOwn']<d['firstRival'] and
                d['firstRival']%100==20,'Unordered response')
        for final,name in zip(d['final'],('decision','once'),strict=True):
            base=trial[name]['match']['base']
            for k,value in base.items():
                require((isinstance(value,float) and math.isclose(value,final[k],abs_tol=6e-9))
                        or value==final[k], 'Wrong terminal result')
        for k,frame in d['differences'].items():
            if frame:
                require(frame['t']==frame['current']['t']==frame['kept']['t']>=first['tick']
                        and frame['current'][k]!=frame['kept'][k], 'Bad first difference')
        examples.append((entry['seed'],d['firstRival'],signal))
    require(seen==Counter({('pressure',1):10,('pressure',-1):3,('pressure',0):57,
                           ('losses',1):3,('losses',-1):5,('losses',0):73})
            and ticks[720]==109 and examples==[(36004003,820,'pressure'),(36004006,1020,'losses')],
            'Exploratory signal changed')
    require(just_arrived==[(36004031,0,620,'bell_s2')], 'Different same-review arrival')
    print('First opportunity',seen,'arrived at review',just_arrived)


def run(folder=None, workers=2):
    trials, copies, pins = historical()
    verify = partial(check, expected=copies, other=pins[1])
    if folder:
        a, b = (model(folder, arm, 40) for arm in ARMS[:2])
        require([checksum(a), checksum(b)] == pins, 'Models changed')
        local = folder / 'step40' / 'follow'
        collect(local, trials, a, workers, 'timing-follow-worker', verify, (str(b),))
        rows = list(read(local, trials, pins[0], verify))
        parts = [lines(REPORT/f'trials-{i//64+1}.jsonl.gz', rows[i:i+64]) for i in range(0, len(rows), 64)]
        seal(REPORT/'games.json', parts)
        seal(REPORT/'result.json', analyse(rows))
    games = unpack(REPORT, get(REPORT/'games.json'))
    for job, row in zip(trials, games, strict=True):
        verify(job, row, pins[0])
    if not folder or (REPORT/'opportunities.json').is_file():
        report_check(games)
    result = analyse(games)
    require(result == get(REPORT/'result.json'), 'Four Bells totals differ')
    for name, item in result['teams'].items():
        print(name, item['wdl'], item['orders'], item['totals']['interrupted'], item['changes'])


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--run', type=Path)
    ap.add_argument('--workers', type=int, default=2)
    args = ap.parse_args()
    run(args.run, args.workers)
