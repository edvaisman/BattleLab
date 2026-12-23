"""Matched outcomes with four perspectives from a world kept together."""
import argparse
from collections import Counter
from random import Random
from statistics import mean

from field_compare import seal
from field_verify import get, require
from .play import STUDIES, ROOT, BOARDS, arms, label, validate


def interval(deltas):
    require(len(deltas)==256, 'Expect one value per seed')
    rng=Random(53070)
    draws=sorted(sum(rng.choices(deltas,k=256))/256 for _ in range(10000))
    return [draws[249],draws[9749]]


def stats(rows,name):
    matches=[r[name]['match'] for r in rows]
    scores=[r['base']['score'] for r in matches]
    result=dict(games=len(rows),wdl=[scores.count(x) for x in (1,.5,0)],
                points=sum(scores),score=mean(scores) if scores else None,
                orders=sum(r['accepted']for r in matches),
                losses=sum(r['base']['losses'][r['seat']]for r in matches),
                rivalLosses=sum(r['base']['losses'][1-r['seat']]for r in matches),
                endings=Counter(r['base']['reason'] for r in matches))
    if name in ('original','history') and rows and 'eligible' in rows[0][name]:
        result.update(eligible=sum(r[name]['eligible']for r in rows),
                      kept=sum(r[name]['kept'] for r in rows),
                      firstReport=Counter(label(r[name].get('mail',[])) if 'first' in r[name]
                                          else 'no-choice' for r in rows))
    elif name not in ('original','history'):
        opportunities=[x for r in rows for x in r[name]['log']]
        kept=[x for x in opportunities if x['kept']]
        result.update(eligible=len(opportunities),kept=len(kept),
                      gamesWithChange=sum(any(m['kept']for m in r[name]['log']) for r in rows),
                      reports=Counter(d['cause'] for e in opportunities for d in e['mail']),
                      situations=Counter(label(e['mail']) for e in opportunities),
                      selected=Counter(label(e['mail']) for e in kept),
                      suppressed=Counter(x['from'] for x in kept),
                      retainedFormations=sum(len(x['targets']) for x in kept),
                      suppressedProposals=sum(x['orders'] for x in kept))
    return result


def comparison(rows,gate,primary=False):
    pairs=[(r['original']['match'],r[gate]['match'])for r in rows]
    deltas=[b['base']['score']-a['base']['score'] for a,b in pairs]
    results=dict(games=len(rows),gain=sum(x>0 for x in deltas),loss=sum(x<0 for x in deltas),
                 same=deltas.count(0),points=sum(deltas),delta=mean(deltas) if deltas else None,
                 changeOrders=sum(a['orders']!=b['orders'] for a,b in pairs),
                 changeOpponent=sum(a['reply']!=b['reply']for a,b in pairs),
                 orderDelta=sum(b['accepted']-a['accepted']for a,b in pairs),
                 ownLossDelta=sum(b['base']['losses'][a['seat']]-a['base']['losses'][a['seat']]
                                  for a,b in pairs))
    if primary:
        combined=[]
        for i in range(0,len(rows),4):
            chunk=rows[i:i+4]
            require({r['seed'] for r in chunk}=={53_070_000+i//4} and
                    [(r['rival'],r['seat']) for r in chunk]==[
                        (r,k) for r in ('command-rules','neural-v2') for k in range(2)],
                    'Resampling requires complete seeds')
            combined.append(mean(deltas[i:i+4]))
        results['ci95']=interval(combined)
    return results


def report(stage,team,rows):
    variants=arms(stage)
    totals={k:stats(rows,k)for k in variants}
    delta={k:comparison(rows,k,stage=='primary' and k=='pressure')for k in variants[1:]}
    details={}
    if stage=='primary':
        # A group is fixed using the original first opportunity, before a
        # single intervention in either history. Do not group by later mail.
        def group(r):
            entry=r['original']
            if 'first' not in entry:
                return 'other'
            x=label(entry['mail'])
            return x if x in ('pressure','losses') else 'other'
        for group_name in ('pressure','losses','other'):
            selected=[r for r in rows if group(r)==group_name]
            details[group_name]=comparison(selected,'history')
        require(sum(q['games'] for q in details.values())==len(rows),'Lost history starts')
    splits={}
    for board in BOARDS:
        for rival in ('command-rules','neural-v2'):
            v=[r for r in rows if (r['id'],r['rival'])==(board,rival)]
            if v:
                splits[board+'-'+rival]={k:comparison(v,k)for k in variants[1:]}
    return dict(team=team,teams=totals,againstOrdinary=delta,byRival=splits,
                historyByFirstReport=details,
                seats=[comparison([r for r in rows if r['seat']==s],'pressure') for s in (0,1)])


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--archive',action='store_true')
    args=p.parse_args()
    for stage,team in STUDIES:
        result=report(stage,team,validate(stage,team))
        path=ROOT/f'{stage}-{team}-result.json'
        if args.archive:
            seal(path,result)
        require(get(path)==result,'Results changed')
        print(stage,team,result['againstOrdinary']['pressure'],flush=True)
