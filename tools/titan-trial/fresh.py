"""Frozen, seat-paired comparisons of both wide teams against the released pair.

The unit of replication is the start within a field. The baseline has one
world per start, reused from both sides. Never treat those as two independent
games or use decisions, recipients or soldiers as the number of trials.
"""
import argparse
from collections import Counter, defaultdict
import gzip
import json
from random import Random
from statistics import mean, median

from analysis import changes, summary, view
from series import BASE, check, schedule

FIELDS=('v3_contested_ridge','v4_wooded_valley','v4_open_steppe','v3_mixed_crossing')
LEVELS=('general','commander','titan')
MAIN='commander1'
ARMS=tuple(t+str(w) for w in (1,2) for t in LEVELS)
ROUNDS=10_000
SALT=38_004_000


def require(condition, explanation):
    if not condition:
        raise ValueError(explanation)


def rows():
    for index,field in enumerate(FIELDS):
        with gzip.open(BASE/f'fresh-{index+1}.jsonl.gz','rt') as data:
            n=0
            for line in data:
                row=json.loads(line)
                require(row['id']==field,'Wrong board in shard')
                n+=1
                yield row
            require(n==418, 'Partial fresh shard')


def verify(row,job):
    check(job,row,None)
    require(set(row)==set(job)|{'field','winner','reason','ticks','control','casualties','present',
                                'orders','counts','follow','digest'},'Extra or missing field')
    require(len(row['counts'])==2 and len(row['orders'])==2 and
            all(len(o)==16 for o in row['orders']),'Missing sides')
    for sign in ('control','casualties','present'):
        cap=2400 if sign=='control' else 1500
        require(len(row[sign])==2 and all(type(x) is int and 0<=x<=cap for x in row[sign]),
                'Invalid '+sign)
    for stats,f in zip(row['counts'],row['follow'],strict=True):
        n=sum(f['menus'].values())
        k=sum(f['continued'].values())
        for table in (stats['plans'],stats['tactics'],f['menus'],f['continued']):
            require(all(type(v) is int and v>0 for v in table.values()),'Invalid count')
        require(stats['reviews']==(row['ticks']-20)//100+1 and
                sum(stats['plans'].values())<=stats['reviews'],'Invalid review count')
        require(n+f['forced']==3*stats['reviews'] and f['forced']>=0,'Missing local review')
        require(all(v<=f['menus'].get(d,0) for d,v in f['continued'].items()),'Impossible duty')
        require(0<=f['keptWithWork']<=k and 0<=f['longest']<=k and
                bool(f['longest'])==bool(k),'Invalid continuation history')


def flatten(data):
    groups=defaultdict(list)
    baseline={}
    for (job,_),r in zip(schedule('fresh'),data,strict=True):
        verify(r,job)
        key=r['id'],r['seed']
        if r['team']=='routed':
            require(r==dict(baseline[key],team='routed'),'Null routing changed an entire trajectory')
            continue
        if r['team']=='released':
            baseline[key]=r
            arm='released'
            sides=(0,1)
        else:
            arm=r['team']+str(r.get('wave',1))
            sides=(r['seat'],)
        for side in sides:
            groups[arm].append(dict(view(r,side),follow=r['follow'][side],reason=r['reason'],ticks=r['ticks']))
    require(set(groups)=={'released',*ARMS} and len(baseline)==128 and
            all(len(g)==256 for g in groups.values()),'Missing matched experiment')
    return groups


def tactics(data):
    duties,held=Counter(),Counter()
    for r in data:
        duties.update(r['follow']['menus'])
        held.update(r['follow']['continued'])
    streaks=[r['follow']['longest'] for r in data]
    return dict(general_reviews=sum(r['reviews'] for r in data),
                general_menus=sum(sum(r['plans'].values()) for r in data),
                field_menus=sum(duties.values()),field_continued=sum(held.values()),
                continues_with_accepted_work=sum(r['follow']['keptWithWork'] for r in data),
                field_forced=sum(r['follow']['forced'] for r in data),
                duties={d:dict(menus=count,continued=held[d]) for d,count in sorted(duties.items())},
                longest=max(streaks),median_longest=median(streaks),
                games_three_or_more=sum(n>=3 for n in streaks))


def compare(base,team):
    d=changes(base,team)
    def example(a,b):
        return dict(board=a['board'],seed=a['seed'],seat=a['seat'],tally=a['tally'],
                    accepted=[a['accepted'],b['accepted']],order_digests=[a['orders'],b['orders']],
                    control=[a['points'],b['points']],casualties=[a['casualties'],b['casualties']])
    stable=[(a,b)for a,b in zip(base,team,strict=True)
            if a['tally']==b['tally'] and a['accepted']!=b['accepted']]
    return dict(d,unchanged_score_different_count=len(stable),
                first_same_result=example(*stable[0]) if stable else None)


def report(group,reference):
    return dict(**summary(group),behavior=tactics(group),versus_reference=compare(reference,group),
                endings=Counter(r['reason']for r in group))


def payoff(r):
    return r['tally'][0]+0.5*r['tally'][1]


def paired(data):
    # A vector per seed, preserving covariance across arms as well as seats.
    vectors={field:[] for field in FIELDS}
    for i in range(0,len(data['released']),2):
        start=data['released'][i]
        scores={}
        for key,values in data.items():
            pair=values[i:i+2]
            require(len(pair)==2 and all((r['board'],r['seed'],r['seat'])==
                (start['board'],start['seed'],side) for side,r in enumerate(pair)),
                'Unpaired seat or seed')
            scores[key]=(payoff(pair[0])+payoff(pair[1]))/2
        reference=scores.pop('released')
        require(reference==0.5,'Invalid mirror payoff')
        effects=[scores[key]-reference for key in ARMS]
        for wave in '12':
            effects.append(scores['titan'+wave]-scores['general'+wave]-scores['commander'+wave]+reference)
        effects.append(scores['titan2']-scores['titan1'])
        vectors[start['board']].append(tuple(effects))
    require(all(len(field)==32 for field in vectors.values()),'Unbalanced fields')
    return vectors


def intervals(vectors,repeats=ROUNDS):
    rng=Random(SALT)
    keys=(*ARMS,'interaction1','interaction2','wave2PairMinusWave1Pair')
    n=sum(len(v) for v in vectors.values())
    require(n>0 and repeats>=40 and len({len(v) for v in vectors.values()})==1,'Invalid bootstrap')
    est=[sum(column)/n for column in zip(*(v for field in vectors.values()for v in field),strict=True)]
    draws=[[] for _ in keys]
    # Equal-size pools imply equal field weight. Both paired observations
    # and the nonlinear General x commander contrasts move together.
    for _ in range(repeats):
        sample=[v for field in vectors.values()for v in rng.choices(field,k=len(field))]
        for target,col in zip(draws,zip(*sample,strict=True),strict=True):
            target.append(sum(col)/n)
    k=repeats//40
    out={}
    for key,point,draw in zip(keys,est,draws,strict=True):
        draw.sort()
        out[key]=dict(delta=point,central95=[draw[k],draw[-k-1]])
    return out


def analyse(data):
    base=data['released']
    measures=intervals(paired(data))
    for k in ARMS:
        require(changes(base,data[k])['mean_score_change']==measures[k]['delta'],'Inconsistent units')
    def restrict(rows,field,side=None):
        return [r for r in rows if (field is None or r['board']==field) and (side is None or r['seat']==side)]
    def sub(group,field=None,side=None):
        return report(restrict(group,field,side),restrict(base,field,side))
    by_arm={key:dict(total=sub(group),by_seat=[sub(group,side=j)for j in (0,1)],
                     by_field={fld:sub(group,fld) for fld in FIELDS},
                     field_by_seat={fld:[summary(restrict(group,fld,j))['wdl']for j in (0,1)]
                                    for fld in FIELDS})for key,group in data.items()}
    return dict(worlds=1672,starts=128,router_controls=8,primary=MAIN,rounds=ROUNDS,bootstrap_seed=SALT,
                primary_improves=measures[MAIN]['central95'][0]>0,estimates=measures,teams=by_arm)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    result=analyse(flatten(rows()))
    dest=BASE/'fresh.json'
    if parser.parse_args().write:
        dest.write_text(json.dumps(result,separators=(',',':'))+'\n')
    else:
        require(json.loads(dest.read_bytes())==result,'Scorecard diverged')
    print(result['estimates'],result['primary_improves'])
    for key,team in result['teams'].items():
        print(key,team['total']['wdl'],team['total']['behavior']['field_continued'])
