"""Paired, two-level evaluation with held-out seats and crossed policies."""
import argparse
from collections import Counter
from functools import partial
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
from statistics import mean

from field_credit import TEST, TRANSFER, FIELD, DISTRICT, PIN, RELEASED, checksum, collect, encode, read
from field_archive import PROOF, save, lines
from field_verify import require, get, unpack
from field_compare import interval, seal, summary, verify

MODES = ('interval','decision')
SWAPS = dict(released=('released','released'), interval=('interval','interval'), decision=('decision','decision'),
             switchGeneral=('decision','interval'), switchCommander=('interval','decision'))
PRIMARY = ('released','interval','decision','switchGeneral','switchCommander')
TRANSFER_TEAMS = PRIMARY[:3]
PROTOCOL = PROOF/'timing'
SCHEDULE = {
    'primary': (100, 36_000_000, TEST, PRIMARY),
    'transfer': (100, 37_000_000, TRANSFER, TRANSFER_TEAMS),
    'step20': (20, 36_000_000, [(b,r,40) for b,r,n in TEST], MODES),
    'step40': (40, 36_000_000, [(b,r,40) for b,r,n in TEST], MODES),
}


@dataclass(frozen=True)
class Study:
    protocol: Path
    schedule: dict
    first: int


FRESH = Study(PROTOCOL, SCHEDULE, 9_200_000)


def jobs(stage,study=FRESH):
    step, start, blocks, names = study.schedule[stage]
    for k, (board,rival,n) in enumerate(blocks):
        for j in range(n):
            for seat in (0,1):
                yield dict(id=board, rival=rival, seed=start+1000*k+j, seat=seat)


def verify_job(job,row,pin,commander,team):
    require(row['team']==team and team in SWAPS,'Bad team')
    require(bool(row['weights']==row['commander'])==(SWAPS[team][0]==SWAPS[team][1]),
            'Wrong pairing of identical or independent models')
    verify(job,{**row,'player':'timing'},pin,'timing')
    require(row['team']==team and row['commander']==commander, 'Changed commander or team')
    require(len(row['reply'])==16 and row['reviews']>0 and row['opponentOrders']>=0, 'Incomplete match')
    require(row['reserve']>=0 and row['transfers']>=0 and 'change' not in row,'Unexpected record')
    breakdown=Counter()
    for label,n in row['byDuty'].items():
        duty,tactic=label.split('/')
        require(bool(duty) and bool(tactic),'Missing duty')
        breakdown[tactic]+=n
    require(breakdown==row['tactics'] and sum(row['plans'].values())<=row['reviews'],'Mismatched duties')
    for table in ['byDuty','plans','tactics']:
        require(all(isinstance(n,int) and n>0 for n in row[table].values()),'Invalid action count')


def model(root,role,step):
    if role=='released':
        require(checksum(RELEASED)==PIN,'Released model changed')
        return RELEASED
    f=root/f'{role}-{step}.json'
    require(checksum(f)==get(root/f'checked-{step}.json')[role]['frozen'],'Different frozen model')
    return f


def run_team(root,stage,name,workers,study=FRESH):
    step, _, _, names = study.schedule[stage]
    require(name in names,'Wrong arm')
    members=[model(root,x,step) for x in SWAPS[name]]
    g,c=members
    fn=partial(verify_job,commander=checksum(c),team=name)
    path=root/stage/name
    trials=list(jobs(stage,study))
    collect(path,trials,g,workers,script='timing-worker',check=fn,args=(str(c),name))
    rows=list(read(path,trials,checksum(g),fn))
    for f,role in zip(members,SWAPS[name]):
        require(model(root,role,step)==f,'Source path changed')
    print(stage,name,summary(rows)['wdl'],flush=True)
    return rows


def stats(rows):
    return dict(**summary(rows), margin=mean(r['base']['margin'] for r in rows)/20,
                normalizedControl=mean(r['base']['control'] for r in rows),
                plans=sum((Counter(r['plans']) for r in rows), Counter()),
                duties=sum((Counter(r['byDuty']) for r in rows), Counter()),
                reserve=sum(r['reserve'] for r in rows),
                enemyOrders=sum(r['opponentOrders'] for r in rows))


def compare(left,right):
    values=[]
    for i,(a,b) in enumerate(zip(left,right,strict=True)):
        require(all(a.get(k)==b.get(k) for k in ('id','seed','seat','rival','field','common')),
                'Different start or opening control')
        require(a['seat']==i%2 and (i%2==0 or a['seed']==left[i-1]['seed']),'Incomplete pair')
        values.append(b['base']['score']-a['base']['score'])
    require(len(values)%2==0,'Incomplete seat block')
    pairs=[(a+b)/2 for a,b in zip(values[::2],values[1::2],strict=True)]
    return dict(up=sum(v>0 for v in values),down=sum(v<0 for v in values),same=values.count(0),
                delta=mean(values),orders=sum(a['orders']!=b['orders'] for a,b in zip(left,right)),
                replies=sum(a['reply']!=b['reply'] for a,b in zip(left,right)),
                opening=sum(a['first']!=b['first'] for a,b in zip(left,right))), pairs


def analyse(stage,groups,study=FRESH):
    _, _, blocks, names = study.schedule[stage]
    total=list(jobs(stage,study))
    require(tuple(groups)==names and all(len(rows)==len(total) for rows in groups.values()),'Incomplete stage')
    for rows in groups.values():
        for i,(row,job) in enumerate(zip(rows,total)):
            require(all(row[k]==v for k,v in job.items()),'Wrong schedule')
            if job['id']==DISTRICT:
                require(row['common']==rows[i//2*2]['common'],'Different District release')
            if row['weights']==PIN and row['commander']==PIN and job['rival']=='neural-v2' and i%2:
                prior=rows[i-1]
                require(row['base']['digest']==prior['base']['digest'] and
                        row['base']['score']+prior['base']['score']==1 and
                        row['orders']==prior['reply'] and row['reply']==prior['orders'],
                        'Mirror not identical')
    old,new=(groups[n]for n in MODES)
    result, _=compare(old,new)
    strata=[]
    matches=[]
    pos=0
    for board,rival,n in blocks:
        active={k:v[pos:pos+2*n]for k,v in groups.items()}
        contrast,samples=compare(active['interval'],active['decision'])
        strata.append(samples)
        matches.append(dict(id=board,opponent=rival,paired=contrast,teams={k:stats(v)for k,v in active.items()}))
        pos+=2*n
    if stage=='primary':
        result['ci95']=interval(strata)
    teams={k:stats(v)for k,v in groups.items()}
    out=dict(paired=result,teams=teams,matchups=matches)
    if 'released' in groups:
        out['againstBaseline']={k:compare(groups['released'],r)[0] for k,r in groups.items() if k!='released'}
    if stage=='primary':
        for mixed,control in [('switchGeneral','decision'),('switchCommander','interval')]:
            require(all(a['first']==b['first'] and a['weights']==b['weights'] and
                        a['commander']!=b['commander'] for a,b in zip(groups[mixed],groups[control],strict=True)),
                    'Different commander changed first General choice')
        out['swaps']={name:compare(old,groups[name])[0] for name in PRIMARY[3:]}
        out['interaction']=teams['decision']['score']-teams['switchCommander']['score']-teams[
            'switchGeneral']['score']+teams['interval']['score']
    return out


def archive(root,stage,groups,study=FRESH):
    folder=study.protocol/stage
    for team,rows in groups.items():
        parts=[lines(folder/f'{team}-{1+i//480}.jsonl.gz',rows[i:i+480]) for i in range(0,len(rows),480)]
        seal(folder/f'{team}.json',dict(files=parts,weights=rows[0]['weights'],commander=rows[0]['commander']))
    seal(folder/'result.json',analyse(stage,groups,study))


def validate(stage, pins,study=FRESH):
    step,_,_,names=study.schedule[stage]
    groups={}
    for team in names:
        folder=study.protocol/stage
        ref=get(folder/f'{team}.json')
        g,c=[pins[(step,x)]for x in SWAPS[team]]
        require(ref['weights']==g and ref['commander']==c,'Source changed')
        rows=unpack(folder,ref['files'])
        for job,row in zip(jobs(stage,study),rows,strict=True):
            verify_job(job,row,g,c,team)
        groups[team]=rows
    answer=analyse(stage,groups,study)
    require(answer==get(study.protocol/stage/'result.json'),'Comparison changed')
    print(stage,answer['paired'],flush=True)
    return groups


def early_pins(stage):
    """Check the first two observation points before the 100-step runs finish."""
    import gzip
    step, _, _, names = SCHEDULE[stage]
    require(step in (20,40) and names == MODES,'Expected an intermediate comparison')
    return {(step,mode):sha256(gzip.decompress(
            (PROTOCOL/f'{mode}-{step}.json.gz').read_bytes())).hexdigest() for mode in MODES}


def validate_training(study=FRESH):
    import gzip
    require(checksum(RELEASED)==PIN,'Live weights changed')
    proof=get(study.protocol/'fits.json')
    a=get(study.protocol/'boundaries.json')
    require(a['total']['games']==48 and len(a['games'])==48,'Missing audit')
    pins={(step,'released'):PIN for step in (20,40,100)}
    for mode in MODES:
        item=proof[mode]
        data=unpack(study.protocol,[item['log']])
        require(len(data)==100 and data[0]['matches']==[r['outcome']for r in a['games']], 'Different games')
        prev=a['raw']
        config=item['config']
        require(config.get('feedback','interval')==mode and config['seed']==241 and
                config['first']==study.first and config['batch']==48 and config['epochs']==5 and
                config['lr']==.003 and config['curriculum']=='mixed','Wrong curriculum')
        for i,r in enumerate(data):
            require(r['step']==i+1 and r['before']==prev and len(r['matches'])==48 and
                    r['games']==48,'Broken fit')
            for level in ('general','commander'):
                require(0<=r[level]['max_logit_error']<=2e-5 and r[level]['decisions']==sum(v
                        for k,v in r['choices'].items() if k.startswith(level+'/')),'Bad decisions')
            for j,(board,seed,tick,winner,reason,forced) in enumerate(r['matches'],i*48):
                sched=config['schedule']
                require(seed==study.first+j and board==sched[j%len(sched)] and tick>0 and
                        bool(reason) and winner in (0,1,2) and forced==((j+j//len(sched))%3==0),'Bad game')
            prev=r['after']
            if i+1 in (20,40,100):
                frozen=item[str(i+1)]
                data0=gzip.decompress((study.protocol/f'{mode}-{i+1}.json.gz').read_bytes())
                pin=sha256(data0).hexdigest()
                require(pin==frozen['frozen'] and prev==frozen['after'] and frozen['games']==48*(i+1),
                        'Bad checkpoint')
                pins[(i+1,mode)]=pin
    left,right=({k:v for k,v in proof[m]['config'].items()if k!='feedback'} for m in MODES)
    require(left==right,'Unequal training settings')
    return pins


def archive_training(root,study=FRESH):
    import gzip
    proof={}
    for mode in MODES:
        rows=[json.loads(line)for line in (root/mode/'progress.jsonl').read_text().splitlines()]
        cfg=get(root/mode/'config.json')
        proof[mode]=dict(config=cfg,log=lines(study.protocol/f'{mode}-fit.jsonl.gz',rows))
        for step in (20,40,100):
            data=model(root,mode,step).read_bytes()
            record=proof[mode][str(step)]=get(root/f'checked-{step}.json')[mode]
            require(sha256(data).hexdigest()==record['frozen'],'Hash mismatch')
            payload=bytearray(gzip.compress(data,mtime=0))
            payload[9]=255
            save(study.protocol/f'{mode}-{step}.json.gz',bytes(payload))
    seal(study.protocol/'fits.json',proof)
    validate_training(study)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run',type=Path)
    parser.add_argument('--workers',type=int,default=2)
    parser.add_argument('--stage',choices=['fit',*SCHEDULE],nargs='+',default=['fit',*SCHEDULE])
    cfg=parser.parse_args()
    for stage in cfg.stage:
        if stage=='fit':
            if cfg.run:
                archive_training(cfg.run)
            pins=validate_training()
            print('Training ledgers verified',flush=True)
        elif cfg.run:
            teams={n:run_team(cfg.run,stage,n,cfg.workers) for n in SCHEDULE[stage][3]}
            archive(cfg.run,stage,teams)
            if (PROTOCOL/'fits.json').is_file():
                validate(stage,validate_training())
        else:
            validate(stage,early_pins(stage) if stage in ('step20','step40') and
                     not (PROTOCOL/'fits.json').exists() else validate_training())
