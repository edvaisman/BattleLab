"""Which frozen model matches which evaluation? Use the submitted evaluator."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from subprocess import check_output
import sys
from time import monotonic

from rebuild import BASE, ROOT, VERSIONS, CLAIM, require, read, reconstruct, pin, changes, score

sys.path.append(str(Path(__file__).resolve().parents[1]))
from prepare_bridge import generate, FIELD

EVAL = '6feff03cc4a9a11940d895f010739c65c6edc66c8e7ddced0b7771ddf2a2677f'


def strip(row):
    return {k:v for k,v in row.items() if k not in ('inferenceMs','wallMs','fitness')}


def references():
    claims=read(BASE/'source/recurrent-reported.json',CLAIM)
    require(len(claims)==16,'Wrong sample')
    history=changes()
    for label in VERSIONS:
        train=history[-1 if label=='final' else 4]['matches']
        for i,game in enumerate(claims+train):
            yield label,i,strip(game)


def verify_engine(path):
    require(path.resolve()!=Path.cwd().resolve(), 'Run in the offline engine')
    tactics,state,name,brain=generate(Path.cwd(),recurrent=True)
    for f,v in (('tactics.ts',tactics),('fieldState.ts',state),(name,brain)):
        require((path/FIELD/f).read_bytes()==v,'Different formation build '+f)
    evaluator=Path(__file__).with_name('eval_match_v2.ts.in').read_bytes()
    require(pin(evaluator)==EVAL, 'Evaluator changed')
    target=path/'neon-eval.ts'
    save(target,evaluator)
    return target.name


def save(path,data):
    if path.exists():
        require(path.read_bytes()==data,'Changed data at '+str(path))
    else:
        path.open('xb').write(data)


def compare(row,ref):
    require(row.keys()==ref.keys() and all(row[k]==ref[k] for k in ('board','seed','neuralSide'))
            and row['winnerArmyId'] in (0,1) and row['ticks']>=20 and row['brainCalls']>0 and
            row['aliveN']+row['lossesN']==row['aliveS']+row['killsN']==1500 and
            ((row['winnerArmyId']==row['neuralSide'])==(row['outcome']=='neural')),
            'Wrong game or incomplete result')
    return [k for k,v in ref.items() if row[k]!=v]


def collect(engine,folder,blobs,workers):
    engine,folder=engine.resolve(),folder.resolve()
    evaluator=verify_engine(engine)
    folder.mkdir(parents=True,exist_ok=True)
    for label,raw in blobs.items():
        save(folder/(label+'.json'),raw)
    start=monotonic()
    def one(entry):
        label,i,ref=entry
        path=folder/f'{label}-{i:02d}.json'
        if path.exists():
            data=json.loads(path.read_bytes())
        else:
            command=['node','--import','tsx',evaluator,str(folder/(label+'.json')),ref['board'],
                     str(ref['seed']),str(ref['neuralSide'])]
            row=strip(json.loads(check_output(command,cwd=engine)))
            diff=compare(row,ref)
            data=dict(label=label,index=i,weights=pin(blobs[label]),match=row,different=diff)
            save(path,(json.dumps(data,separators=(',',':'))+'\n').encode())
            print(label,i,row['ticks'],len(diff),f'{monotonic()-start:.1f}s',flush=True)
        return data
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(one,references()))


def check(rows,meta):
    by={k:[] for k in VERSIONS}
    for data,(key,i,ref) in zip(rows,references(),strict=True):
        row=data['match']
        require(data['index']==i and data['label']==key and data['weights']==meta['sha256'][key]
                and data['different']==compare(row,ref), 'Comparison does not reproduce')
        by[key].append(data)
    out={}
    for key,games in by.items():
        held,train=games[:16],games[16:]
        out[key]=dict(exact=[i for i,a in enumerate(held) if not a['different']],
                      wins=sum(a['match']['outcome']=='neural' for a in held),
                      trainMatches=sum(not a['different'] for a in train),
                      trainFitness=round(sum(score(a['match'])for a in train)/2,4))
    out['alternativeDiffers']=[i for i,(a,b) in enumerate(zip(by['prior'],by['alternative'],strict=True))
                               if a['match']!=b['match']]
    return out


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--engine',type=Path)
    parser.add_argument('--workers',type=int,default=2)
    cfg=parser.parse_args()
    blobs,meta=reconstruct()
    if cfg.out:
        require(cfg.engine and cfg.workers>=1,'Need a separate recurrent build')
        rows=collect(cfg.engine,cfg.out,blobs,cfg.workers)
        result=check(rows,meta)
        save(ROOT/'replayed.jsonl',''.join(json.dumps(row,separators=(',',':'))+'\n'
                                          for row in rows).encode())
        save(ROOT/'summary.json',(json.dumps(dict(**meta,results=result),indent=2)+'\n').encode())
    actual=[json.loads(line) for line in (ROOT/'replayed.jsonl').read_text().splitlines()]
    result=check(actual,meta)
    require(dict(**meta,results=result)==json.loads((ROOT/'summary.json').read_bytes()),'Altered summary')
    print(result)
