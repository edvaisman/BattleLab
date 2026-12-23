"""Replay consistency and controlled role swaps. These diagnostics share maps and seeds."""
from collections import Counter
from pathlib import Path
from statistics import mean
import json

from series import BASE, schedule, check


def verify_archive(stage):
    rows = [json.loads(line) for line in (BASE/(stage+'.jsonl')).read_text().splitlines()]
    for (job, expected), row in zip(schedule(stage), rows, strict=True):
        if check(job, row, expected):
            raise ValueError(f'Mismatched published result on {job}')
    return rows


def view(row, side):
    return dict(board=row['id'], seed=row['seed'], seat=side, opponent=row['opponent'],
                tally=[1,0,0] if row['winner']==side else [0,1,0] if row['winner']==2 else [0,0,1],
                points=row['control'][side]-row['control'][1-side],
                casualties=row['casualties'][side], present=row['present'][side], orders=row['orders'][side],
                **row['counts'][side])


def summary(arms):
    rows=list(arms)
    w,d,l=(sum(r['tally'][i] for r in rows) for i in range(3))
    return dict(games=len(rows), wdl=[w,d,l], score=(w+.5*d)/len(rows),
                mean_control_margin_in_seconds=mean(r['points'] for r in rows)/20,
                orders=sum(r['accepted'] for r in rows), active_transfers=sum(r['transfers'] for r in rows),
                reserve_entries=sum(r['reserve'] for r in rows),
                casualties=sum(r['casualties'] for r in rows), present=sum(r['present'] for r in rows),
                plans=sum((Counter(r['plans']) for r in rows), Counter()),
                tactics=sum((Counter(r['tactics']) for r in rows), Counter()))


def profile(rows):
    return dict(total=summary(rows),
                by_seat=[summary(r for r in rows if r['seat']==side) for side in range(2)],
                by_board={field:summary(r for r in rows if r['board']==field)
                          for field in sorted({r['board'] for r in rows})},
                by_opponent={opp:summary(r for r in rows if r['opponent']==opp)
                             for opp in sorted({r['opponent'] for r in rows})})


def changes(a,b):
    values=[]
    moves=0
    for old,new in zip(a,b,strict=True):
        if any(old[k]!=new[k] for k in ('board','seed','seat','opponent')):
            raise ValueError('Level comparison must be matched by board, seed, seat, and opponent')
        values.append((new['tally'][0]+.5*new['tally'][1])-(old['tally'][0]+.5*old['tally'][1]))
        moves+=int(old['orders']!=new['orders'])
    return dict(gains=sum(x>0 for x in values),reversals=sum(x<0 for x in values),
                unchanged=values.count(0),mean_score_change=mean(values),order_changes=moves)


def analyse(replay,levels):
    # Every two viewpoint rows below share a single game for mirror players.
    origin={}; router={}; same={}; active={}
    for r in levels:
        k=r['id'],r['seed']
        if r['team']=='released':
            origin[k]=r
        elif r['team']=='routed':
            router[k]=r
        elif r['team']=='mirror':
            same[k]=r
        else:
            active[k,r['seat'],r['team']]=r
    if not (len(origin)==len(router)==len(same)==9 and len(active)==36):
        raise ValueError('Wrong number of controls')
    for key,base in origin.items():
        if router[key]!={**base,'team':'routed'}:
            raise ValueError('The offline controller changed an identical game')
    arms={k:[] for k in ['released','general','commander','titan']}
    opponents=[]
    outcomes=[]
    for r in replay:
        if r['team']!='titan' or r['opponent']!='neural-v2':
            continue
        k,s=(r['id'],r['seed']),r['seat']
        by_arm=dict(released=origin[k],general=active[k,s,'general'],commander=active[k,s,'commander'],titan=r)
        for team, game in by_arm.items():
            arms[team].append(view(game,s))
        opponents.append(view(r,1-s))
        outcomes.append(dict(board=k[0],seed=k[1],seat=s,winner={t:p['winner'] for t,p in by_arm.items()}))
    profiles=[view(r,r['seat'])for r in replay if r['team']=='released']
    wide=[view(r,r['seat'])for r in replay if r['team']=='titan' and r['opponent']!='neural-v2']
    key=lambda r:tuple(r[x] for x in ('board','seed','seat','opponent'))
    ordinary={key(r):r for r in profiles}
    if len(ordinary)!=40 or len(set(map(key,wide)))!=30:
        raise ValueError('Missing or duplicate profile games')
    matched=[ordinary[key(r)] for r in wide]
    common=dict(released=profile(matched),titan=profile(wide),difference=changes(matched,wide))
    estimates={team:profile(rows) for team,rows in arms.items()}
    effects={}
    for a,b in [('released','general'),('released','commander'),('released','titan'),
                ('general','titan'),('commander','titan')]:
        effects[a+'_to_'+b]=changes(arms[a],arms[b])
    rate=lambda arm:estimates[arm]['total']['score']
    return dict(reproduction_games=len(replay),additional_games=len(levels),
                released_vs_profiles=profile(profiles),matched_profiles=common,
                v2_against_titan=summary(opponents),levels=estimates,
                titan_mirror_winners=Counter(str(r['winner']) for r in same.values()),
                v2_mirror_winners=Counter(str(r['winner']) for r in origin.values()),
                exact_router_controls=len(origin),paired=effects,
                interaction=rate('titan')-rate('commander')-rate('general')+rate('released'),
                matched=outcomes)


if __name__=='__main__':
    data=analyse(verify_archive('replay'),verify_archive('levels'))
    path=BASE/'comparison.json'
    string=json.dumps(data,indent=2)+'\n'
    if path.exists() and path.read_text()!=string:
        raise ValueError('Prior result differs')
    path.write_text(string)
    for name,arm in data['levels'].items():
        print(name,arm['total'])
    print('Paired',data['paired'],'interaction',data['interaction'])
