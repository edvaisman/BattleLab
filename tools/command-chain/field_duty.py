"""Measure real General opportunities and one legal change of duty per battle."""
from argparse import ArgumentParser
from collections import Counter
import json
from pathlib import Path
from statistics import mean

from field_credit import (PIN, RELEASED, TEST, DISTRICT, RIDGE, VALLEY, FIELD, collect, read,
                          checksum, outcome)
from field_archive import PROOF, lines, save
from field_verify import require, get, unpack

TARGET = PROOF / 'duty'


def schedule():
    for k, (board, rival, pairs) in enumerate(
        [(b, o, 24) for b, o, _ in TEST] +
        [(DISTRICT, 'fair', 8), (RIDGE, 'daring-v1', 6), (VALLEY, 'balanced-v1', 6)]
    ):
        for i in range(pairs):
            for side in (0, 1):
                yield dict(id=board, rival=rival, seat=side, seed=35_000_000 + 1000*k + i)


def check(job, row, pin):
    require(pin == row['weights'] == PIN and all(row[k] == v for k, v in job.items()), 'Wrong contestant')
    require(row['field'] == ('profiles-v8' if job['id'] in FIELD else 'original') and
            bool(row.get('common')) == (job['id'] == DISTRICT), 'Wrong engine or opening')
    outcome(job, row['base'])
    for period in ('first', 'later'):
        n = row[period]
        require(n['reviews'] >= n['multi'] >= n['offersPress'] >= n['offersBoth']
                >= n['pairPress']+n['pairProtect'] >= 0, 'Invalid availability')
        require(n['pairPress'] <= n['chosenPress'] <= n['offersPress']
                and n['pairProtect'] <= n['chosenProtect'], 'Impossible choice')
    e = row.get('event')
    require(bool(e) == bool(row['later']['pairPress']+row['later']['pairProtect']), 'Missing comparison')
    if e:
        p, q, response = row['press'], row['protect'], row['response']
        require(row['originalRepeated'] and e['tick'] >= 120 and e['tick'] % 100 == 20 and
                e['focus'] >= 0 and e['gap'] >= 0 and {e['chosen'], e['other']} == {'press','protect'}
                and len(e['input']) == len(row['prefix']) == 16, 'Wrong intervention')
        require(p['other'] == q['other'] and p['units'] == q['units'] and p['forward'] == q['forward']
                and row['base'] == row[e['chosen']]['end'], 'Roster, unrelated work or baseline changed')
        require((p['orders'] != q['orders']) == row['changed'] and
                0 < response['commonTicks'] <= 100 and
                all(-1 <= response[k] < response['commonTicks'] for k in ('firstMove','firstInside')),
                'Invalid work or time')
        for arm in p, q:
            outcome(job, arm['end'])
            require(arm['choices'] == len(arm.get('local', {}).get('menu', [1])) and
                    all(o['j'] in arm['units'] for o in arm['orders']), 'Invalid delegation')


def count(rows):
    values = [r for r in rows if r['event']]
    pairs = [(r['press'], r['protect']) for r in values]
    responses = [r['response'] for r in values]
    changes = [p['end']['score']-q['end']['score'] for p,q in pairs]
    preferred = [r[r['event']['other']]['end']['score']-r['base']['score'] for r in values]
    probes = [arm['local'] for pair in pairs for arm in pair if 'local' in arm]
    def totals(key):
        s = Counter()
        for r in rows:
            s.update(r[key])
        return dict(s)
    def compare(xs):
        return dict(gains=sum(x > 0 for x in xs), losses=sum(x < 0 for x in xs),
                    same=xs.count(0), score_change=mean(xs) if xs else None)
    return dict(starts=len(rows), eligible=len(values), original_only=len(rows)-len(values),
                opening=totals('first'), later=totals('later'),
                original_press=sum(r['event']['chosen']=='press' for r in values),
                changed_orders=sum(r['changed'] for r in values),
                changed_tactic=sum(p['tactic'] != q['tactic'] for p, q in pairs),
                changed_motion=sum(r['firstMove']>=0 for r in responses),
                changed_inside=sum(r['firstInside']>=0 for r in responses),
                farther_forward=sum(r['forwardDelta']>.01 for r in responses),
                farther_back=sum(r['forwardDelta']<-.01 for r in responses),
                average_forward_metres=mean(r['forwardDelta'] for r in responses) if responses else None,
                common_moment_truncated=sum(r['commonTicks']<100 for r in responses),
                same_menu_probes=len(probes),
                same_menu_score_changed=sum(o['changedScores'] for o in probes),
                same_menu_choice_changed=sum(o['changedRank'] for o in probes),
                press_over_protect=compare(changes), override_original=compare(preferred),
                control_seconds_delta=sum(p['end']['margin']-q['end']['margin'] for p,q in pairs)/20,
                losses_delta=sum(r['press']['end']['losses'][r['seat']]-
                                 r['protect']['end']['losses'][r['seat']] for r in values))


def report(rows):
    for job, row in zip(schedule(), rows, strict=True):
        check(job, row, PIN)
    for a,b in zip(rows[::2],rows[1::2],strict=True):
        if a['rival']=='neural-v2':
            require(a['base']['digest']==b['base']['digest'] and a['base']['score']+b['base']['score']==1,
                    'Unmodified neural mirror changed')
    return dict(total=count(rows),
                matchups={f'{b}/{o}':count([r for r in rows if r['id']==b and r['rival']==o])
                          for b,o in sorted({(r['id'],r['rival']) for r in rows})})


if __name__=='__main__':
    p=ArgumentParser(description=__doc__)
    p.add_argument('--run',type=Path,help='New or resumable directory. Omit to verify the checked-in results.')
    p.add_argument('--workers',type=int,default=2)
    args=p.parse_args()
    require(checksum(RELEASED)==PIN,'Wrong release')
    if args.run:
        jobs=list(schedule())
        collect(args.run,jobs,RELEASED,args.workers,script='field-duty-worker',check=check)
        rows=list(read(args.run,jobs,PIN,check))
        data=report(rows)
        files=[lines(TARGET / 'games.jsonl.gz',rows)]
        save(TARGET / 'report.json',(json.dumps(dict(files=files,**data),indent=2)+'\n').encode())
    proof=get(TARGET/'report.json')
    data=report(unpack(TARGET,proof.pop('files')))
    require(data==proof,'Results changed')
    print(data['total'])
    for name,row in data['matchups'].items():
        print(name,row['eligible'],row['press_over_protect'])
