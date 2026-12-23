"""Fresh matched games for the 18 frozen commanders and the deployed team."""
import argparse
from collections import Counter
from functools import partial
from pathlib import Path
from random import Random
from statistics import mean

from field_archive import lines
from field_compare import seal, verify
from field_credit import PIN, RELEASED, checksum, collect, read
from field_verify import get, require, unpack
from .train import BOARDS, RIVALS, ROOT, MODES, SCHEDULES, name_of
from .archive import evidence

TEST=ROOT/'test'
TEAMS=['released']+[name_of(i,s,m) for i in range(3) for s in SCHEDULES for m in MODES]


def games():
    return [dict(id=b,rival=rival,seed=53_060_000+1000*k+j,seat=s)
            for k,b in enumerate(BOARDS) for j in range(40) for rival in RIVALS for s in (0,1)]


def originally_seen(job):
    i=BOARDS.index(job['id'])
    return (job['seat'],job['rival'])==(i%2,RIVALS[i//2])


def check(job,row,pin,name):
    verify(job,dict(**row,player=name),pin,name)
    require(row['team']==name and row['transfers']>=0 and row['reviews']>0
            and row['reserve']>=0 and row['opponentOrders']>=0 and len(row['reply'])==16,
            'Invalid result')
    counts=Counter()
    for key,n in row['byDuty'].items():
        counts[key.split('/')[1]]+=n
    require(counts==row['tactics'],'Invalid commander choice count')


def controls(groups):
    require(list(groups)==TEAMS,'Missing team')
    baseline=groups['released']
    for name,rows in groups.items():
        for i,(job,row,original)in enumerate(zip(games(),rows,baseline,strict=True)):
            require(row['team']==name and all(row[k]==v for k,v in job.items())
                    and row['first']==original['first'], 'Wrong opening')
            if name=='released' and job['rival']=='neural-v2' and i%2:
                last=rows[i-1]
                require(row['base']['score']+last['base']['score']==1 and
                        row['base']['digest']==last['base']['digest'] and
                        row['reply']==last['orders'] and row['orders']==last['reply'],
                        'Identical policies failed to mirror')
            if row['orders']==original['orders'] and row['reply']==original['reply']:
                require(all(original['base'][k]==v for k,v in row['base'].items() if k!='digest'),
                        'Different ending with the same accepted work')


def summary(rows):
    pts=[r['base']['score']for r in rows]
    return dict(games=len(rows),wdl=[pts.count(x) for x in (1,.5,0)],points=sum(pts),
                meanScore=mean(pts),orders=sum(r['accepted']for r in rows),
                losses=sum(r['base']['losses'][r['seat']] for r in rows),
                durationSeconds=mean(r['base']['ticks'] for r in rows)/20,
                reasons=Counter(r['base']['reason'] for r in rows))


def paired(left,right):
    pairs=list(zip(left,right,strict=True))
    for a,b in pairs:
        require(all(a[k]==b[k]for k in ('id','seed','seat','rival','first')),'Pairs differ')
    effects=[b['base']['score']-a['base']['score'] for a,b in pairs]
    return dict(n=len(pairs),points=sum(effects),mean=mean(effects),
                gain=sum(x>0 for x in effects),loss=sum(x<0 for x in effects),same=effects.count(0),
                changedOrders=sum(a['orders']!=b['orders'] for a,b in pairs),
                changedReply=sum(a['reply']!=b['reply'] for a,b in pairs),
                orders=sum(b['accepted']-a['accepted'] for a,b in pairs),
                losses=sum(b['base']['losses'][a['seat']]-a['base']['losses'][a['seat']] for a,b in pairs),
                seconds=mean((b['base']['ticks']-a['base']['ticks'])/20 for a,b in pairs))


def split_effect(left,right):
    result=dict(all=paired(left,right))
    for seen,key,n in [(True,'seen',160),(False,'excluded',480)]:
        parts=[[r for r in rows if originally_seen(r)==seen]for rows in (left,right)]
        require(len(parts[0])==n, 'Wrong set of seat and rival combinations')
        result[key]=paired(*parts)
    return result


def argument(groups,mode):
    return [(groups[name_of(i,'fixed',mode)],groups[name_of(i,'balanced',mode)])
            for i in range(3)]


def percentile(groups):
    pairs=argument(groups,'decision')
    fixtures=games()
    strata=[]
    for k in range(4):
        block=[]
        for j in range(40):
            index=160*k+j*4
            chunk=range(index,index+4)
            require({fixtures[i]['seed']for i in chunk}=={53_060_000+k*1000+j}, 'Resample whole seeds')
            block.append(sum(new[i]['base']['score']-old[i]['base']['score']
                             for old,new in pairs for i in chunk)/12)
        strata.append(block)
    rng=Random(53060)
    samples=sorted(sum(sum(rng.choices(v,k=40))for v in strata)/160 for _ in range(10_000))
    return dict(mean=sum(map(sum,strata))/160,ci95=[samples[249],samples[9749]])


def analyse(groups):
    controls(groups)
    effect=percentile(groups)
    matched={}
    for mode in MODES:
        pairs=argument(groups,mode)
        rows=[split_effect(a,b) for a,b in pairs]
        slices={}
        for board in BOARDS:
            for rival in RIVALS:
                a,b=([r for pair in pairs for r in pair[t] if r['id']==board and r['rival']==rival]
                     for t in (0,1))
                slices[board+'/'+rival]=paired(a,b)
        pooled={k:paired(*[[r for pair in pairs for r in pair[j] if seen is None or
                      originally_seen(r)==seen] for j in (0,1)])
                      for k,seen in [('all',None),('seen',True),('excluded',False)]}
        matched[mode]=dict(fits=rows,pooled=pooled,matchups=slices)
    require(abs(effect['mean']-matched['decision']['pooled']['all']['mean'])<1e-12,'Bad point estimate')
    teams={k:dict(**summary(v),seats=[summary(v[i::2])['meanScore']for i in (0,1)],
                  comparison=split_effect(groups['released'],v)) for k,v in groups.items()}
    return dict(primary=effect,matched=matched,teams=teams)


def validate(pins):
    groups={}
    for team in TEAMS:
        rows=unpack(TEST,get(TEST/(team+'.json')))
        for job,row in zip(games(),rows,strict=True):
            check(job,row,pins[team],team)
        groups[team]=rows
    result=analyse(groups)
    require(result==get(TEST/'results.json'),'Final analysis changed')
    print('Primary',result['primary'], result['matched']['decision']['pooled'],flush=True)


def run(root,workers,pins):
    data={}
    for name in TEAMS:
        path=RELEASED if name=='released' else root/'models'/(name+'.json')
        require(checksum(path)==pins[name], 'Did not load the frozen model')
        dest=root/'games'/name
        checkit=partial(check,name=name)
        collect(dest,games(),path,workers,'balance/play-worker',checkit,(name,))
        rows=list(read(dest,games(),pins[name],checkit))
        data[name]=rows
        parts=[lines(TEST/f'{name}-{1+i//320}.jsonl.gz',rows[i:i+320])for i in (0,320)]
        seal(TEST/(name+'.json'),parts)
        print(name,summary(rows),flush=True)
    seal(TEST/'results.json',analyse(data))


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--run',type=Path)
    ap.add_argument('--workers',type=int,default=2)
    cfg=ap.parse_args()
    pins=evidence(cfg.run/'models' if cfg.run else None)
    pins.update(released=PIN)
    if cfg.run:
        run(cfg.run,cfg.workers,pins)
    validate(pins)
