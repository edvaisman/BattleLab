"""Count same-tick arrivals without changing the historical comparisons."""
import argparse
from collections import Counter
from functools import partial
from hashlib import sha256
from pathlib import Path

from field_archive import PROOF
from field_compare import seal
from field_credit import PIN, RELEASED, collect, encode, read
from field_verify import get, require, unpack
from neon_timing import jobs, TARGET, TEAMS
from timing_follow import ARMS, REPORT


def schedule():
    files=get(TARGET/'results.json')['files']
    fixtures=list(jobs())
    for team in TEAMS:
        rows=unpack(TARGET,[files[team]])
        for index,(job,ref) in enumerate(zip(fixtures,rows,strict=True)):
            yield dict(**job,label=team,index=index),ref
    for index,row in enumerate(unpack(REPORT,get(REPORT/'games.json'))):
        for label in ARMS:
            yield dict(**{k:row[k] for k in ('seed','seat','id','rival')},label=label,index=index),row['trials'][label]


def verify(job,row,pin,refs):
    expected=refs[job['label'],job['index']]
    require(pin==PIN and row['result']==expected and row['label']==job['label']
            and row['index']==job['index'],f'Historical mismatch {job}')
    check_events(job,expected,row['events'])


def check_events(job,actual,events):
    timing=job['label'] in ARMS
    turn=(actual['match'] if timing else actual)['base']['ticks']
    seen=set()
    for e in events:
        t=e['tick']
        key=t,e['unit']
        require(t<=turn and t%100==20 and 0<=e['distance']<=12 and key not in seen,
                'Invalid arrival before replacement')
        seen.add(key)
        if e['decision']=='replaced':
            if timing:
                require(any((x['tick'],x['unit'])==key for x in actual['trace']), 'Not a counted interruption')
        else:
            require(e['decision']=='kept' and job['label'] in ('once','repeat')
                    and actual['tally']['changed']>0, 'Not a retained order')


def report(cases,observations):
    counters={}
    h=sha256()
    for (job,ref),data in zip(cases,observations,strict=True):
        events=data['events']
        name=job['label']
        require((data['label'],data['index'])==(name,job['index']), 'Wrong checkpoint or scenario')
        h.update((encode([job,ref,events])+'\n').encode())
        check_events(job,ref,events)
        if name in TEAMS:
            block='mixed' if job['index']>=72 else 'fast'
            arrived,ended='reached','superseded'
        else:
            block='bells'
            arrived,ended='arrivedLater','interrupted'
        count=counters.setdefault(block+'-'+name, Counter())
        n=sum(e['decision']=='replaced' for e in events)
        require(n<=ref['tally'][ended], 'More corrections than recorded interruptions')
        count.update(games=1,corrected=n,sameTickButKept=len(events)-n,
                     arrivals=ref['tally'][arrived]+n,interrupted=ref['tally'][ended]-n)
        if name=='released' and block=='mixed':
            updates=get(TARGET/'updates.json')[job['index']-72]['updates']
            previous={(u['tick'],u['unit']):u for u in updates if u['remaining']<=12}
            require(len(events)==len(previous) and all(abs(previous[e['tick'],e['unit']]['remaining']
                     -e['distance']) < 1e-6 for e in events), 'Independent tracker mismatch')
    return dict(results=counters,sha256=h.hexdigest(),exceptions=[
            r for r in observations if r['events']])


def corrected_work():
    """Relate the times to the 20 choices while keeping the original ledgers intact."""
    trace = get(TARGET/'updates.json')
    adjusted = [row for game in trace for row in game['updates'] if row['remaining'] > 12]
    counts = {k: sum(bool(row[k]) for row in adjusted) for k in ('inside', 'progress', 'sameGoal', 'reversal')}
    counts['replaced'] = len(adjusted)
    seen = Counter()
    for i, game in enumerate(trace):
        record = get(TARGET/f'continue-{i}.json')
        require(all(record[k] == game[k] for k in ('id', 'seed', 'seat')), 'Wrong mixed start')
        for r in record['forked']:
            targets = r['fork']['earlier']
            unfinished = {t['id'] for t in targets if t['distance'] > 12}
            require(unfinished, 'Choice no longer eligible')
            seen.update(choices=1, unfinished=len(unfinished), alreadyThere=len(targets)-len(unfinished))
            last = r['windows'][-1]
            for arm in ('stock', 'keep'):
                for m in last[arm]['squad']:
                    if m['unit'] not in unfinished:
                        require(m['arrived'] == 0, 'Missed arrival')
                        continue
                    when, until = m['arrived'], m['nextOrder']
                    if 0 <= when < m['valid']:
                        seen[arm+'Reached'] += 1
                        if until < 0 or when < until:
                            seen[arm+'BeforeNext'] += 1
    return dict(**counts, **seen)


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--run',type=Path)
    ap.add_argument('--workers',type=int,default=2)
    cfg=ap.parse_args()
    cases=list(schedule())
    require(len(cases)==1272, 'Missing study')
    jobs0=[j for j,r in cases]
    dest=PROOF/'timing'/'arrival.json'
    if cfg.run:
        check=partial(verify,refs={(j['label'],j['index']):r for j,r in cases})
        collect(cfg.run,jobs0,RELEASED,cfg.workers,script='arrival-worker',check=check)
        records=[{k:r[k] for k in ('label','index','events')} for r in read(cfg.run,jobs0,PIN,check)]
        seal(dest,report(cases,records))
    result=get(dest)
    exceptional={(r['label'],r['index']):r['events'] for r in result['exceptions']}
    observations=[dict(label=j['label'],index=j['index'],events=exceptional.get((
                  j['label'],j['index']),[])) for j in jobs0]
    require(report(cases,observations)==result,'Different arrival report')
    work = corrected_work()
    require(work['replaced'] == result['results']['mixed-released']['interrupted'],
            'Wrong corrected work count')
    print('Mixed and single interventions', work)
    for k,group in result['results'].items():
        print(k,dict(group))
