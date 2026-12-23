"""Immutable weights and per-game evidence for the matched practice comparison."""
import argparse
from collections import Counter
import gzip
import math
from pathlib import Path

from field_archive import lines,save
from field_compare import seal
from field_credit import PIN, RELEASED, checksum, encode, outcome
from field_verify import get, require, unpack
from .optimizer import pack_layers, unpack_layers
from .train import (BATCH, STEPS, SEEDS, SCHEDULES, MODES, ARCHIVE, ROOT, TARGET, coverage,
                    name_of, proof, proposal_measure, schedule, signature, verify_agreement)

EVIDENCE=ROOT/'fits'


def teams():
    for block in range(len(SEEDS)):
        for layout in SCHEDULES:
            for mode in MODES:
                yield (block,layout,mode),name_of(block,layout,mode)


def bundle(commander):
    return dict(version=2,general=get(RELEASED)['general'],commander=commander)


def initial():
    # Re-packing the numerically identical baseline changes JSON key order.
    base=get(RELEASED)
    start=bundle(pack_layers(unpack_layers(base['commander'])))
    require(checksum(RELEASED)==PIN and start==base,'Initial model changed')
    return proof(encode(start).encode())


def signoff(job,row):
    outcome(job,row['base'])
    require(all(row[k]==v for k,v in job.items()) and len(row['orders'])==16 and
            len(row['tensor'])==64 and row['transitions']>=0, 'Different game')
    if 'proposalTotals' in row:
        c=row['proposalTotals']
        require(all(isinstance(v,int) and v>=0 for v in c.values()) and
                sum(c[k]for k in ('nearAtStart','nearAtEnd','progressOnly'))<=c['sent'],
                'Bad proxy numerator')


def validate_fit(block,layout,mode,report,raw,commander,proposals=False):
    expected=initial()
    baseline=get(RELEASED)
    name=name_of(block,layout,mode)
    require(report['block']==block and report['layout']==layout and report['mode']==mode and
            len(report['history'])==STEPS and raw==encode(bundle(commander)).encode()
            and len(commander)==8 and commander==pack_layers(unpack_layers(commander))
            and commander!=baseline['commander'], 'Different fit '+name)
    submitted=block==0 and layout=='fixed'
    if submitted:
        index=MODES.index(mode)
        original=get(ROOT/'reported.json')[index]
        require(gzip.decompress((TARGET/(ARCHIVE[index]+'.json.gz')).read_bytes())==raw
                and original['frozen_general_sha256']==signature(baseline['general'])
                and original['init_commander_sha256']==signature(baseline['commander'])
                and original['final_commander_sha256']==signature(commander)
                and original['total_games']==STEPS*BATCH and original['feedback']==mode,
                'Not the submitted team '+name)
    total=Counter()
    for step,r in enumerate(report['history']):
        jobs=list(schedule(block,step,layout))
        coverage(jobs,layout)
        stats,rows=r['stats'],r['trace']
        require(r['before']==expected and len(r['after'])==64 and 0<=r['maxError']<2e-5 and
                stats['step']==step+1 and stats['games']==BATCH==len(rows) and
                stats['decisions']==sum(g['transitions']for g in rows) and
                all(math.isfinite(x)for x in stats.values() if x is not None),
                'Changed update '+name)
        expected=r['after']
        for job,row in zip(jobs,rows,strict=True):
            signoff(job,row)
            total.update(games=1,decisions=row['transitions'],withoutChoice=int(row['transitions']==0))
        require(round(sum(g['base']['score'] for g in rows)/BATCH,4)==stats['win_rate'] and
                round(sum(g['base']['losses'][g['seat']]for g in rows)/BATCH,2)==stats['mean_own_losses'],
                'Changed training outcomes')
        if submitted:
            historic=original['history'][step].copy()
            if not proposals:
                historic.pop('mean_compliance')
            else:
                require(proposal_measure(rows)==historic['mean_compliance'],'Changed proposal measure')
            require(stats==historic,'Historic training row differs')
    require(expected==proof(raw)==report['sha256'],'Hash chain failed')
    return dict(**total,maxError=max(v['maxError']for v in report['history']))


def merge_proposals(fit,shadow):
    # Verify an independent run used only for the historical proposal measure.
    # Remove its additional observations and demand exact identity.
    totals=[]
    for row in shadow['history']:
        row['stats'].pop('mean_compliance')
        totals.append([g.pop('proposalTotals') for g in row['trace']])
    require(fit==shadow,'Diagnostic changed the model or the games')
    return totals


def archive(folder,proposal_dir):
    EVIDENCE.mkdir(exist_ok=True)
    reports=[]
    published={}
    for args,name in teams():
        fit=get(folder/(name+'-fit.json'))
        path=folder/(name+'.json')
        raw=path.read_bytes()
        commander=get(path)['commander']
        totals=validate_fit(*args,fit,raw,commander)
        proposals=[]
        if args[:2]==(0,'fixed'):
            shadow=get(proposal_dir/(name+'-fit.json'))
            require((proposal_dir/(name+'.json')).read_bytes()==raw,'Proposal copy changed')
            validate_fit(*args,shadow,raw,commander,True)
            proposals=merge_proposals(fit,shadow)
        reports.append(fit)
        history=fit['history']
        meta={k:v for k,v in fit.items() if k!='history'}
        trace=lines(EVIDENCE/(name+'-steps.jsonl.gz'),history)
        weight=lines(EVIDENCE/(name+'-commander.jsonl.gz'),[commander])
        published[name]=dict(**meta,trace=trace,commander=weight,totals=totals)
        if proposals:
            published[name]['proposals']=lines(EVIDENCE/(name+'-proposals.jsonl.gz'),proposals)
        print(name,meta['sha256'][:12],totals,flush=True)
    verify_agreement(reports)
    seal(EVIDENCE/'teams.json',dict(deployed=PIN,start=initial(),fits=published))


def evidence(folder=None):
    index=get(EVIDENCE/'teams.json')
    require(index['deployed']==PIN and index['start']==initial() and
            list(index['fits'])==[name for args,name in teams()], 'Wrong team index')
    meta=index['fits']
    reports=[]
    totals=Counter()
    proxy=Counter()
    for args,name in teams():
        head=meta[name]
        (commander,)=unpack(EVIDENCE,[head['commander']])
        raw=encode(bundle(commander)).encode()
        steps=unpack(EVIDENCE,[head['trace']])
        fit=dict(history=steps,**{k:head[k]for k in ('block','layout','mode','sha256')})
        result=validate_fit(*args,fit,raw,commander)
        require(result==head['totals'],'Wrong training counts')
        reports.append(fit)
        totals.update({k:v for k,v in result.items() if k!='maxError'})
        if args[:2]==(0,'fixed'):
            rows=unpack(EVIDENCE,[head['proposals']])
            for i,batch in enumerate(rows):
                expected=get(ROOT/'reported.json')[MODES.index(args[2])]['history'][i]['mean_compliance']
                require(len(batch)==BATCH and proposal_measure(
                    [dict(proposalTotals=x) for x in batch])==expected,'Different compliance')
                for x in batch:
                    proxy.update(x)
            require(len(rows)==STEPS,'Missing measurements')
        if folder is not None:
            save(folder/(name+'.json'),raw)
    verify_agreement(reports)
    require(totals['games']==3456 and len({v['sha256']for v in meta.values()})==18,
            'Expected 18 distinct fits')
    print('Verified',dict(totals),'first three proposal runs',dict(proxy),
          'largest logit error',max(x['totals']['maxError'] for x in meta.values()),flush=True)
    return {k:v['sha256'] for k,v in meta.items()}


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--run',type=Path)
    ap.add_argument('--proposals',type=Path)
    ap.add_argument('--extract',type=Path)
    args=ap.parse_args()
    if args.run:
        require(args.proposals,'Include the independent diagnostic copy')
        archive(args.run,args.proposals)
    evidence(args.extract)
