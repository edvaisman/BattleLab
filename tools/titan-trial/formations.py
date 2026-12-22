"""Independent copies of the 7,178 and 21,482 parameter formation trials."""
import argparse
from collections import Counter
from contextlib import ExitStack
import json
from pathlib import Path
from subprocess import Popen, PIPE
from time import monotonic

from series import BASE, load


def scenarios():
    """The clean engine runs alongside the two detached, offline-only builds."""
    layouts = [x for x in load('three') if x['opponent']=='neural-v2' and x['seat']==0]
    assert len(layouts)==4
    for name in ('clean','formation','recurrent'):
        for j, row in enumerate(layouts):
            live = dict(id=row['map'],seed=19_985_000+j,seat=j%2,
                        mode='neural-v2',opponent='neural-v2')
            yield name, 'null', dict(live,mask='none'), None
            if name!='clean':
                seat=j%2
                pause = dict(index=0 if seat==0 else 10, start=61, end=181)
                yield name, 'hold', dict(live,mask='seat',hold=pause), None
                yield name, 'resume', dict(live,mask='seat',hold=pause,recover=121), None
    for label in ('recurrent','formation','three'):
        for row in load(label):
            if label=='three':
                yield 'formation',label,dict(id=row['map'],seed=row['seed'],seat=row['seat'],
                                mode='neural-v2',opponent=row['opponent'],mask='seat'),row
            else:
                yield label,label,dict(id=row['board'],seed=row['seed'],seat=row['neuralSide'],
                                mode='fair',opponent='fair',mask='seat'),row
    for _, row in enumerate(load('recurrent')):
        job=dict(id=row['board'],seed=row['seed'],seat=row['neuralSide'],mode='fair',opponent='fair')
        yield 'formation','same-start',dict(**job,mask='seat'),None
        yield 'recurrent','wipe',dict(**job,mask='wipe'),None
    # Score one formation change under the actual deployed neural team.
    for row in load('three'):
        if row['opponent']=='neural-v2':
            job=dict(id=row['map'],seed=row['seed'],seat=row['seat'],mode='neural-v2',opponent='neural-v2')
            yield 'recurrent','deployed',dict(**job,mask='seat'),None
            yield 'recurrent','deployed-wipe',dict(**job,mask='wipe'),None


def check(kind, phase, job, claimed, row):
    if (any(row.get(k)!=v for k,v in job.items()) or row['winner'] not in (0,1,2) or
        not row['reason'] or row['ticks']<20 or not len(row['digest'])==16 or
        (row['stats']['calls']>0)!=(job['mask']!='none') or
        (row['streams']>0 and (kind!='recurrent' or phase=='null'))):
        raise ValueError(f'Bad row {job}')
    if job['mask']=='seat' and kind=='recurrent' and not row['streams']:
        raise ValueError('Missing private memories')
    if row['held']!=(120 if 'hold' in job else 0):
        raise ValueError('Wrong lock duration')
    if (job['mask']=='wipe')!=(row['wipes']>0):
        raise ValueError('Bad memory intervention')
    if not claimed:
        return {}
    seat=job['seat']
    if phase=='three':
        expect=dict(winner=claimed['winner'],reason=claimed['reason'],ticks=claimed['finishTick'],
                    control=claimed['controlTicks'],digest=claimed['digest'])
        for i,prefix in ((seat,'neural'),(1-seat,'opponent')):
            count=row['counts'][i]
            if row['alive'][i]!=claimed[prefix+'Alive'] or row['present'][i]!=claimed[prefix+'Survivors']:
                raise ValueError('Different end strengths')
            for ours,theirs in [('general','generalChoices'),('commander','commanderChoices'),
                                ('accepted','orders'),('reviews','reviews'),('transfers','transfers')]:
                if count[ours]!=claimed[prefix+'Stats'][theirs]:
                    raise ValueError(f'Different {prefix} {ours}')
        own=row['counts'][seat]
        if own['plans']!=claimed['directives'] or own['tactics']!=claimed['tactics']:
            raise ValueError('Different decisions')
        stats=claimed['unitBrainStats']
        expect['stats']={k:stats[k] for k in ('calls','overrides','illegalAvoided')}
    else:
        expect=dict(winner=claimed['winnerArmyId'],ticks=claimed['ticks'],
                    stats=dict(calls=claimed['brainCalls'],overrides=claimed['overrides'],
                               illegalAvoided=claimed['illegalAvoided']))
        for name,key in [('alive','alive'),('pts','control'),('thrash','flips')]:
            values=[claimed[name+'N'],claimed[name+'S']]
            expect[key]=values[::-1] if seat else values
    actual={**row,'flips':[c['flips'] for c in row['counts']]}
    differences={k:{'reported':v,'observed':actual[k]} for k,v in expect.items() if actual[k]!=v}
    # Keep the original claim and independent results side by side, even on failure.
    # The first recurrent game diverged in the exact original runner as well.
    if differences and phase!='recurrent':
        raise ValueError(f'{job}: {differences}')
    return differences


def verify(rows, schedule):
    reference, holds, first = {},{},{}
    differences=[]
    for (kind,phase,job,expected), result in zip(schedule,rows,strict=True):
        key=(job['id'],job['seed'],job['seat'])
        if result['build']!=kind or result['phase']!=phase:
            raise ValueError('Different build or phase')
        row=result['game']
        delta=check(kind,phase,job,expected,row)
        if delta:
            differences.append(dict(board=key[0],seed=key[1],seat=key[2],fields=delta))
        if phase=='null':
            if kind=='clean':
                reference[key]=row
            elif row!=reference[key]:
                raise ValueError('Disabled hook changed play')
        if phase=='hold':
            holds[kind,key]=row
        if phase=='resume' and row!={**holds[kind,key],'recover':121}:
            raise ValueError('Resume diverged')
        if phase in ('formation','same-start'):
            if key in first and first[key]!=row:
                raise ValueError('Repeated fresh world diverged')
            first[key]=row
    return differences


def write(path,text):
    path.parent.mkdir(exist_ok=True,parents=True)
    if path.exists() and path.read_text()!=text:
        raise ValueError('Refusing to replace a different result')
    temp=path.with_suffix('.pending')
    temp.write_text(text)
    temp.replace(path)


def collect(paths, folder, stages):
    jobs=list(scenarios())
    start=monotonic()
    with ExitStack() as stack:
        players={}
        for i,(kind,phase,job,expected) in enumerate(jobs):
            if stages and phase not in stages:
                continue
            path=folder/f'{i:03d}.json'
            if path.exists():
                check(kind,phase,job,expected,json.loads(path.read_bytes())['game'])
                continue
            if kind not in players:
                command=['node','--import','tsx','tools/titan-trial/formation-match.ts',kind]
                p=stack.enter_context(Popen(command,stdin=PIPE,stdout=PIPE,text=True,cwd=paths[kind]))
                stack.callback(p.stdin.close)
                players[kind]=p
            p=players[kind]
            p.stdin.write(json.dumps(job)+'\n')
            p.stdin.flush()
            data=p.stdout.readline()
            if not data:
                raise ValueError(f'Exited on {i} {kind} {phase} {job}')
            row=json.loads(data)
            delta=check(kind,phase,job,expected,row)
            if delta:
                print('DIFFERENT',i, sorted(delta),flush=True)
            write(path,json.dumps(dict(build=kind,phase=phase,game=row),separators=(',',':'))+'\n')
            print(i,kind,phase,job['id'],row['winner'],row['ticks'],round(monotonic()-start,1),flush=True)
        for p in players.values():
            p.stdin.close()
            if p.wait():
                raise ValueError('Worker exited abnormally')
    if not stages:
        data=''.join((folder/f'{i:03d}.json').read_text() for i in range(len(jobs)))
        differences=verify([json.loads(s) for s in data.splitlines()],jobs)
        write(BASE/'formations.jsonl',data)
        write(BASE/'recurrent-differences.json',json.dumps(differences,indent=2)+'\n')


if __name__ == '__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path)
    p.add_argument('--first',type=Path)
    p.add_argument('--second',type=Path)
    p.add_argument('--phase',nargs='+',choices=sorted(set(job[1] for job in scenarios())))
    args=p.parse_args()
    if args.out:
        paths={'clean':Path.cwd(),'formation':args.first,'recurrent':args.second}
        if not all(paths.values()) or len({x.resolve() for x in paths.values()})!=3:
            p.error('Provide separate clean, feed-forward and recurrent checkouts')
        collect(paths,args.out,args.phase)
    else:
        rows=[json.loads(s) for s in (BASE/'formations.jsonl').read_text().splitlines()]
        differences=verify(rows,list(scenarios()))
        if differences!=json.loads((BASE/'recurrent-differences.json').read_bytes()):
            raise ValueError('Changed reproducibility result')
        print('Different recurrent games',len(differences))
        print(Counter((r['phase'],r['game']['winner']==r['game']['seat']) for r in rows))
