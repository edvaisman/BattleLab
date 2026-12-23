"""Independent, frozen retest of the Ridge finding. See confirmation/plan.md."""
import argparse
from functools import partial
import json
from pathlib import Path

from field_credit import PIN, RELEASED, RIDGE, VALLEY, DISTRICT, checksum, collect, read
from field_compare import paired, record, verify, interval
from field_archive import PROOF, recover, save, lines
from field_verify import require, get, unpack

FROZEN = 'a1cb4a75a7ea723b7b69d8d0cd7c094bb5e75184ac2554f2ca6960e5fe2c80d8'
TARGET = PROOF / 'confirmation'
SCHEDULE = [(RIDGE, 'daring-v1', 64), (RIDGE, 'disciplined-v1', 32),
            (VALLEY, 'daring-v1', 32), (DISTRICT, 'fair', 64)]
TEAMS = dict(released='released',candidate='learn',once='once')


def schedule(team):
    for j,(board,rival,n) in enumerate(SCHEDULE):
        if j and team=='once':
            break
        for i in range(n):
            for s in (0,1):
                yield dict(id=board, rival=rival, seed=39_000_000+1000*j+i,seat=s)


def pin(team):
    return PIN if team=='released' else FROZEN


def compare(a,b):
    effect,block=paired(a,b)
    return dict(old=record(a),new=record(b),**effect,ci=interval([block]))


def report(data):
    for team,actor in TEAMS.items():
        for job,row in zip(schedule(team),data[team],strict=True):
            verify(job,row,pin(team),actor)
        for a,b in zip(data[team][::2],data[team][1::2],strict=True):
            require(a.get('common')==b.get('common'),'Different initial reserve handoff')
    base,trial,once=data['released'],data['candidate'],data['once']
    require(len(once)==128 and len(base)==len(trial)==384,'Unexpected sizes')
    rows=[]
    j=0
    for board,rival,n in SCHEDULE:
        end=j+n*2
        table=compare(base[j:end],trial[j:end])
        rows.append(dict(board=board,rival=rival,**table))
        j=end
    for a,b in zip(once,trial[:len(once)],strict=True):
        require(a.get('change')==b.get('change'),'Different first disagreement')
    first=compare(base[:len(once)],once)
    return dict(matchups=rows,once=first)


def runner(root,workers):
    require(get(PROOF/'selection.json')['weights']==FROZEN,'Selection changed')
    source=root/'commander.json'
    save(source,recover(PROOF/'round1/head.json'))
    require(checksum(source)==FROZEN,'Wrong commander')
    runs={}
    parts={}
    for team,player in TEAMS.items():
        jobs=list(schedule(team))
        check=partial(verify,player=player)
        folder=root/team
        print(team,len(jobs),flush=True)
        collect(folder,jobs,RELEASED if team=='released' else source,workers,check=check,args=(player,))
        rows=list(read(folder,jobs,pin(team),check))
        runs[team]=rows
        parts[team]=[lines(TARGET/f'{team}.jsonl.gz',rows)]
    result=report(runs)
    save(TARGET/'result.json',(json.dumps(dict(files=parts,**result),indent=2)+'\n').encode())


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--run',type=Path,help='New or resumable directory. Omit to verify the evidence.')
    p.add_argument('--workers',type=int,default=2)
    args=p.parse_args()
    require(checksum(RELEASED)==PIN,'Wrong base')
    if args.run:
        runner(args.run,args.workers)
    evidence=get(TARGET/'result.json')
    parts=evidence.pop('files')
    stats=report({team:unpack(TARGET,files) for team,files in parts.items()})
    require(stats==evidence,'Estimates changed')
    for row in [*stats['matchups'],dict(board=RIDGE,rival='first only',**stats['once'])]:
        print(row['board'],row['rival'],row['old']['wdl'],row['new']['wdl'],row['delta'],row['ci'])
