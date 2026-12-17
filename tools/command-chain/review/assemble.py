"""Build the offline command replay with or without the locked scorecard."""
from pathlib import Path
import argparse
from hashlib import sha256
import base64
import json
import gzip


def extract(path, label, launch):
    payload = path.read_bytes()
    doc = json.loads(payload)
    assert doc['winner'] in [0,1,2] and doc['reason'] and doc['tick']==doc['frames'][-1]['tick']
    assert sha256(doc['scenario'].encode()).hexdigest()==doc['sha256']
    assert doc['version']==1 and doc['reviews']
    for f in doc['frames']:
        assert sum(u['shown'] for u in f['units'])*4 == len(base64.b64decode(f['people']))
    assert launch['sha256'] == doc['sha256'] and launch['final'] == doc['digest']
    assert launch['suffix'].startswith(('?', '#battle='))
    return dict(label=label, launch=launch['suffix'], gzip=base64.b64encode(gzip.compress(payload,9,mtime=0)).decode())


def page(root, out, replays_only):
    here = Path(__file__).resolve().parent
    source = lambda f:(here/f).read_text()
    template = source('index.html')
    catalog = [('live-district','Market District · 2,000'), ('live-peer','Relay · 40 vs 40'),
               ('live-challenge','Relay · 250 vs 40'), ('live-mixed','Ridge · 5,000'),
               ('rules-district','District · Rules control'),('rules-peer','Relay · Rules control')]
    report = None
    if replays_only:
        template = template.replace('class="verdict reportOnly" id="verdict"></div>',
          'class="verdict" id="verdict"><div class="eyebrow">Six complete replays</div>'
          '<p>The first four use trained opponents. Both sides follow the rules in the last two. '
          'Choose a decision below to see the orders, then play the same battle from the start.</p></div>')
    else:
        report = json.loads((root/'report-data.json').read_text())
        assert len(report["log"]) == 7568
    links = json.loads((root/'replay-links.json').read_bytes())
    data = dict(maps=[extract(root/'maps'/(key+'.json'),label,links[key]) for key,label in catalog], report=report)
    raw = json.dumps(data, ensure_ascii=False, separators=(',',':'), allow_nan=False).replace('<',r'\u003c')
    css = source('style.css') + (source('scores.css') if report else '')
    js = source('scores.js') if report else ''
    text = template.replace('/*STYLE*/',css).replace('/*SCORES*/',js).replace('/*MAP*/',source('map.js'))
    out.write_text(text.replace('/*DATA*/',raw))
    print(out,out.stat().st_size,len(catalog),'replays')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('output',type=Path)
    p.add_argument('--replays-only',action='store_true')
    a=p.parse_args()
    page(a.root,a.output,a.replays_only)
