"""Offline check of all accepted work replaced before arrival, and all matched continuations."""
import argparse
from collections import Counter
from hashlib import sha256

from field_compare import seal
from field_verify import get, require, unpack
from neon_timing import TARGET, report


def add_outcomes(cases):
    scores = Counter()
    for r in cases:
        w = r['windows'][-1]
        scores['cases'] += 1
        scores['moved'] += int(r['moves'] >= 0)
        scores['full30'] += int(w['ticks']==600)
        for name in ('stock','keep'):
            u = w[name]
            for item in u['squad']:
                scores[name+'PeopleTicks'] += item['peopleTicks']
                a = item['arrived']
                hit = 0 <= a < item['valid']
                direct = hit and (item['nextOrder'] < 0 or a < item['nextOrder'])
                scores[name+'Arrival'] += int(hit)
                scores[name+'BeforeNext'] += int(direct)
    return scores


def check_fork(r, base, seat):
    f, initial, kept = r['fork'], r['initial'], r['kept']
    require(f['to']=='continue' and f['from']!='continue' and f['slot']>=0 and
            initial['time']==f['tick'] and f['tick']%100==20 and
            all(len(initial[k])==16 for k in ('prefix','choice','unchanged')) and
            sorted(a['j']for a in initial['work'])==f['accepted'] and
            all(u['j'] in f['accepted'] and u['issued']<f['tick'] for u in f['earlier']),
            'No real alternative')
    require(kept['winner'] in (0,1,2) and kept['reason'] and len(kept['digest'])==16 and
            kept['score']==(.5 if kept['winner']==2 else int(kept['winner']==seat)) and
            kept['margin']==kept['points'][seat]-kept['points'][1-seat], 'Bad outcome')
    last = min(600, min(base['ticks'],kept['ticks'])-f['tick']+1)
    limits = sorted({min(last,t)for t in (100,200,600)})
    require(last>0 and [w['ticks']for w in r['windows']]==limits and -1<=r['moves']<last,
            'Missing observations')
    for w in r['windows']:
        for name in ('stock','keep'):
            units = w[name]['squad']
            require([a['unit'] for a in units]==[g['id'] for g in f['earlier']], 'Member mismatch')
            for a in units:
                require(-1<=a['arrived']<a['valid']<=w['ticks'] and
                        -1<=a['nextOrder']<w['ticks'] and a['peopleTicks']>=0, 'Bad window')
    return kept['score']-base['score']


def summary():
    table = get(TARGET/'results.json')
    files = table.pop('files')
    rows = {t:unpack(TARGET,[p]) for t,p in files.items()}
    require(report(rows,get(TARGET/'reported.json'))==table, 'Different source')
    updates = get(TARGET/'updates.json')
    cases, changes, matches, replacements = [], [], [], []
    for i, (u, released) in enumerate(zip(updates, rows['released'][72:], strict=True)):
        a = get(TARGET/f'continue-{i}.json')
        require(a['base']['digest']==a['nullDigest']==u['digest']==released['base']['digest'] and
                all(a[k]==u[k]==released[k] for k in ('id','seed','seat')) and
                all(a['base'][k]==released['base'][k] for k in ('winner','reason','margin','ticks','score'))
                and len(u['updates'])==released['tally']['superseded'], 'Broken original or twin')
        eligible = sorted((o['tick'],o['unit']) for o in u['updates'] if o['progress'] and o['noOrders'])
        observed = sorted((c['fork']['tick'],v['id']) for c in a['forked'] for v in c['fork']['earlier'])
        require(eligible==observed and len({(c['fork']['tick'],c['fork']['slot']) for c in a['forked']})
                ==len(a['forked']), 'Missing or duplicated continuation')
        local = [check_fork(c,a['base'],a['seat'])for c in a['forked']]
        changes.extend(local)
        matches.append(dict(id=a['id'],seed=a['seed'],seat=a['seat'],opportunities=len(eligible),
                            keptImproved=sum(d>0 for d in local),keptHurt=sum(d<0 for d in local),
                            same=local.count(0)))
        cases.extend(a['forked'])
        replacements.extend(u['updates'])
    return dict(replaced=len(replacements),inside=sum(u['inside'] for u in replacements),
                sameGoal=sum(u['sameGoal']for u in replacements),
                progress=sum(u['progress'] for u in replacements),
                reversal=sum(u['reversal']for u in replacements),
                assignments=sum(len(c['fork']['earlier']) for c in cases),
                helped=sum(d>0 for d in changes),hurt=sum(d<0 for d in changes),same=changes.count(0),
                games=matches, windows=add_outcomes(cases),
                digest=sha256(b''.join((TARGET/name).read_bytes() for name in
                        ['updates.json']+[f'continue-{i}.json'for i in range(6)])).hexdigest())


if __name__=='__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--archive',action='store_true')
    result = summary()
    if ap.parse_args().archive:
        seal(TARGET/'retention.json', result)
    require(get(TARGET/'retention.json')==result,'Changed retention summary')
    print({k:v for k,v in result.items() if k not in ('games','digest')})
