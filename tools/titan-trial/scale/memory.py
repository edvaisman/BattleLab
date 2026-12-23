"""Fresh, blocked transfer schedule. See benchmarks/v3/titan-trial/scale/memory-plan.md."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import gzip
from hashlib import sha256
import json
from pathlib import Path
from queue import Queue,Empty
import random
from statistics import mean
from subprocess import Popen,PIPE
from time import monotonic

from play import ROOT,FILES,save

BLOCKS = (
    ('v3_contested_ridge','balanced-v1'),
    ('v4_wooded_valley','balanced-v1'),
    ('v4_open_steppe','daring-v1'),
    ('v3_mixed_crossing','disciplined-v1'),
)
TEAMS = ('released','small','noSmall','large','empty','armyEmpty','fieldEmpty','largeArmy','largeField')
SIZE = 16
REFERENCE='9b78151d1ad89335'

def need(ok,message):
    if not ok: raise ValueError(message)

def schedule():
    # Interleave fields, both seats and all treatment arms from the start.
    for i in range(SIZE):
        for j,(board,rival) in enumerate(BLOCKS):
            for seat in (0,1):
                for arm in (*TEAMS,'twin') if i==0 else TEAMS:
                    mode=('released' if arm=='released' else 'small' if arm in ('small','noSmall','largeField') else 'large')
                    yield dict(id=board,rival=rival,seed=53_010_000+1000*j+i,seat=seat,arm=arm,
                               model=mode,reset=arm in ('empty','noSmall'),cap=400)

def expected(arm):
    s,l=('scale-'+FILES[k]['hash']for k in ('small','large'))
    ah,bh=(k[6:]for k in (l,s))
    return {'released':REFERENCE,'small':s,'noSmall':s+'-reset','large':l,'twin':l,'empty':l+'-reset',
            'armyEmpty':ah+'-reset/'+ah,'fieldEmpty':ah+'/'+ah+'-reset',
            'largeArmy':ah+'/'+bh,'largeField':bh+'/'+ah}[arm]

def check(start,r):
    arm,seat=start['arm'],start['seat']
    need(all(r[k]==v for k,v in start.items()) and r['rules']=='profiles-v8','Mismatched field')
    need(expected(arm)==r['pin'],'Wrong model')
    need(set(r)==set(start)|{'pin','rules','prefix','counts','opening','choices','work','digest','reason',
            'ticks','winner','points','ctrlMargin','candCasualties','oppCasualties'}|({'checks'}if arm not in ('released','twin')else set()),'Bad schema')
    need(all(len(r[k])==16 for k in ('work','opening','choices','digest')),'Identity missing')
    for item in [r['prefix'],r]:
        need(len(item['points'])==2 and all(type(v)is int and 0<=v<=2400 for v in item['points']),'Invalid points')
        for k in ['candCasualties','oppCasualties']:
            need(type(item[k])is int and 0<=item[k]<=1500,'Invalid casualties')
        margin=item['points'][seat]-item['points'][1-seat]
        need(abs(item['ctrlMargin']-margin/2400)<.000051,'Inconsistent normalized score')
    need(r['prefix']['winner']==-1 and r['prefix']['ticks']==400 and r['ticks']>400,'Bad prefix')
    need(r['winner']in(0,1,2) and r['reason'],'Missing ending')
    if r['reason']=='control-target':
        need(r['winner']!=2 and r['points'][r['winner']]==2400,'Wrong winner')
    if r['reason']=='control-time':
        a,b=r['points'];need(r['winner']==(2 if a==b else int(b>a)),'Wrong winner at time')
    need(r['counts']['accepted']>0 and all(type(v)is int and v>=0 for v in r['counts'].values()),'Missing accepted work')
    if arm in ('twin','released'): return
    for key,level,n in [('army','general',1),('field','commander',3)]:
        a=r['checks'][key]
        need(a['calls']==r['counts'][level] and 0<=a['sensitive']<=a['withPrevious']<=a['calls'] and
             0<a['calls']-a['withPrevious']<=n and bool(a['first'])==bool(a['sensitive']),'State counter changed')
        if a['first']:
            k=a['first']['slot']
            need(20<a['first']['tick']<=r['ticks'] and ((k==-1) if n==1 else (0<=k<=2)),'Wrong history stream')

def grouping(data,complete=True):
    worlds={}
    for r in data:
        key=(r['id'],r['seed'],r['seat'])
        group=worlds.setdefault(key,{})
        need(r['arm'] not in group,'Repeated team')
        group[r['arm']]=r
    for g in worlds.values():
        if complete: need(set(g)>=set(TEAMS),'Missing team')
        if 'twin' in g and 'large' in g:
            base={k:v for k,v in g['large'].items() if k!='checks'}
            need(dict(base,arm='twin')==g['twin'],'Failed duplicate')
        for arms in [('large','armyEmpty','fieldEmpty','empty'),('small','noSmall')]:
            current=[g[k] for k in arms if k in g]
            need(len({r['opening'] for r in current})<=1,'Different memory opening')
            # Tick 400 is a later observation. Choices can already differ at tick 120.
    return worlds

def loadpath(out,n):
    return out/f'{n:04d}.json'

def collect(out,workers):
    out.mkdir(parents=True,exist_ok=True)
    todo=Queue()
    tasks=list(schedule())
    need(len(tasks)==1160,'Invalid schedule')
    for i,job in enumerate(tasks):
        p=loadpath(out,i)
        if p.exists():
            check(job,json.loads(p.read_text()))
        else:
            todo.put((i,job))
    total=todo.qsize()
    start=monotonic()
    print(total,'of',len(tasks),'jobs remaining',flush=True)
    def work():
        process=Popen(['node','--import','tsx','tools/titan-trial/scale/memory-worker.ts'],stdin=PIPE,stdout=PIPE,text=True)
        try:
            while True:
                try: i,job=todo.get_nowait()
                except Empty: break
                process.stdin.write(json.dumps(job)+'\n')
                process.stdin.flush()
                line=process.stdout.readline()
                need(line, f'No result for {job}')
                item=json.loads(line)
                check(job,item)
                save(loadpath(out,i),line)
                # A duplicate is mandatory in both seats on seed zero.
                if job['arm']=='twin' and loadpath(out,i-6).exists():
                    grouping([json.loads(loadpath(out,i-6).read_text()),item],False)
                print(i,job['arm'],job['id'],job['seat'],item['ticks'],f'{monotonic()-start:.1f}s',flush=True)
        finally:
            process.stdin.close()
            process.stdout.close()
            need(process.wait()==0,'Memory worker exited with an error')
    with ThreadPoolExecutor(max_workers=workers)as pool:
        results=[pool.submit(work) for _ in range(workers)]
        for f in results:f.result()
    return [json.loads(loadpath(out,i).read_text())for i in range(len(tasks))]

def score(a):
    return .5 if a['winner']==2 else int(a['winner']==a['seat'])

def summarize(rows):
    values=[score(r)for r in rows]
    counts=Counter()
    for r in rows:
        counts.update(r['counts'])
    result=dict(wdl=[values.count(x)for x in (1,.5,0)],games=len(rows),points=sum(values),
                rate=mean(values),bySeat=[sum(score(r)for r in rows if r['seat']==s)for s in (0,1)],
                casualties=sum(r['candCasualties']for r in rows),
                control=sum(r['points'][r['seat']]for r in rows)/20,counts=dict(counts))
    if 'checks'in rows[0]:
        result['sensitivity']={k:{f:sum(r['checks'][k][f] for r in rows)
            for f in ('calls','withPrevious','sensitive')}for k in ('army','field')}
    return result

def compare(a,b,primary=False):
    deltas=[score(y)-score(x)for x,y in zip(a,b,strict=True)]
    delta=lambda fn:mean(fn(y)-fn(x)for x,y in zip(a,b,strict=True))
    t=dict(gains=sum(x>0 for x in deltas),losses=sum(x<0 for x in deltas),same=deltas.count(0),
           orders=sum(x['work']!=y['work']for x,y in zip(a,b,strict=True)),
           scoreDelta=mean(deltas),controlSeconds=delta(lambda x:(x['points'][x['seat']]-x['points'][1-x['seat']])/20),
           deaths=delta(lambda x:x['candCasualties']),accepted=delta(lambda x:x['counts']['accepted']))
    if primary:
        strata={k:[]for k,_ in BLOCKS}
        for i in range(0,len(a),2):
            for group in (a,b):
                x,y=group[i:i+2]
                need(x['id']==y['id'] and x['seed']==y['seed'] and x['seat']==0 and y['seat']==1,'Non-matching sides')
            strata[a[i]['id']].append((deltas[i]+deltas[i+1])/2)
        need(all(len(x)==SIZE for x in strata.values()),'Incomplete stratum')
        rng=random.Random(530109)
        boot=sorted(sum(sum(rng.choices(x,k=SIZE))for x in strata.values())/(SIZE*len(strata)) for _ in range(10000))
        t['ci95']=[boot[249],boot[9749]]
    return t

def analyse(rows):
    for job,r in zip(schedule(),rows,strict=True): check(job,r)
    groups=list(grouping(rows).values())
    need(len(groups)==128 and sum('twin'in g for g in groups)==8,'Invalid controls')
    def report(scope,primary=False):
        arms={name:[g[name]for g in scope]for name in TEAMS}
        tests=[('empty','large'),('armyEmpty','large'),('fieldEmpty','large'),('noSmall','small'),
               ('small','large'),('largeArmy','large'),('largeField','large'),
               ('released','large'),('released','small')]
        return dict(teams={k:summarize(v)for k,v in arms.items()},
          effects={x+'To'+y:compare(arms[x],arms[y],primary and i==0)for i,(x,y)in enumerate(tests)})
    return dict(controls=8,overall=report(groups,True),byField={k:report([g for g in groups if g['large']['id']==k])for k,_ in BLOCKS})

def archive(rows):
    result=analyse(rows)
    manifest={}
    for n in range(4):
        name=f'memory-{n+1}.jsonl.gz'
        data=b''.join((json.dumps(row,separators=(',',':'))+'\n').encode()for row in rows[n*290:(n+1)*290])
        manifest[name]=sha256(data).hexdigest()
        out=ROOT/name
        if out.exists(): need(gzip.decompress(out.read_bytes())==data,'Archive changed')
        else: out.write_bytes(gzip.compress(data,mtime=0))
    save(ROOT/'memory.json',json.dumps(dict(files=manifest,**result),indent=2)+'\n')

def validate():
    saved=json.loads((ROOT/'memory.json').read_text())
    metadata=saved.pop('files')
    rows=[]
    for n in range(4):
        name=f'memory-{n+1}.jsonl.gz'
        data=gzip.decompress((ROOT/name).read_bytes())
        need(sha256(data).hexdigest()==metadata[name],'Archive part changed')
        rows.extend(json.loads(s)for s in data.splitlines())
    result=analyse(rows)
    need(result==saved,'Recomputed results differ')
    print('Verified',len(rows),'games, primary effect',result['overall']['effects']['emptyTolarge'])

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--run',type=Path)
    ap.add_argument('--workers',type=int,default=3)
    opt=ap.parse_args()
    if opt.run:
        rows=collect(opt.run,opt.workers)
        archive(rows)
    validate()
