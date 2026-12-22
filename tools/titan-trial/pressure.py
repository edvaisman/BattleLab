"""Switch just one decision at every missed press on Team 2's development starts."""
import argparse
from pathlib import Path
import json
from subprocess import Popen, PIPE
from collections import Counter
from curriculum import BASE, check, schedule, save, result


def cases():
    data=(BASE/'curriculum.jsonl').read_text().splitlines()
    for (job,ref),text in zip(schedule(),data,strict=True):
        if job['candidate']!='clean05' or job['seat0']==job['seat1']:
            continue
        row=json.loads(text)
        check(job,ref,row)
        yield dict(job=job,expected=row)


def score(win,seat):
    return .5 if win==2 else int(win==seat)


def category(arc):
    if arc['transfers']:
        return 'insteadOfTransfer'
    if arc['natural']=='protect' and arc['focus']==arc['newFocus']:
        return 'sameSector'
    return 'other'


def audit(case,row):
    game=case['expected']
    seat=game['rewardSeat']
    t=game['telemetry'][f'seat{seat}']
    arcs=row['arcs']
    if (case['job']!=row['job'] or row['base']!=game['digest'] or row['original']!=game['winner']
        or t['pressChosen'] or t['pressAvail']!=len(arcs)):
        raise ValueError('Different intervention path')
    last=0
    for a in arcs:
        if (a['tick']<=last or a['tick']%100!=20 or a['ticks']<a['tick'] or game['ticks']<a['tick']
            or a['gap']<0 or a['winner'] not in [0,1,2] or a['natural']=='press'
            or any(len(a[k])!=16 for k in ('digest','prefix','inputs')) or not a['reason']
            or a['common']!=min(100,1+min(a['ticks'],game['ticks'])-a['tick'])
            or any(not -1<=a[k]<a['common'] for k in ('firstMove','firstInside'))):
            raise ValueError('Incomplete or out-of-order alternative')
        last=a['tick']


def collect(folder):
    folder.mkdir(exist_ok=True,parents=True)
    with Popen(['node','--import','tsx','tools/titan-trial/pressure-worker.ts'],stdin=PIPE,stdout=PIPE,text=True) as p:
        try:
            for i,case in enumerate(cases()):
                path=folder/f'{i:02d}.json'
                if path.exists():
                    audit(case,json.loads(path.read_bytes()))
                    continue
                p.stdin.write(json.dumps(case)+'\n')
                p.stdin.flush()
                data=p.stdout.readline()
                row=json.loads(data)
                audit(case,row)
                save(path,data)
                print(i,case['job']['board'],len(row['arcs']),'switches',flush=True)
        finally:
            p.stdin.close()
        if p.wait():
            raise ValueError('Simulation failed')
    return ''.join((folder/f'{i:02d}.json').read_text() for i,_ in enumerate(cases()))


def totals(pairs):
    resultCounts=Counter()
    for game,a in pairs:
        s=game['rewardSeat']
        delta=score(a['winner'],s)-result(game)
        resultCounts['better' if delta>0 else 'worse' if delta<0 else 'same']+=1
        resultCounts['points']+=delta
        resultCounts['decisions']+=1
        resultCounts['work']+=a['changedWork']
        resultCounts['motion']+=a['firstMove']>=0
        resultCounts['inside']+=a['firstInside']>=0
        resultCounts['losses']+=a['casualties'][s]-game['casualties'][s]
        for k in ('ownNext','enemyNext','ownSecond'):
            resultCounts[k+'Available']+=a[k] is not None
            resultCounts[k+'Orders']+=bool(a[k] and a[k]['orders'])
    return dict(resultCounts)


def report(rows):
    paired=[]
    games=Counter()
    for case,row in zip(cases(),rows,strict=True):
        audit(case,row)
        g=case['expected']
        values=[(g,a) for a in row['arcs']]
        stat=totals(values)
        gains=stat.get('better',0)>0
        harm=stat.get('worse',0)>0
        games['both' if gains and harm else 'helpOnly' if gains else 'hurtOnly' if harm else 'neither']+=1
        paired.append(values)
    allRows=[p for group in paired for p in group]
    if len(paired)!=42 or len(allRows)!=488:
        raise ValueError('Unexpected game count')
    return dict(overall=totals(allRows),effectsPerGame=dict(games),
                first=totals([p[0] for p in paired if p]),
                byAction={k:totals([(g,a) for g,a in allRows if category(a)==k])
                          for k in sorted({category(a) for g,a in allRows})},
                byField={b:totals([p for p in allRows if p[0]['board']==b])
                         for b in sorted({g['board'] for g,a in allRows})})


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run',type=Path)
    args=parser.parse_args()
    archive=BASE/'pressure.jsonl'
    stats=BASE/'pressure.json'
    data=collect(args.run) if args.run else archive.read_text()
    summary=report([json.loads(s) for s in data.splitlines()])
    if args.run:
        save(archive,data)
        save(stats,json.dumps(summary,indent=2)+'\n')
    if json.loads(stats.read_bytes())!=summary:
        raise ValueError('Changed summary')
    print(summary['overall'],summary['first'],summary['effectsPerGame'])
