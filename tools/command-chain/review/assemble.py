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


def compare(root, report):
    raw = (root/"commander-pairs.json").read_bytes()
    pairs = json.loads(raw)
    assert pairs["version"] == 1 and pairs["seed"] == 30000003
    assert pairs["weights"] == json.loads((root/"locked/schedule.json").read_bytes())["weights"]["selected"]
    rows = pairs["rows"]
    assert len(rows) == 200
    assert [(r["seed"], r["seat"]) for r in rows] == [
        (30000000 + i//2, i%2) for i in range(200)]
    for target, trial in (("learned", "primary-both"), ("rules", "primary-general")):
        path = root/"locked"/(trial+".jsonl")
        originals = [g for line in path.read_text().splitlines() for g in json.loads(line)["games"]]
        view = [r for r in report["log"] if r[0]==trial] if report else []
        if report:
            assert len(view) == len(originals)
        for n, (o, r) in enumerate(zip(originals, rows, strict=True)):
            assert o["common"] == r["common"] and o["seat"] == r["seat"]
            assert o["winner"] in (0, 1)
            metrics = r[target]
            assert metrics["won"] == int(o["seat"] == o["winner"])
            assert metrics["digest"] == o["digest"] and metrics["points"] == o["points"]
            assert all(metrics[key] == o["candidate"][key] for key in ("orders", "transfers"))
            if report:
                assert view[n][14:16] == [o["digest"],o["common"]]
        for seat, x in enumerate(pairs["examples"]):
            assert x["seat"] == seat
            g, = (r[target] for r in rows if r["seed"] == pairs["seed"] and r["seat"] == seat)
            run = x[target]
            assert run["digest"] == g["digest"] and run["steps"][-1]["score"] == g["points"]
            assert run["steps"][-1]["tick"] == g["finish"]
            assert all(f["tick"] == min(g["finish"],(i+1)*20) for i,f in enumerate(run["steps"]))
            c = run["commands"][x["first"]]
            assert c["tick"] == 520 and c["army"]["order"] == "protect" and c["army"]["focus"] == 0
            m, count = ("sweep", 2) if target == "learned" else ("anchor", 5)
            assert len(c["accepted"]) == count and all(job["method"] == m for job in c["accepted"])
    return base64.b64encode(gzip.compress(raw, 9, mtime=0)).decode()


def page(root, out, replays_only, with_pairs=False):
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
    if with_pairs:
        data['pairs'] = compare(root, report)
        template = template.replace("<!--COMPARE-->", source("compare.html"))
        template = template.replace("/*COMPARE_JS*/", source("compare.js"))
        if replays_only:
            template = template.replace('the same battle from the start.</p>', 'the same battle from the start.</p><a href="#commanders">Compare commanders ↓</a>')
        else:
            template = template.replace('<a href="#score">Tests</a>', '<a href="#commanders">Orders</a><a href="#score">Tests</a>')
    raw = json.dumps(data, ensure_ascii=False, separators=(',',':'), allow_nan=False).replace('<',r'\u003c')
    css = source('style.css') + (source('scores.css') if report else '')
    if with_pairs:
        css += source('compare.css')
    js = (source('scores.js').replace('/*REGROUP*/', source('regroup.js'))
          .replace('/*DIRECT*/', source('direct.js'))
          .replace('/*HOLD_FIELDS*/', source('holds.js'))) if report else ''
    text = template.replace('/*STYLE*/',css).replace('/*SCORES*/',js).replace('/*MAP*/',source('map.js'))
    out.write_text(text.replace('/*DATA*/',raw))
    print(out,out.stat().st_size,len(catalog),'replays')


if __name__=='__main__':
    if not __debug__:
        raise RuntimeError("Keep assertions enabled")
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('output',type=Path)
    p.add_argument('--replays-only',action='store_true')
    p.add_argument('--pairs',action='store_true')
    a=p.parse_args()
    page(a.root,a.output,a.replays_only,a.pairs)
