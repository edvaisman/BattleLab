"""Independent Python check of the scores reported by the TypeScript sim.

Run with Python 3.10+ in the folder containing the locked and retask results.
Uses only the standard library. This checks raw outcomes and metadata. Use
the game to replay battles and reproduce the physics.
"""
import argparse
from collections import Counter, defaultdict
from functools import lru_cache
import gzip
from hashlib import sha256
import json
from math import isclose
from pathlib import Path

MASK = 2**32 - 1
V1 = '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90'
DISTRICT = 'v3_district'
ORDINARY = [DISTRICT, 'neon_salt_plain_standard', 'neon_four_bells_standard',
            'neon_four_bells_mirrored', 'neon_long_orchard_wooded']
MIXED = {'mixed':16, 'peer':40, 'challenge':40, 'neon_north_market_peer_40v40':40}


def insist(ok, label):
    if not ok:
        raise ValueError(label)


@lru_cache(maxsize=None)
def bootstrap(length):
    """Independent FNV-1a seed and Mulberry32 integer stream."""
    state = 2166136261
    for b in b'pair-bootstrap-v1':
        state = (state ^ b) * 16777619 & MASK

    def draw():
        nonlocal state
        state = (state + 0x6d2b79f5) & MASK
        z = (state ^ (state >> 15)) * (state | 1) & MASK
        z ^= (z + (z ^ (z >> 7)) * (z | 61)) & MASK
        return ((z ^ (z >> 14)) * length) >> 32
    return [bytes(draw() for _ in range(length)) for _ in range(10000)]


def interval(pairs):
    n = len(pairs)
    if len(set(pairs)) == 1:
        return [pairs[0], pairs[0]]
    values = sorted(sum(map(pairs.__getitem__, indices)) / n for indices in bootstrap(n))
    return [values[249], values[9749]]


def content(path):
    if path.is_file():
        return path.read_bytes()
    return gzip.decompress(Path(str(path)+'.gz').read_bytes())


def cases(path):
    body = content(path)
    insist(body.endswith(b'\n'), 'Truncated '+path.name)
    return [json.loads(x) for x in body.splitlines()]


def load(folder, name):
    return json.loads(content(folder/name))


def points(g):
    if g['winner'] == 2:
        return .5
    return float(g['seat'] == g['winner'])


def mean(values):
    return sum(values) / len(values)


def score_line(games, metric):
    amounts = Counter(points(g) for g in games)
    insist([amounts[n] for n in (1,.5,0)] ==
           [metric[k] for k in ('wins','draws','losses')], 'W-D-L')
    insist(mean(list(map(points,games))) == metric['score'], 'Score')
    margins = [g['margin'] for g in games]
    insist(metric['margin'] == (None if None in margins else mean(margins)), 'Margin')


def pair_values(games):
    return [(points(games[i])+points(games[i+1]))/2 for i in range(0,len(games),2)]


def transfer_totals(games):
    result, sizes = Counter(), Counter()
    for g in games:
        marks = g['membership']
        sizes.update(marks['sizes'])
        insist(len(marks['moves']) == g['candidate']['transfers'], 'Missing receipt')
        for x in marks['moves']:
            at, last = x['tick'], x['end']
            insist(20 <= at <= last <= g['tick'] and at % 100 == 20, 'Transfer timing')
            insist(x['from'] >= 0 and x['to'] >= 0 and x['from'] != x['to'], 'Transfer sides')
            for tag in ('moved','entry','revision','arrived','leading'):
                insist(tag not in x or at < x[tag] <= last, 'Transfer event '+tag)
            if 'arrived' in x:
                insist(x['arrived']-x['entry'] >= 19, 'Shortened presence')
            if 'leading' in x:
                insist(g['points'] and x['leading'] >= x['arrived'], 'No scoring interval')
            result['shifts'] += 1
            result['moved'] += 'moved' in x
            result['alreadyInside'] += x['startInside'] > 0
            for tag, key in [('entry','entered'),('arrived','arrived'),('leading','leading')]:
                result[key+'FromOutside'] += int(not x['startInside'] and tag in x)
                if tag != 'entry':
                    result[key] += tag in x
            if 'arrived' in x:
                result['arrivedBeforeRevision'] += x['arrived'] < x.get('revision',last+1)
            else:
                result['endedBeforeArrival'] += x['stop'] == 'finished'
                result['reassignedBeforeArrival'] += x['stop'] == 'reassigned'
            result['onReport'] += x['cause'] != 'other'
            result['advancedTen'] += round(10*x['startDistance'])-round(10*x['bestDistance']) >= 100
    return result, dict(sizes)


def outcome(games, metric):
    n = len(games)//2
    insist([g['seat'] for g in games] == [0,1]*n, 'Unpaired seats')
    insist(n == metric['pairs'], 'Missing seeds')
    for g in games:
        insist(g['winner'] in (0,1,2) and g['digest'] and g['reason'] and g['tick'] >= 20,'Finish')
        t, k = g['points'], g['seat']
        insist(g['margin'] == (t[k]-t[1-k] if t else None), 'Invalid game margin')
        for team in ('candidate','opponent'):
            a = g[team]
            insist(a['orders'] >= a['routes'] >= a['arrived'] >= a['scoring'] >= 0, 'Arrival accounting')
            insist(a['orders'] >= a['transfers'] + a['releases'], 'Missing orders')
    score_line(games,metric)
    for seat in (0,1):
        score_line(games[seat::2],metric['seats'][seat])
    scores = pair_values(games)
    insist(metric['interval95'] == interval(scores), 'Incorrect paired interval')
    for tag in ('candidate','opponent','directives','tactics','assignments'):
        key = tag+'Totals' if tag in ('candidate','opponent') else tag
        sums = Counter()
        for g in games:
            sums.update(g[tag])
        insist(metric[key] == dict(sums), 'Wrong totals for '+key)
    shifts, sizes = transfer_totals(games)
    info = metric['membership']
    insist(info['sizes'] == sizes, 'Wrong command sizes')
    for k,x in info.items():
        insist(k == 'sizes' or shifts[k] == x, 'Wrong transfer total for '+k)
    return scores


def effect(a,b,reported):
    diff = [x-y for x,y in zip(pair_values(a),pair_values(b),strict=True)]
    insist(reported['delta'] == mean(diff) and reported['interval95'] == interval(diff), 'Paired effect')
    changes = Counter()
    for x,y in zip(a,b,strict=True):
        insist(x['seat']==y['seat'] and x.get('common')==y.get('common'), 'Changed opening')
        changes['changed'] += x['orders'] != y['orders']
        changes['winnerChanged'] += x['winner'] != y['winner']
        changes['better'] += points(x)>points(y)
        changes['worse'] += points(x)<points(y)
    insist(all(reported[k]==n for k,n in changes.items()), 'Paired counts')


def factorial(groups, metric):
    a,b,c,d = groups
    cells = list(zip(*(pair_values(x) for x in groups),strict=True))
    for label, samples in [
        ('general',[(b-a+d-c)/2 for a,b,c,d in cells]),
        ('commander',[(c-a+d-b)/2 for a,b,c,d in cells]),
        ('interaction',[d-b-c+a for a,b,c,d in cells]),
    ]:
        m=metric[label]
        insist(m['effect']==mean(samples) and m['interval95']==interval(samples), 'Factor '+label)
    keys = ['armyWithScriptedCommanders','armyWithLearnedCommanders',
            'commandersWithScriptedArmy','commandersWithLearnedArmy','combined']
    for k,(x,y) in zip(keys,[(b,a),(d,c),(c,a),(d,b),(d,a)],strict=True):
        effect(x,y,metric['conditional'][k])
    changed = [list(map(points,group)) for group in zip(*groups,strict=True)]
    insist([r['score'] for r in metric['changed']] == [x for x in changed if len(set(x))>1],
           'Interaction disagreements')


def full_tables(folder, summary, pins):
    """Validate the exact suite even if a caller supplies a different schedule."""
    main, ordinary, field = {}, {}, defaultdict(dict)
    after = defaultdict(set)
    lines = 0
    primary_roles = dict(both='neural-v2',general='general',commanders='commanders',
                         rules='command-rules',v1='neural-v1',fair='fair',
                         untrained='both',teacher='both',memoryless='memoryless')
    for family, labels, boards in [('primary',list(primary_roles),{DISTRICT:100}),
                                   ('transfer',['fair','v1','rules'],dict.fromkeys(ORDINARY,100)),
                                   ('field',['rules','general','commanders','both'],MIXED)]:
        for label in labels:
            raw = cases(folder/(family+'-'+label+'.jsonl'))
            games = defaultdict(list)
            first = 31000000 if family=='field' else 30000000
            mode = primary_roles[label]
            a,b = ('neural-v2',mode) if family=='transfer' else (mode,'fair')
            pin = (None if a in ('command-rules','fair','neural-v1') else
                   pins[label] if a=='both' else pins['selected'])
            for row in raw:
                id = row['id']
                check = (row['version'],row['v1'],row['candidate'],row['opponent'],row['weights'])
                insist(check==(1,V1,a,b,pin), 'Locked arm or model changed')
                insist(id in boards and row['seed']==first+len(games[id])//2, 'Unexpected evaluation seed')
                common = family=='primary'
                insist(row['opening']==('release' if common else 'free'), 'Opening')
                g,h = row['games']
                for item in (g,h):
                    insist(bool(item.get('common'))==common, 'Unverified opening')
                    if common:
                        after[row['seed']].add(item['common'])
                if a==b=='fair':
                    insist(g['digest']==h['digest'] and g['winner']==h['winner'] and
                           g['orders']==h['opponentOrders'] and h['orders']==g['opponentOrders'],
                           'Fair symmetry')
                games[id].extend((g,h))
                lines += 2
            insist(dict((k,len(g)//2) for k,g in games.items())==boards, 'Board sample sizes')
            if family=='primary':
                main[label]=games[DISTRICT]
            elif family=='transfer':
                ordinary[label]=games
            else:
                for k,game in games.items():
                    field[k][label]=game
    insist(len(after)==100 and all(len(h)==1 for h in after.values()), 'Shared opening changed')
    insist(lines==summary['games']==5888 and summary['pairs']==2944, 'Incomplete suite')
    insist(summary['selected']==pins['selected'], 'Policy pin')
    p=summary['primary']
    outcome(main['both'],p)
    lo,hi=p['interval95']
    insist(p['effect']==p['score']-.5 and p['effectInterval95']==[lo-.5,hi-.5], 'Primary change')
    decision='improvement' if lo>.5 else 'below parity' if hi<.5 else 'inconclusive'
    insist(p['verdict']==decision, 'Primary verdict')
    controls=p['controls']
    insist(controls.keys()==main.keys()-{'both'}, 'Primary opponents')
    for label,metric in controls.items():
        outcome(main[label],metric)
        effect(main['both'],main[label],metric['candidateMinusControl'])
    arms=['rules','general','commanders','both']
    factorial([main[tag] for tag in arms],p['factorial'])
    for k,games in ordinary.items():
        cells={v['id']:v for v in summary['transfer'][k]}
        insist(cells.keys()==games.keys(), 'Missing ordinary board')
        for board,g in games.items():
            outcome(g,cells[board])
    seen=set()
    for row in summary['field']:
        board=row['board'].split('/')[0]
        measurements=[field[board][arm] for arm in arms]
        for trial,metric in zip(measurements,row['results'],strict=True):
            outcome(trial,metric)
        factorial(measurements,row['factorial'])
        seen.add(board)
    insist(seen==MIXED.keys(), 'Missing field study')
    return lines


def substitutions(folder, summary, pin):
    first=32000000
    insist(summary['selected']==pin and summary['first']==first,'Transfer policy')
    records={(x['id'],x['mode']):x for x in summary['studies']}
    insist(len(records)==len(summary['studies'])==4, 'Transfer schedule')
    counter=0
    shared=defaultdict(set)
    for board,n in [(DISTRICT,100),('peer',40)]:
        for label in ['rules','selected']:
            item=records[board,label]
            rows=cases(folder/(board+'-'+label+'.jsonl'))
            insist(len(rows)==n, 'Transfer seeds')
            groups=defaultdict(list)
            never,later,denied=0,0,0
            for seed,row in enumerate(rows,first):
                identity=(row['v1'],row['seed'],row['id'],row['opponent'],row['version'])
                insist(identity==(V1,seed,board,'fair',1), 'Transfer fixture')
                insist(row['weights']==(pin if label=='selected' else None), 'Transfer actor')
                insist(row['candidate']==('both' if label=='selected' else 'command-rules'), 'Transfer mode')
                insist(row['opening']==('release' if board==DISTRICT else 'free'), 'Transfer opening')
                insist(len(row['games'])==2,'Transfer seat')
                for g,c in zip(row['games'],row['conditions'],strict=True):
                    normal=c['normal']
                    groups['normal'].append(g)
                    never+=int(not normal)
                    later+=int(c['first']['game']['candidate']['transfers']>0)
                    denied+=c['all']['suppressed']
                    insist(sum(t['count'] for t in normal)==g['candidate']['transfers'], 'Proposal count')
                    if board==DISTRICT:
                        insist(g['common'], 'Missing reserve release')
                        shared[seed].add(g['common'])
                    for key in ('first','all'):
                        branches=c[key]['attempts']
                        alt=c[key]['game']
                        groups[key].append(alt)
                        insist(branches[:1]==normal[:1], 'Different state at first change')
                        insist(normal or g==alt,'Null effect check')
                        count=c[key]['suppressed']
                        insist(count==(len(branches) if key=='all' else int(bool(normal))), 'Ignored choice')
                        insist(sum(t['count'] for t in branches[count:])==alt['candidate']['transfers'],
                               'Unexpected transfer')
                    counter+=3
            insist((item['gamesWithoutAttempt'],item['laterTransferAfterDelay'],
                    item['proposalsSuppressed'])==(never,later,denied),'Timing counts')
            base=groups['normal']
            outcome(base,item['normal'])
            for key in ('first','all'):
                outcome(groups[key],item[key]['result'])
                effect(base,groups[key],item[key]['effect'])
                expected=[(i//2+first,i%2,g['winner'],u['winner'])
                          for i,(g,u) in enumerate(zip(base,groups[key],strict=True)) if g['winner']!=u['winner']]
                insist(expected==[(x['seed'],x['seat'],x['original'],x['substitute'])
                                  for x in item[key]['flips']], 'Changed results')
    insist(all(len(v)==1 for v in shared.values()),'First world changed across actors')
    insist(counter==summary['games']==1680,'Transfer total')
    return counter


def filehash(filename):
    return sha256(content(filename)).hexdigest()


def development(root, selection):
    # Check every eligible checkpoint and the specified weighting, including
    # all three controls. Never scan unrelated exploratory trials.
    def update(k):
        if k=='preference':
            return 20
        return int(k.split('-')[-1]) if '-' in k else 0

    def key(a):
        board=a['boards'][0]
        return (-a['score'],-board['score'],-board['margin'],update(a['name']),a['name'])

    def alias(x):
        return {'teacher':'guided-0','untrained':'mixed-0'}.get(x,x)

    starts=[
        (DISTRICT,'release',8,45),(DISTRICT,'free',5,15),
        (ORDINARY[1],'free',20,8),(ORDINARY[2],'free',20,8),
        ('v3_court','free',12,8),('neon_league_games','free',12,8),
        ('neon_long_orchard_clearing','free',12,8)]
    played=set()
    for step,stage in [('initial','screen'),('revised','revised'),('confirmation','confirm')]:
        tables=selection[step]
        insist(sorted(tables,key=key)==tables, 'Incorrect development order')
        scale=2 if stage=='confirm' else 1
        first=17500000 if stage=='confirm' else 16500000
        for trial in tables:
            name=trial['name']
            file=selection['reuse'].get(stage+'-'+name,name)
            if stage=='screen':
                file=alias(file).removeprefix('mixed-')
            filename=root/'results'/(stage+'-'+file+'.jsonl')
            rows=cases(filename)
            played.add((filename,len(rows)))
            weights=None if name=='rules' else filehash(root/'frozen'/(alias(name)+'.json'))
            insist(trial['weights']==weights, 'Development policy file')
            cursor=0
            overall=0
            for board,(id,opening,n,weight) in zip(trial['boards'],starts,strict=True):
                count=n*scale
                subset=rows[cursor:cursor+count]
                cursor+=count
                insist(board['id']==id and board['opening']==opening and board['pairs']==count,'Bad board')
                games=[]
                for idx,row in enumerate(subset):
                    insist((row['seed'],row['id'],row['opening'],row['opponent'],row['weights'],row['v1'])==
                           (first+idx,id,opening,'fair',weights,V1),'Wrong development fixture')
                    insist(row['candidate']==('both' if weights else 'command-rules'),'Wrong controller')
                    insist([g['seat'] for g in row['games']]==[0,1], 'Seat pairing')
                    games.extend(row['games'])
                score_line(games,board)
                overall+=weight*board['score']
            insist(len(rows)==cursor==89*scale and isclose(overall/100,trial['score'],abs_tol=1e-13),
                   'Weighted result')
    finalists=[]
    for recipe,updates in [('mixed',6),('guided',3),('league',3),('repeat',3)]:
        rows=selection['revised'] if recipe=='repeat' else selection['initial']
        pool=[r['name'] for r in rows if r['name'].startswith(recipe+'-')]
        insist(sorted(map(update,pool))==list(range(20,20*(updates+1),20)), 'Missing update')
        finalists.append(pool[0])
    finalists.append('preference')
    insist(finalists==selection['shortlist'], 'Finalists')
    confirmation=[t for t in selection['confirmation'] if t['name'] in finalists]
    insist(len(confirmation)==5 and len(selection['confirmation'])==8,'Missing trial')
    top=confirmation[0]
    insist(all(selection['selected'][k]==top[k] for k in ('name','score','weights')), 'Selected pair')
    return sum(2*n for _,n in played)


def report(root):
    lock=root/'locked'
    manifest=load(lock,'schedule.json')
    selection=load(root,'selection.json')
    pins=manifest['weights']
    insist(filehash(root/'selection.json')==manifest['selection'], 'Selection hash')
    insist(pins['selected']==selection['selected']['weights'] and len(set(pins.values()))==3, 'Freeze')
    for name in ('teacher','untrained'):
        key=next(t['weights'] for t in selection['confirmation'] if t['name']==name)
        insist(pins[name]==key,'Missing control')
    count=development(root,selection)
    locked=load(lock,'summary.json')
    n=full_tables(lock,locked,pins)
    retask=root/'retask'
    m=substitutions(retask,load(retask,'summary.json'),pins['selected'])
    p=locked['primary']
    return dict(policy=selection['selected'],development_games=count,official_games=n,
                intervention_games=m,score=p['score'],interval95=p['interval95'],verdict=p['verdict'])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',nargs='?',default=Path('.'),type=Path)
    print(json.dumps(report(parser.parse_args().root),indent=2,allow_nan=False))
