"""Replay rounded evolutionary mutations and exhibit compatible prior weights.

This is a reproducibility check. Finite precision destroys information.
A match is evidence of compatibility, not identity of an absent file.
"""
from hashlib import sha256
from pathlib import Path
import gzip
import json

import numpy as np

BASE = Path('benchmarks/v3/titan-trial')
ROOT = BASE / 'history'
ORIGINAL = 'fc70f1a9808b6e4a66a0904dafd9184bbb1c4e938b77ee64bc9e872f01eaad6d'
CLAIM = '1b7a725224aedc3d7b65b6676e448496d4d8638cf6384f86457dd463d2053cbf'
CHANGES = '99d397b34c24b1a5e38497c0c075cf4a826fed731f22654d7e21ff782c934af7'
SIGMAS = dict(w1=.004,b1=.004,wz=.006,uz=.006,bz=.006,wr=.006,ur=.006,br=.006,
              wn=.006,un=.006,bn=.006,w2=.012,b2=.012,w3=.035,b3=.035)
VERSIONS = ('prior','alternative','final')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def pin(raw):
    return sha256(raw).hexdigest()


def read(path, wanted):
    raw = path.read_bytes()
    require(pin(raw)==wanted,'Changed data '+str(path))
    return json.loads(raw)


def score(row):
    win = {'neural':1., 'draw':0., 'stock':-1.}[row['outcome']]
    margin = (row['ptsN']-row['ptsS'])/2400.
    penalty = .01*max(0,row['thrashN']-row['thrashS'])
    return round(win+2.*row['survivalDelta']+.5*margin-penalty,4)


def changes():
    data = read(ROOT/'changes.json',CHANGES)
    history = data['history']
    best = -float('inf')
    require(len(history)==9, 'Missing generation')
    for i,step in enumerate(history):
        fitness = []
        for row,task in zip(step['matches'],data['tasks'],strict=True):
            require([row[k] for k in ('board','seed','neuralSide')]==task, 'Training setup differs')
            require(score(row)==row['fitness'], 'Inconsistent score')
            fitness.append(score(row))
        avg=sum(fitness)/len(fitness)
        require(round(avg,4)==step['mean_fitness'] and step['accepted']==(avg>best), 'Wrong selection')
        best=max(best,avg)
        if i:
            require(step['cand']==f'g{1+(i-1)//4}_c{1+(i-1)%4}', 'Wrong order of mutations')
    require(best==data['best_fitness'], 'Wrong final score')
    return history


def perturbations(model,history):
    # Mirror train_es_v2.py (Neon W2). Rejected daughters draw noise too.
    rng=np.random.default_rng(202602)
    for i,rec in enumerate(history[1:]):
        generation={k:rng.normal(0.,sigma*(1. if i<4 else .65),len(model[k])).astype(np.float32)
                    for k,sigma in SIGMAS.items()}
        if rec['accepted']:
            yield rec['cand'],generation


def quantized(a):
    return np.rint(a.astype(np.float64)*1e6).astype(np.int64)


def candidates(key,params,noise):
    target=quantized(np.array(params[key]))
    estimated=target*1e-6
    for _,g in reversed(noise):
        estimated=quantized(estimated-g[key])*1e-6
    start=quantized(estimated)
    neighborhood=start[None,:]+np.array([0,1,-1,2,-2,3,-3])[:,None]
    options=[neighborhood]
    for _,g in noise:
        options.append(quantized((options[-1]*1e-6).astype(np.float32)+g[key]))
    valid=options[-1]==target
    require(valid.any(0).all(), 'No rounded starting value in neighborhood')
    results=[]
    for pick in (valid.argmax(0),len(valid)-1-valid[::-1].argmax(0)):
        values = [trial[pick,np.arange(len(start))] for trial in options]
        as_list = lambda row: [round(int(x)*1e-6,6) for x in row]
        # Recheck both witnesses under the actual forward rounding routine.
        first=as_list(values[0])
        for i,(_,g) in enumerate(noise):
            first=[round(float(x),6) for x in np.array(first,dtype=np.float32)+g[key]]
            require(first==as_list(values[i+1]), 'Rounded mutation diverged')
        require(first==params[key],'Final weights differ')
        results.append(as_list(values[-2]))
    return results,int((valid.sum(0)>1).sum())


def reconstruct():
    history=changes()
    raw=gzip.decompress((BASE/'source/recurrent.json.gz').read_bytes())
    params=json.loads(raw)
    require(pin(json.dumps(params).encode())==ORIGINAL,'Final model changed')
    noise=list(perturbations(params,history))
    require([k for k,_ in noise]==['g1_c1','g1_c4','g2_c4'], 'Check accepted versions')
    models={name:params.copy() for name in VERSIONS}
    ambiguous=different=0
    for key in SIGMAS:
        (a,b),n = candidates(key,params,noise)
        models['prior'][key] = a
        models['alternative'][key] = b
        ambiguous+=n
        different+=sum(x!=y for x,y in zip(a,b,strict=True))
    blobs={k:(json.dumps(v,separators=(',',':'))+'\n').encode() for k,v in models.items()}
    total=sum(len(params[k]) for k in SIGMAS)
    require(total==params['totalParams']==21482 and 0<different<=ambiguous, 'Wrong dimensions')
    return blobs, dict(parameters=total,ambiguousInitial=ambiguous,differentPrior=different,
                       sha256={k:pin(v) for k,v in blobs.items()})


if __name__=='__main__':
    print(reconstruct()[1])
