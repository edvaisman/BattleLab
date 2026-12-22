"""Check every Team 4 result with a frozen General and follow accepted orders."""
import argparse
from collections import Counter
import gzip
from hashlib import sha256
from pathlib import Path
from subprocess import Popen, PIPE
import json

from field_credit import SALT, NORTH, BELLS, RIDGE, VALLEY, PIN, RELEASED, checksum, outcome
from field_archive import PROOF, lines, save
from field_verify import get, require, unpack

TARGET=PROOF/'neon-timing'
TEAMS=('released','legacy','corrected','terminal')
SMALL=(SALT,NORTH,BELLS,'v3_court')
FIELD=(RIDGE,VALLEY,'v4_open_steppe')


def pin(team):
    if team=='released':
        require(checksum(RELEASED)==PIN,'Current pair changed')
        return PIN
    payload=gzip.decompress((TARGET/f'{team}.json.gz').read_bytes())
    require(json.loads(payload)['general']==get(RELEASED)['general'],'Different General')
    return sha256(payload).hexdigest()


def jobs():
    for k,board in enumerate(SMALL):
        for i in range(4):
            for seat in (0,1):
                for rival in ('command-rules','neural-v2'):
                    yield dict(id=board,seed=19_350_100+k*10+i,seat=seat,rival=rival)
        for seat in (0,1):
            yield dict(id=board,seed=19_350_200+k,seat=seat,rival='fair')
    for k,board in enumerate(FIELD):
        for seat in (0,1):
            yield dict(id=board,seed=19_350_300+k,seat=seat,rival='balanced-v1')


def check(team,model,job,expected,actual):
    s=job['seat']
    require(all(job[k]==actual[k] for k in job) and expected['learnerSeat']==s and
            all(job[k]==expected[k] for k in ('id','seed','rival')) and actual['weights']==model and
            actual['team']==team and len(actual['first'])==len(actual['orders'])==16,'Different fixture')
    b=actual['base']
    outcome(job,b)
    stats=dict(commandRules=actual['rules'],winner=b['winner'],reason=b['reason'],won=b['score'],
               ticks=b['ticks'],controlTicks=b.get('points',[0,0]),ownLosses=b['losses'][s],
               enemyLosses=b['losses'][1-s],totalCmdChoices=actual['trials'],tacticCounts=actual['votes'],
               ordersIssued=actual['proposed'],initiativeChoices=actual['trials']-actual['votes'].get('continue',0))
    diff={k:(v,expected[k])for k,v in stats.items()if expected[k]!=v}
    require(not diff,f'Replay differed on {team} {job} {diff}')
    t=actual['tally']
    require(all(isinstance(v,int) and v>=0 for v in t.values()) and
            t['accepted']==t['settled']==t['fromOutside']+t['alreadyClose'] and
            t['fromOutside']==t['reached']+t['interrupted']+t['superseded']+t['unfinished'] and
            0<=t['reachedAndInside']<=min(t['everInside'],t['reached']) and
            max(t['advanced'],t['everInside'])<=t['fromOutside'],'Invalid goal counts')


def run(team,directory,source):
    directory.mkdir(exist_ok=True,parents=True)
    model=pin(team)
    results=[]
    with Popen(['node','--import','tsx','tools/command-chain/neon-timing-worker.ts',team],
               stdin=PIPE,stdout=PIPE,text=True) as runner:
        try:
            for i,(job,expected) in enumerate(zip(jobs(),source,strict=True)):
                path=directory/f'{i:02d}.json'
                if path.exists():
                    row=get(path)
                else:
                    runner.stdin.write(json.dumps(job)+'\n')
                    runner.stdin.flush()
                    row=json.loads(runner.stdout.readline())
                    check(team,model,job,expected,row)
                    save(path,(json.dumps(row,separators=(',',':'))+'\n').encode())
                    print(team,i+1,job['id'],row['base']['winner'],flush=True)
                check(team,model,job,expected,row)
                results.append(row)
        finally:
            runner.stdin.close()
        if runner.wait():
            raise ValueError('Worker exited abnormally')
    return results


def summary(rows,base):
    scores=[r['base']['score']for r in rows]
    diff=[a-b['base']['score']for a,b in zip(scores,base,strict=True)]
    counts=Counter()
    for r in rows:
        counts.update(r['tally'])
    return dict(games=len(rows),wdl=[scores.count(s)for s in (1,.5,0)],score=sum(scores)/len(scores),
                improved=sum(d>0 for d in diff),worse=sum(d<0 for d in diff),
                ordersChanged=sum(r['orders']!=b['orders'] for r,b in zip(rows,base)),
                ownLosses=sum(r['base']['losses'][r['seat']]for r in rows),
                proposed=sum(r['proposed']for r in rows),tally=dict(counts))


def report(allrows,source):
    controls=allrows['released']
    for team in TEAMS:
        model=pin(team)
        for job,claim,row,base in zip(jobs(),source[team],allrows[team],controls,strict=True):
            check(team,model,job,claim,row)
            require(row['first']==base['first'],'Opening General decision changed')
    for row in controls:
        if row['rival']=='neural-v2':
            other=next(x for x in controls if x['id']==row['id'] and x['seed']==row['seed'] and
                       x['rival']==row['rival'] and x['seat']!=row['seat'])
            require(row['base']['digest']==other['base']['digest'] and
                    row['base']['score']+other['base']['score']==1,'Mirror changed')
    out={}
    for k,indices in [('fast',list(range(72))),('mixed',list(range(72,78))),('submittedSubset',[72,75,76])]:
        out[k]={t:summary([r[i]for i in indices],[controls[i]for i in indices])for t,r in allrows.items()}
    return out


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--run',type=Path)
    args=p.parse_args()
    source=get(TARGET/'reported.json')
    if args.run:
        rows={team:run(team,args.run/team,source[team]) for team in TEAMS}
        stats=report(rows,source)
        files={t:lines(TARGET/f'{t}.jsonl.gz',rows[t])for t in TEAMS}
        save(TARGET/'results.json',(json.dumps(dict(files=files,**stats),indent=2)+'\n').encode())
    evidence=get(TARGET/'results.json')
    files=evidence.pop('files')
    actual=report({t:unpack(TARGET,[f])for t,f in files.items()},source)
    require(actual==evidence,'Summary changed')
    for k,v in actual.items():
        print(k,{team:r['wdl']for team,r in v.items()})
