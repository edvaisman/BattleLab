"""Fixed-General match ledger, checkpoint choice and paired estimates."""
import argparse
from collections import Counter
from functools import partial
from hashlib import sha256
import json
from pathlib import Path
from random import Random

from field_credit import (RELEASED, PIN, FIELD, DISTRICT, PLANS, checksum, collect, encode,
                          fixtures, outcome, read)


def verify(job, row, pin, player):
    if (row['weights'] != pin or row['player'] != player
            or any(row[k] != v for k, v in job.items())):
        raise ValueError('Wrong contestant')
    if (row['field'] != ('profiles-v8' if job['id'] in FIELD else 'original')
            or bool(row.get('common')) != (job['id'] == DISTRICT)
            or row['accepted'] < 0 or min(row['tactics'].values(), default=0) < 0
            or len(row['first']) != 16 or len(row['orders']) != 16):
        raise ValueError('Unexpected setup or missing history')
    outcome(job, row['base'])
    if 'change' in row:
        c = row['change']
        if (player not in ('learn', 'once') or c['tick'] % 100 != 20
                or c['slot'] < 0 or c['tick'] > row['base']['ticks']
                or c['from'] == c['to'] or c.get('report', -1) > c['tick']):
            raise ValueError('Invalid disagreement')


def policy(root, team):
    if team in ('released', 'rules'):
        return RELEASED
    if team not in ('round1', 'round2', 'round3', 'candidate', 'once'):
        raise ValueError('Unknown team')
    if team in ('candidate', 'once'):
        selected = json.loads((root/'selection.json').read_bytes())
        model = policy(root, selected['team'])
        if selected['weights'] != checksum(model):
            raise ValueError('Selection changed')
        return model
    ref = root/team/'team.json'
    report = json.loads((root/team/'report.json').read_bytes())
    if report['output'] != checksum(ref) or report['ledger'][0]['source'] != PIN:
        raise ValueError('Changed team')
    return ref


def matchups(root, stage, team, workers=0):
    source = policy(root, team)
    player = team if team in ('released', 'rules', 'once') else 'learn'
    path = root/stage/team
    games = list(fixtures(stage))
    check = partial(verify, player=player)
    if workers:
        collect(path, games, source, workers, check=check, args=(player,))
    rows = list(read(path, games, checksum(source), check))
    for a, b in zip(rows[::2], rows[1::2]):
        if a.get('common') != b.get('common'):
            raise ValueError('The release changed between seats')
        if team == 'released' and a['rival'] == 'neural-v2':
            if a['base']['digest'] != b['base']['digest'] or a['base']['score']+b['base']['score'] != 1:
                raise ValueError('Identical controllers did not reproduce')
    return rows


def summary(rows):
    scores = [r['base']['score'] for r in rows]
    return dict(games=len(rows), wdl=[scores.count(x) for x in (1, .5, 0)],
                score=sum(scores)/len(scores),
                seats=[sum(scores[i::2])/len(scores[i::2]) for i in (0, 1)],
                orders=sum(r['accepted'] for r in rows),
                transfers=sum(r['transfers'] for r in rows),
                losses=sum(r['base']['losses'][r['seat']] for r in rows),
                tactics=sum((Counter(r['tactics']) for r in rows), Counter()))


def record(rows):
    table = [encode(r)+'\n' for r in rows]
    return dict(**summary(rows), digest=sha256(''.join(table).encode()).hexdigest())


def seal(path, obj):
    data = json.dumps(obj, indent=2, allow_nan=False)+'\n'
    if path.exists() and path.read_text() != data:
        raise ValueError(f'Different previous result at {path}')
    path.write_text(data)


def paired(old, new):
    if len(old) != len(new) or not old or len(old) % 2:
        raise ValueError('Incomplete comparison')
    effects, changed, first = [], 0, 0
    for i, (a, b) in enumerate(zip(old, new)):
        if (a['seat'] != i % 2 or any(a.get(k) != b.get(k)
                for k in ('id', 'seed', 'seat', 'rival', 'field', 'common', 'first'))):
            raise ValueError('Different games or first General plan')
        if i % 2 and any(a[k] != old[i-1][k] for k in ('id', 'seed', 'rival')):
            raise ValueError('Incomplete pair')
        if b['player'] in ('learn', 'once') and a['player'] == 'released' and not b.get('change'):
            if a['orders'] != b['orders'] or any(v != b['base'][k] for k, v in a['base'].items()
                                                 if k != 'digest'):
                raise ValueError('Changed execution with identical choices')
        first += int('change' in b)
        changed += a['orders'] != b['orders']
        effects.append(b['base']['score']-a['base']['score'])
    return dict(up=sum(x > 0 for x in effects), down=sum(x < 0 for x in effects),
                same=effects.count(0), changed=changed, disagreements=first,
                delta=sum(effects)/len(effects)), [(a+b)/2 for a, b in zip(effects[0::2], effects[1::2])]


def interval(strata, n=10000):
    # Resample whole seed pairs within each equally weighted matchup.
    rng = Random(3731)
    sample = sorted(sum(sum(rng.choices(block, k=len(block)))/len(block) for block in strata)
                    /len(strata) for _ in range(n))
    return [sample[int(.025*n)], sample[int(.975*n)-1]]


def compare(stage, old, new):
    total, _ = paired(old, new)
    pos = 0
    games, strata = [], []
    for board, rival, n in PLANS[stage][1]:
        end = pos+2*n
        a, b = old[pos:end], new[pos:end]
        if not all(x['id'] == board and x['rival'] == rival for x in a) or len(a) != 2*n:
            raise ValueError('Missing or reordered matchup')
        diag, block = paired(a, b)
        strata.append(block)
        games.append(dict(id=board, rival=rival, old=summary(a), new=summary(b),
                          effect=diag, ci=interval([block])))
        pos = end
    if pos != len(old):
        raise ValueError('Unexpected extra matchup')
    if stage != 'transfer':
        total['ci'] = interval(strata)
    return dict(old=record(old), new=record(new), comparisons=games,
                aggregate=total if stage != 'transfer' else None)


def select(root):
    baseline = matchups(root, 'dev', 'released')
    scores = {'released': record(baseline)}
    seen = {PIN: 'released'}
    for i in (1, 2, 3):
        team = f'round{i}'
        pin = checksum(policy(root, team))
        if pin in seen:
            continue
        rows = matchups(root, 'dev', team)
        effect, _ = paired(baseline, rows)
        scores[team] = dict(**record(rows), effect=effect)
        seen[pin] = team
    if len(seen) == 1:
        raise ValueError('No new model, report the null')
    best = max((k for k in scores if k != 'released'), key=lambda k: scores[k]['score'])
    result = dict(team=best, weights=checksum(policy(root, best)), development=scores)
    seal(root/'selection.json', result)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=['dev', 'primary', 'transfer', 'select', 'report'])
    parser.add_argument('--team')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--workers', type=int, default=4)
    cfg = parser.parse_args()
    if cfg.stage == 'select':
        print(encode(select(cfg.out)))
    elif cfg.stage == 'report':
        for stage, team in [('dev','once'),('primary','candidate'),('primary','rules'),('transfer','candidate')]:
            base = matchups(cfg.out, stage, 'released')
            test = matchups(cfg.out, stage, team)
            if team == 'once':
                full = matchups(cfg.out, stage, select(cfg.out)['team'])
                if any(a.get('change') != b.get('change') for a,b in zip(full,test)):
                    raise ValueError('Wrong first disagreement')
            data = compare(stage, base, test)
            seal(cfg.out/f'{stage}-{team}.json', data)
            print(stage, team, data['aggregate'], flush=True)
    else:
        if cfg.stage != 'dev' and not (cfg.out/'selection.json').exists():
            parser.error('Freeze the model before playing a test')
        if not cfg.team or cfg.workers < 1:
            parser.error('Specify the team and a positive worker count')
        print(encode(record(matchups(cfg.out, cfg.stage, cfg.team, cfg.workers))), flush=True)
