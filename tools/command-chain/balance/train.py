"""Reproduce the Team 4 commander learner, then cross the seat and rival within maps."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import gzip
from hashlib import sha256
import json
from pathlib import Path
from subprocess import PIPE, Popen
from time import monotonic

import numpy as np

from field_archive import save
from field_compare import seal
from field_credit import SALT, NORTH, BELLS, PIN, RELEASED, checksum, encode, outcome
from field_verify import require, get
from neon_timing import TARGET
from .optimizer import pack_layers, unpack_layers, ppo_update, AdamOptimizer, forward_one

ROOT = TARGET.parent / 'training-balance'
BOARDS = (SALT,NORTH,BELLS,'v3_court')
MODES = ('interval','decision','terminal')
ARCHIVE = ('legacy','corrected','terminal')
SEEDS = (19_250_000,53_050_000,53_051_000)
SCHEDULES = ('fixed','balanced')
RIVALS = ('command-rules','neural-v2')
STEPS = 12
BATCH = 16


def schedule(block, step, layout):
    require(block in range(3) and step in range(STEPS) and layout in SCHEDULES, 'Invalid schedule')
    for i in range(BATCH):
        board = i % 4
        visit = i // 4
        design = board if layout == 'fixed' else (board + visit + step) % 4
        yield dict(id=BOARDS[board], seat=design%2, rival=RIVALS[design//2],
                   seed=SEEDS[block]+BATCH*step+i)


def coverage(jobs, layout):
    require(len(jobs) == BATCH and len({j['seed'] for j in jobs}) == BATCH, 'Duplicate game')
    for i, board in enumerate(BOARDS):
        seen = Counter((j['seat'],j['rival']) for j in jobs if j['id']==board)
        expected = Counter({(s,r):1 for s in (0,1) for r in RIVALS}) if layout=='balanced' else Counter(
            {(i%2,RIVALS[i//2]):4})
        require(seen==expected, 'Wrong map/side/opponent design')


def proof(data):
    return sha256(data).hexdigest()


def signature(model):
    return proof(json.dumps(model,sort_keys=True,allow_nan=False,separators=(',',':')).encode())


def labels(path, mode):
    later = None
    returns = []
    for r in reversed(path):
        reward = r['terminal'] if mode=='terminal' else r[mode]['reward']
        g = reward if later is None else reward + .995**((later-r['tick'])/100.)*g
        later = r['tick']
        returns.append(g)
    return [dict(obs=t['obs'],memory=t['memory'],logits=t['logits'],action=t['action'],ret=y)
            for t,y in zip(path,reversed(returns),strict=True)]


def check_trace(job, r):
    require(all(r[k] == v for k,v in job.items()) and len(r['orders'])==16, 'Wrong training fixture')
    outcome(job, r['base'])
    last = -1
    for stream in r['paths']:
        require(stream and stream[0]['slot']>last, 'Empty or duplicate path')
        last = stream[0]['slot']
        prior = [0]*24
        t = 0
        for j, row in enumerate(stream):
            require(t<row['tick']<=r['base']['ticks'] and row['tick']%100==20 and row['slot']==last and
                    0<=row['action']<len(row['logits'])==len(row['obs']['plans']) and len(row['logits'])>1
                    and row['memory']==prior and len(row['next'])==24, 'Bad training decision')
            t, prior = row['tick'], row['next']
            require(row['terminal']==(2*r['base']['score']-1 if j==len(stream)-1 else 0),
                    'Terminal reward on wrong transition')


def request(runner, job, model):
    runner.stdin.write(encode(dict(job=job,bundle=model))+'\n')
    runner.stdin.flush()
    s = runner.stdout.readline()
    require(s, 'Missing game on '+str(job))
    value = json.loads(s)
    check_trace(job,value)
    return value


def proposal_measure(games):
    buckets = [g['proposalTotals'] for g in games]
    values = [(c['nearAtStart']+c['nearAtEnd']+c['progressOnly'])/c['sent']
              for c in buckets if c['sent']]
    return round(float(np.mean(values)),4) if values else None


def iteration(params, opt, mode, step, games):
    transitions = [t for r in games for path in r['paths'] for t in labels(path,mode)]
    require(transitions, 'Empty step')
    largest=0.
    for x in transitions:
        z,_,_ = forward_one(params,x['obs'],x['memory'])
        largest=max(largest,float(np.abs(z-np.array(x['logits'])).max()))
    require(largest < 2e-5, 'TS/NumPy forward mismatch')
    stats = ppo_update(params,opt,transitions,epochs=3,clip_eps=.2,ent_coef=.01)
    details = [dict(**{k:r[k] for k in ('id','seed','seat','rival','base','orders')},
                    tensor=proof(encode(r['paths']).encode()),
                    transitions=sum(len(p) for p in r['paths'])) for r in games]
    n = [sum(len(p) for p in r['paths'])for r in games]
    u = [sum(t['name']!='continue' for p in r['paths']for t in p) for r in games]
    row = dict(step=step+1,games=len(games),win_rate=round(sum(r['base']['score']for r in games)/len(games),4),
               mean_own_losses=round(sum(r['base']['losses'][r['seat']] for r in games)/len(games),2),
               mean_initiative=round(float(np.mean([a/b for a,b in zip(u,n)if b])),4),
               **{k:round(v,5) if isinstance(v,float) else v for k,v in stats.items()})
    if 'proposalTotals' in games[0]:
        row['mean_compliance']=proposal_measure(games)
        for entry,game in zip(details,games,strict=True):
            entry['proposalTotals']=game['proposalTotals']
    return dict(stats=row,trace=details,maxError=largest)


def name_of(block, layout, mode):
    return f'{block}-{layout}-{mode}'


def roundtrip(name, model, path):
    raw = encode(model).encode()
    save(path/(name+'.json'),raw)
    return proof(raw)


def train_one(block, layout, mode, folder, engines, pool):
    start = monotonic()
    team = name_of(block,layout,mode)
    base = get(RELEASED)
    params = unpack_layers(base['commander'])
    opt = AdamOptimizer(params,lr=.001)
    model = dict(version=2,general=base['general'],commander=pack_layers(params))
    require(model==base, 'Wrong initialization')
    history=[]
    for step in range(STEPS):
        jobs = list(schedule(block,step,layout))
        coverage(jobs,layout)
        current = proof(encode(model).encode())
        # Each pipe receives exactly one ordered stream of jobs. Reload the
        # bundle with its first uncached game even on a partial step.
        def batch_for(worker_index):
            rows = []
            uploaded = False
            for i in range(worker_index,len(jobs),len(engines)):
                job = jobs[i]
                cache = folder/team/f'{step:02d}-{i:02d}.json.gz'
                if cache.exists():
                    memo=json.loads(gzip.decompress(cache.read_bytes()))
                    require(current==memo['sha256'],'Resume with a different commander')
                    row=memo['row']
                    check_trace(job,row)
                else:
                    row=request(engines[worker_index],job,None if uploaded else model)
                    uploaded = True
                    save(cache,gzip.compress(encode(dict(sha256=current,row=row)).encode(),compresslevel=3,mtime=0))
                rows.append((i,row))
            return rows
        pairs = sorted(pair for rows in pool.map(batch_for,range(len(engines))) for pair in rows)
        require([i for i,r in pairs]==list(range(BATCH)),'Incomplete training step')
        step_summary=iteration(params,opt,mode,step,[g for i,g in pairs])
        model=dict(version=2,general=base['general'],commander=pack_layers(params))
        step_summary.update(before=current,after=proof(encode(model).encode()))
        if not block and layout=='fixed':
            old=get(ROOT/'reported.json')[MODES.index(mode)]['history'][step]
            diffs={k:(v,old[k])for k,v in step_summary['stats'].items()if old[k]!=v}
            require(not diffs,f'{team} step {step+1} failed replay {diffs}')
        history.append(step_summary)
        print(team,step+1,step_summary['stats']['decisions'],step_summary['after'][:10],
              f'{monotonic()-start:.1f}s',flush=True)
    require(model['general']==get(RELEASED)['general'],'Changed General')
    if not block and layout=='fixed':
        archive = gzip.decompress((TARGET/(ARCHIVE[MODES.index(mode)]+'.json.gz')).read_bytes())
        if encode(model).encode()!=archive:
            cmd=json.loads(archive)['commander']
            error=max(float(np.abs(np.asarray(cmd[k])-v).max())for k,v in model['commander'].items())
            print('Checkpoint differs',team,error,flush=True)
            require(error<1e-11,'Reproduction differs materially')
            # Match-boundary equivalence must be verified before using it.
    sha=roundtrip(team,model,folder)
    report=dict(block=block,layout=layout,mode=mode,sha256=sha,history=history)
    seal(folder/(team+'-fit.json'),report)
    return report


def verify_agreement(reports):
    first={}
    for report in reports:
        block,layout,mode=(report[k]for k in ('block','layout','mode'))
        rows=report['history'][0]['trace']
        require(first.setdefault((block,layout),rows)==rows,'Reward changed first-step play')
        if layout=='balanced':
            a,b=first[block,'fixed'],rows
            matches=[i for i,(x,y)in enumerate(zip(a,b,strict=True))if x==y]
            require(matches==[0,1,2,3],'First schedule overlap differs')


def run(folder, workers, original=False, proposals=False):
    require(checksum(RELEASED)==PIN and 1<=workers<=BATCH,'Reference or worker count')
    records=[]
    with ExitStack() as stack:
        pool=stack.enter_context(ThreadPoolExecutor(max_workers=workers))
        engines=[]
        command=['node','--import','tsx','tools/command-chain/balance/worker.ts']
        if proposals:
            require(original,'Only the original treatments used this diagnostic')
            command.append('--proposals')
        for _ in range(workers):
            p=stack.enter_context(Popen(command,
                                        stdin=PIPE,stdout=PIPE,text=True))
            engines.append(p)
            stack.callback(p.stdin.close)
        for block in range(3):
            for layout in SCHEDULES:
                if original and (block or layout!='fixed'):
                    continue
                for mode in MODES:
                    report=train_one(block,layout,mode,folder,engines,pool)
                    require(all(('mean_compliance' in entry['stats'])==proposals for entry in report['history']),
                            'Use a separate output directory for the proposal diagnostic')
                    records.append(report)
                    verify_agreement(records)
        for engine in engines:
            engine.stdin.close()
            require(engine.wait()==0,'Unclean engine exit')
    print('Matched initial training data',len(records),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--workers',type=int,default=2)
    parser.add_argument('--original',action='store_true')
    parser.add_argument('--proposals',action='store_true')
    args=parser.parse_args()
    run(args.out,args.workers,args.original,args.proposals)
