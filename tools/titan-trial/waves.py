"""Both wide policies, same field, start, rival and side on every comparison."""
import json

from analysis import verify_archive, profile, view, changes
from series import BASE


def table(rows):
    pairs=list(rows)
    a,b=zip(*pairs,strict=True)
    return dict(wave1=profile(a),wave2=profile(b),effect=changes(a,b))


def summarize(one,two):
    first={(r['id'],r['seed'],r['opponent'],r['seat']):r for r in one if r['team']=='titan'}
    selected=set()
    pairs=[]
    for r in two:
        k=r['id'],r['seed'],r['opponent'],r['seat']
        if r.get('wave')!=2 or k in selected or k not in first:
            raise ValueError('Different start or reused opponent')
        selected.add(k)
        pairs.append((view(first[k],r['seat']),view(r,r['seat'])))
    if len(first)!=48 or len(pairs)!=36 or sum(a['opponent']=='neural-v2' for a,b in pairs)!=6:
        raise ValueError('Incomplete wave comparison')
    return {kind:table((a,b) for a,b in pairs if (a['opponent']=='neural-v2')==(kind=='headToHead'))
            for kind in ('profiles','headToHead')}


if __name__=='__main__':
    report=summarize(verify_archive('replay'),verify_archive('wave2'))
    path=BASE/'waves.json'
    data=json.dumps(report,indent=2)+'\n'
    if path.exists() and path.read_text()!=data:
        raise ValueError('Changed diagnostic results')
    path.write_text(data)
    for title,pair in report.items():
        print(title,pair['wave1']['total']['wdl'],pair['wave2']['total']['wdl'],pair['effect'])
