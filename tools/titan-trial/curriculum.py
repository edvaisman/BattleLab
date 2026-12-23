"""Paired audit of Team 2's three development starts. No fresh-seed claim."""
from collections import Counter
from pathlib import Path
from subprocess import Popen, PIPE
from argparse import ArgumentParser
import json

from series import BASE, load

TEAMS=('clean05','clean00','clean10','released')
OPP=('fair','daring-v1','disciplined-v1','balanced-v1','economical-v1','maneuvering-v1','neural-v2')
FIELDS=('neon_north_market_peer_40v40','neon_salt_plain_standard','v3_banner_250')
MOVES=('reserve','return','active','same')


def schedule():
    source=load('curriculum')
    for team in TEAMS:
        cases=[dict(board=b,seed=19_350_000+i,seat0='titan',seat1='titan',rewardSeat=0)
               for i,b in enumerate(FIELDS)]
        for rival in OPP:
            for i,b in enumerate(FIELDS):
                for a,c,s in [('titan',rival,0),(rival,'titan',1)]:
                    cases.append(dict(board=b,seed=19_350_000+i,seat0=a,seat1=c,rewardSeat=s))
        for job,row in zip(cases,source,strict=True):
            if any(row[k]!=v for k,v in job.items()):
                raise ValueError('Unexpected submitted schedule')
            yield dict(**job,candidate=team),row if team=='clean05' else None


def check(job,ref,row):
    if any(row[k]!=v for k,v in job.items()) or row['commandRules']!='profiles-v8' or row['engine']!='command-v1':
        raise ValueError('Different setup')
    if row['winner'] not in (0,1,2) or row['ticks']<20 or not row['reason'] or len(row['digest'])!=16:
        raise ValueError('Incomplete game')
    if ref:
        differences=[k for k in ref if k not in ('outcome','ctrlMargin','survMargin','reward') and ref[k]!=row[k]]
        if differences:
            raise ValueError(f'Did not reproduce {job}: {differences}')
    for s in range(2):
        t=row['telemetry'][f'seat{s}']
        if t['decisions']!=sum(t['directiveCounts'].values()) or t['decisions']!=t['decisionsMulti']:
            raise ValueError('Missing decisions')
        for action in ('press','protect'):
            if (t[action+'Chosen']!=t['directiveCounts'].get(action,0) or
                t[action+'Avail']!=t['availCounts'].get(action,0)):
                raise ValueError('Incorrect option counts')
        moves=row['moves'][s]
        if set(moves)!=set(MOVES):
            raise ValueError('Missing moves')
        for key,union in [('offered','transferAvail'),('chosen','transferChosen')]:
            counts=[m[key] for m in moves.values()]
            if not (max(counts)<=t[union]<=sum(counts)<=4*t['decisions']):
                raise ValueError('Inconsistent transfer counts')
        if any(not (0<=m['chosen']<=m['offered'] and m['chosen']<=m['units']) for m in moves.values()):
            raise ValueError('Bad transfer opportunities')
    if row['telemetry'][f"seat{row['rewardSeat']}"]['decisions']<1:
        raise ValueError('Missing General')


def result(r):
    return .5 if r['winner']==2 else int(r['winner']==r['rewardSeat'])


def table(rows,baseline):
    pairs=list(zip(rows,baseline,strict=True))
    for x,y in pairs:
        if any(x[k]!=y[k] for k in ('board','seed','seat0','seat1','rewardSeat')):
            raise ValueError('Different opponents or starts')
    totals=Counter()
    moves={k:Counter() for k in MOVES}
    for r in rows:
        seat=r['rewardSeat']
        tel=r['telemetry'][f'seat{seat}']
        totals.update({k:v for k,v in tel.items() if isinstance(v,int)})
        for key in MOVES:
            moves[key].update(r['moves'][seat][key])
    return dict(games=len(rows),wins=sum(result(r)==1 for r in rows),draws=sum(result(r)==.5 for r in rows),
                seatWins=[sum(result(r)==1 for r in rows if r['rewardSeat']==s) for s in (0,1)],
                gained=sum(result(a)>result(b) for a,b in pairs),lost=sum(result(a)<result(b) for a,b in pairs),
                changedGeneral=sum(a['plans'][a['rewardSeat']]!=b['plans'][b['rewardSeat']] for a,b in pairs),
                changedWork=sum(a['orders'][a['rewardSeat']]!=b['orders'][b['rewardSeat']] for a,b in pairs),
                telemetry=dict(totals),moves={k:dict(v) for k,v in moves.items()})


def report(rows):
    for (job,ref),row in zip(schedule(),rows,strict=True):
        check(job,ref,row)
    groups={t:[r for r in rows if r['candidate']==t and r['seat0']!=r['seat1']] for t in TEAMS}
    def partial(team,condition):
        return table(*[[r for r in groups[t] if condition(r)] for t in [team,'clean00']])
    for r in groups['released']:
        if 'neural-v2' in (r['seat0'],r['seat1']):
            pair=next(x for x in groups['released'] if x['board']==r['board'] and x['seat1']==r['seat0'] and
                      x['seat0']==r['seat1'])
            if pair['digest']!=r['digest'] or result(pair)+result(r)!=1:
                raise ValueError('Released mirror changed when swapping which side is scored')
    return {t:dict(overall=table(g,groups['clean00']),
                   fields={f:partial(t,lambda r:r['board']==f) for f in FIELDS},
                   opponents={o:partial(t,lambda r:o in (r['seat0'],r['seat1']))['wins'] for o in OPP})
            for t,g in groups.items()}


def save(path,content):
    if path.exists() and path.read_text()!=content:
        raise ValueError('Refusing to replace '+str(path))
    tmp=path.with_suffix('.pending')
    tmp.write_text(content)
    tmp.replace(path)


def collect(folder):
    folder.mkdir(exist_ok=True,parents=True)
    with Popen(['node','--import','tsx','tools/titan-trial/curriculum-worker.ts'],stdin=PIPE,stdout=PIPE,text=True) as p:
        try:
            for i,(job,ref) in enumerate(schedule()):
                path=folder/f'{i:03d}.json'
                if path.exists():
                    check(job,ref,json.loads(path.read_bytes()))
                    continue
                p.stdin.write(json.dumps(job)+'\n')
                p.stdin.flush()
                text=p.stdout.readline()
                game=json.loads(text)
                check(job,ref,game)
                save(path,text)
                print(i,job['candidate'],job['board'],game['winner'],game['moves'][job['rewardSeat']]['active'],flush=True)
        finally:
            p.stdin.close()
        if p.wait():
            raise ValueError('Worker failed')
    return ''.join((folder/f'{i:03d}.json').read_text() for i,_ in enumerate(schedule()))


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--run',type=Path)
    args=parser.parse_args()
    archive=BASE/'curriculum.jsonl'
    results=BASE/'curriculum.json'
    data=collect(args.run) if args.run else archive.read_text()
    stats=report([json.loads(x) for x in data.splitlines()])
    if args.run:
        save(archive,data)
        save(results,json.dumps(stats,indent=2)+'\n')
    if stats!=json.loads(results.read_bytes()):
        raise ValueError('Changed clean curriculum data')
    for team,x in stats.items():
        print(team,x['overall'])
