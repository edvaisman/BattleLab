"""Replay the Team 6 caps, finish the games, then compare carrying and clearing state."""
import argparse
from collections import Counter
import json
from pathlib import Path
from subprocess import PIPE,Popen

ROOT=Path('benchmarks/v3/titan-trial/scale')
FAST=('neon_salt_plain_standard','v3_court','neon_long_orchard_clearing','neon_north_market_peer_40v40')
MIXED=('v3_contested_ridge','v4_wooded_valley')
NAMES={'small':'small_46k_eqdata','medium':'medium_233k_eqdata',
       'large':'large_1071k_eqdata','smallTime':'small_46k_eqcompute','mediumTime':'medium_233k_eqcompute'}
PRIMARY=('small','medium','large')
FILES=json.loads((ROOT/'files.json').read_bytes())


def jobs():
    for v8,boards in ((False,FAST),(True,MIXED)):
        for i,board in enumerate(boards):
            for s in (0,1):
                yield dict(id=board,seed=19_370_000+10*v8+i,seat=s,
                           rival='balanced-v1' if v8 else 'command-rules',cap=400 if v8 else 3500)


def fixtures():
    claims=json.loads((ROOT/'prefixes.json').read_bytes())
    if set(claims)!=(set(NAMES.values())-{NAMES['mediumTime']}):
        raise ValueError('Unexpected model list')
    for name,key in NAMES.items():
        if key in claims and len(claims[key])!=(12 if name in PRIMARY else 8):
            raise ValueError('Missing submitted games')
    for reset in (False,True):
        for i,start in enumerate(jobs()):
            for name in (*NAMES,'released'):
                if name=='released' and reset:
                    continue
                claim=None
                if not reset and name in NAMES:
                    rows=claims.get(NAMES[name],[])
                    if i<len(rows):
                        claim=rows[i]
                yield dict(**start,model=name,reset=reset),claim


def check(job,row,claim=None):
    prefix=row['prefix']
    if any(row[k]!=v for k,v in job.items()) or row['rules']!=('profiles-v8' if job['id']in MIXED else 'none'):
        raise ValueError('Different setup')
    if (row['winner'] not in (0,1,2) or not row['reason'] or row['ticks']<20 or
        any(len(row[k])!=16 for k in ('opening','choices','work','digest')) or
        min(row['counts'].values())<0 or prefix['ticks']!=min(job['cap'],row['ticks']) or
        (prefix['winner']==-1)!=(prefix['ticks']<row['ticks']) or
        (prefix['winner']!=-1 and any(row[k]!=v for k,v in prefix.items()))):
        raise ValueError('Partial game or inconsistent endpoint')
    if job['model']!='released' and row['pin']!='scale-'+FILES[job['model']]['hash']+('-reset' if job['reset'] else ''):
        raise ValueError('Checkpoint changed')
    if claim:
        baseline=dict(mapId=job['id'],seed=job['seed'],candSeat=job['seat'],rules=row['rules'],
                      isV8=job['id']in MIXED,**{k:v for k,v in prefix.items() if k!='points'})
        diff={k:(v,claim[k])for k,v in baseline.items() if v!=claim[k]}
        if diff:
            raise ValueError(f'{job} different prefix {diff}')


def save(path,data):
    if path.exists() and path.read_text()!=data:
        raise ValueError('Refusing to replace different output '+str(path))
    temp=path.with_suffix('.pending')
    temp.write_text(data)
    temp.replace(path)


def collect(schedule,directory):
    directory.mkdir(exist_ok=True,parents=True)
    with Popen(['node','--import','tsx','tools/titan-trial/scale/worker.ts'],stdin=PIPE,stdout=PIPE,text=True) as p:
        try:
            for i,(job,source) in enumerate(schedule):
                path=directory/f'{i:04d}.json'
                if path.exists():
                    check(job,json.loads(path.read_bytes()),source)
                    continue
                p.stdin.write(json.dumps(job)+'\n')
                p.stdin.flush()
                text=p.stdout.readline()
                row=json.loads(text)
                check(job,row,source)
                save(path,text)
                print(i,job['model'],job['id'],job['seat'],row['prefix']['winner'],row['winner'],flush=True)
        finally:
            p.stdin.close()
        if p.wait():
            raise ValueError('Worker failed')
    return ''.join((directory/f'{i:04d}.json').read_text() for i in range(len(schedule)))


def score(row):
    return .5 if row['winner']==2 else int(row['winner']==row['seat'])


def summarize(rows):
    values=[score(a) for a in rows]
    counts=Counter()
    for a in rows:
        counts.update(a['counts'])
    return dict(games=len(rows),wdl=[values.count(x) for x in (1,.5,0)],score=sum(values)/len(rows),
                losses=sum(r['candCasualties']for r in rows),**dict(counts))


def compare(old,new,opening=False):
    changes=[]
    for a,b in zip(old,new,strict=True):
        if any(a[k]!=b[k]for k in ('id','seat','rival','rules','seed')):
            raise ValueError('Different worlds')
        if opening and a['opening']!=b['opening']:
            raise ValueError('Memory treatment had a different opening')
        changes.append(score(b)-score(a))
    return dict(gained=sum(x>0 for x in changes),lost=sum(x<0 for x in changes),
                work=sum(a['work']!=b['work'] for a,b in zip(old,new)),
                changedDecisions=sum(a['choices']!=b['choices'] for a,b in zip(old,new)))


def report(rows):
    clipped=[]
    verified=0
    for (job,claim),row in zip(fixtures(),rows,strict=True):
        check(job,row,claim)
        if claim:
            verified+=1
            if row['prefix']['winner']==-1:
                clipped.append(row)
    if verified!=44 or len(clipped)!=20:
        raise ValueError('Unexpected prefix count')
    out={'verified':verified,'unfinished':summarize(clipped)}
    for category,fields in [('fast',FAST),('mixed',MIXED)]:
        table={}
        for name in ('released',*NAMES):
            pair=[[r for r in rows if r['model']==name and r['reset']==reset and r['id'] in fields]
                  for reset in (False,True)]
            table[name]=dict(normal=summarize(pair[0]))
            if name!='released':
                table[name].update(reset=summarize(pair[1]),memoryEffect=compare(pair[1],pair[0],True))
        out[category]=table
    return out


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--run',type=Path)
    args=p.parse_args()
    games=ROOT/'games.jsonl'
    table=ROOT/'endings.json'
    data=collect(list(fixtures()),args.run) if args.run else games.read_text()
    result=report([json.loads(line)for line in data.splitlines()])
    if args.run:
        save(games,data)
        save(table,json.dumps(result,indent=2)+'\n')
    if result!=json.loads(table.read_bytes()):
        raise ValueError('Changed report')
    print(result['verified'],result['unfinished'])
    for phase in ('fast','mixed'):
        print(phase,{k:v['normal']['wdl']for k,v in result[phase].items()})
