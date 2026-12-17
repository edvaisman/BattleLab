"""Prepare a compact local match log and evidence for the field report."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import argparse
import json

def source(root,rev):
    root = root.resolve()
    assert len(rev) == 40 and all(c in '0123456789abcdef' for c in rev)
    def read(p):
        return json.loads((root/p).read_bytes())
    def lines(p):
        with (root/p).open() as f:
            for s in f:
                yield json.loads(s)
    training = read('training.json')
    selection = read('selection.json')
    preference = read('preference/report.json')
    teacher = read('teacher/report.json')
    evaluation = read('locked/summary.json')
    schedule = read('locked/schedule.json')
    switching = read('retask/summary.json')
    parity = read('profile-live-parity.json')
    profile = read('profile-live.json')
    assert switching['games']==1680
    assert switching['selected']==parity['weights']==profile['sha256']==evaluation['selected']
    assert all(y['exact_after_rounding'] for y in parity['roles'].values())
    assert profile['params']=={'general':32243,'commander':13587}
    pins = schedule['weights']
    assert schedule['selection']==sha256((root/'selection.json').read_bytes()).hexdigest()
    assert evaluation['selected']==selection['selected']['weights']==pins['selected']
    def observation(key,row,g):
        stats=g['candidate']
        moves=g['membership']['moves']
        return [key,row['id'],row['seed'],g['seat'],g['winner'],g['tick'],
                g['reason'],g['margin'],g['first'],stats['orders'],stats['transfers'],
                stats['releases'],stats['arrived'],stats['scoring'],
                g['digest'],g.get('common',''),sum('arrived' in m for m in moves),moves]
    log = []
    total_moves = Counter()
    for study,alias,actor,rival,weight in schedule['arms']:
        for row in lines('locked/'+study+'-'+alias+'.jsonl'):
            assert row['candidate']==actor and row['opponent']==rival
            assert row['weights']==pins.get(weight)
            for g in row['games']:
                moves = g['membership']['moves']
                if actor=='neural-v2' and rival=='fair':
                    total_moves['worlds']+=1
                    total_moves['total']+=len(moves)
                    total_moves['gamesWithShift']+=int(bool(moves))
                    for m in moves:
                        total_moves['fromOutside']+=int(not m['startInside'])
                        total_moves['arrivedFromOutside']+=int(not m['startInside'] and 'arrived' in m)
                        total_moves['changedFirstOrder']+=int('revision' in m)
                log.append(observation(study+'-'+alias,row,g))
    assert len(log)==evaluation['games']==5888
    assert total_moves['worlds']==1472
    assert all(r[10]==len(r[17]) and r[16]<=r[10] for r in log)
    selected_fair=[evaluation['primary'],*evaluation['transfer']['fair'],
                   *(x['results'][3] for x in evaluation['field'])]
    assert sum(t['membership']['shifts'] for t in selected_fair)==total_moves['total']
    assert all('sizes' in t['membership'] for t in selected_fair)
    assert len({tuple(x[:4]) for x in log})==len(log)
    assert sum(x[0]=='primary-both' and x[4]==x[3] for x in log)==evaluation['primary']['wins']
    assert sum(x[0]=='primary-both' and x[4]==2 for x in log)==evaluation['primary']['draws']
    for row in switching['studies']:
        mode=row['mode']
        board=row['id']
        totals=Counter()
        for record in lines('retask/'+board+'-'+mode+'.jsonl'):
            assert record['id']==board
            assert record['weights']==(pins['selected'] if mode=='selected' else None)
            for base,alternative in zip(record['games'],record['conditions'],strict=True):
                for name,r in [('normal',base),('first',alternative['first']['game']),('all',alternative['all']['game'])]:
                    totals[name]+=int(r['winner']==r['seat'])
                    totals[name+'-draw']+=int(r['winner']==2)
                    log.append(observation('shifts-'+mode+'-'+name,record,r))
        for name in ['normal','first','all']:
            metric=row[name] if name=='normal' else row[name]['result']
            assert totals[name]==metric['wins'] and totals[name+'-draw']==metric['draws']
    assert len(log)==len({tuple(x[:4]) for x in log})==7568
    trace = list(lines('trace-final.jsonl'))
    branches=[t for t in trace if t['eligible']]
    effect = dict(all=len(trace),eligible=len(branches),
                  motion=sum('motion' in t['events'] for t in branches),
                  combat=sum('combat' in t['events'] for t in branches),
                  winners=sum(t['chosen']['winner']!=t['other']['winner'] for t in branches),
                  examples=[dict(id=t['id'],seed=t['seed'],seat=t['side'],tick=t['interventionTick'],
                               choice=t['choice'],alternative=t['alternative'],
                               original=t['chosen']['winner'],other=t['other']['winner'],
                               motion=t['events'].get('motion',{}).get('tick'),
                               combat=t['events'].get('combat',{}).get('tick')) for t in branches])
    live = list(lines('show-live.jsonl'))
    for r in live:
        name = 'live-'+r['game']
        file = root/'maps'/(name+'.json')
        if file.exists():
            doc = read(Path("maps")/(name+".json"))
            assert r['ordinary']['digest']==doc['digest'] and r['sha256']==doc['sha256']
    assert len(live) == 4
    observations = list(lines('probe-live.jsonl'))
    assert all(x['weights']==pins['selected'] for x in observations)
    probes={}
    for actor in ['general','commander']:
        probes[actor]={}
        for k in observations[0][actor]:
            probes[actor][k]={v:sum(row[actor][k][v] for row in observations)
                              for v in ['decisions','memory','preference','picks']}
        assert not probes[actor]['id']['memory'] and not probes[actor]['id']['preference']
    variations={}
    for run in ['vary-rules2','vary-live']:
        rows = list(lines(run+'.jsonl'))
        assert len(rows)==32
        variations[run]={}
        for key in ['equipment','protection','drill','label']:
            tests=[r for r in rows if r['variant']==key]
            assert len(tests)==8
            variations[run][key]={k:sum(k in r['first'] for r in tests)
                                   for k in ['orders','own','plan','local','motion','combat']}
    restore=list(lines('recover-live.jsonl'))
    audit = list(lines('inspect-live.jsonl'))
    catalog = list(lines('inspect-catalog.jsonl'))
    assert len(catalog)==51
    checks = dict(recovery=len(restore), reloads=sum(len(r['reloads']) for r in restore),
                  checkpoints=sum(r['checks'] for r in restore), audited=len(audit),
                  catalog=len(catalog), reviews=sum(r['counts']['reviews'] for r in audit))
    # Store each probability interval and conditional comparison once.
    def shorten(t):
        t['changedCount']=len(t.pop('changed'))
    shorten(evaluation['primary']['factorial'])
    for row in evaluation['field']:
        shorten(row['factorial'])
    return dict(revision=rev,summary=evaluation, log=log, schedule=schedule, training=training,
                preference=preference, teacher=teacher, selection=selection,checks=checks,
                retask=switching, profile=profile, parity=parity, trace=effect, observed=live, moves=total_moves, probes=probes, variations=variations)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('revision')
    args=p.parse_args()
    result=source(args.root,args.revision)
    (args.root/'report-data.json').write_text(json.dumps(result,separators=(',',':'),allow_nan=False))
    print(result['summary']['games'],'games',result['checks'],result['trace'])
