"""Bind the Ridge viewer to the same recorded games as the command trial."""
import argparse
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FILES = ROOT / 'benchmarks/v3/profiles/v4/trained'
VERSION = '60ecb839edcc24f542005ee74c772e30c014e003'


def read(file):
    data = (FILES / file).read_bytes()
    if file.endswith('.gz'):
        data = gzip.decompress(data)
    return [json.loads(line) for line in data.splitlines()]


def validate():
    block = json.loads((FILES.parent / 'frozen.json').read_bytes())
    weights = ROOT / 'packages/simulation-core/src/v3/chain/weights.json'
    assert sha256(weights.read_bytes()).hexdigest() == block['weights']
    observed = read('replays.jsonl')
    menus = read('offers.jsonl.gz')
    studies = read('responses.jsonl.gz')
    profiles = block['field']['profiles']
    assert len(observed) == len(menus) == len(block['games']) == 10
    assert len(studies) == 2 and len(profiles) == 5
    seen = set()
    counts = Counter()
    for i, (record, match, menu) in enumerate(zip(block['games'], observed, menus, strict=True)):
        side = match['side']
        rival = match['opponent']
        assert side == menu['side'] == record['learner']['seat'] == 1-record['rivalSeat']
        assert rival == menu['rival'] == record['rival'] and rival in profiles
        assert record['digest'] == match['comparison'] == menu['digest']
        assert match['restart'] == 819+i%3
        for k in ['ticks', 'reason', 'winner', 'losses', 'control']:
            assert record[k] == match[k]
        url = urlsplit(match['path'])
        assert not url.scheme and not url.netloc and url.path == 'matchups.html' and not url.fragment
        pair = ['neural-v2', rival] if side == 0 else [rival, 'neural-v2']
        assert parse_qs(url.query) == dict(generals=['.'.join(pair)], seed=[str(block['seed'])],
            field=['profiles-v4'], mission=['v3_contested_ridge'], contest=['points'], view=['map'])
        assert len(match['attempts']) == 2
        assert all(x['tick'] == 20 and x['from'] == -1 for x in match['attempts'])
        seen.add((side, rival))
        choices = [r for r in menu['reviews'] if r['side'] == side and r['tick'] > 20]
        counts['reviews'] += menu['seen'][side] - 1
        counts['offered'] += len(choices)
        counts['wins'] += int(match['winner'] == side)
        for r in choices:
            assert r['pick']['id'] == 'protect' and not r['pick']['moves'] and r['alternatives']
            for alt in r['alternatives']:
                assert alt['moves'] and all(m['from'] >= 0 for m in alt['moves'])
                counts[alt['id']] += 1
        match['offers'] = len(choices)
        if i >= len(studies):
            continue
        study = studies[i]
        assert rival == study['rival'] == ['daring-v1', 'balanced-v1'][i] and side == study['side']
        decision = study['decision']
        t = decision['tick']
        assert t == choices[0]['tick'] == (820 if i == 0 else 1020)
        alt = choices[0]['alternatives'][0]
        target, = decision['alternative']['transfers']
        assert alt['moves'][0]['id'] == study['roster'][target['unit']][0]
        assert alt['focus'] == target['to'] and study['normal']['result']['digest'] == menu['digest']
        assert len(study['roster']) == 20 and study['zone'] == dict(x=0, z=0, radius=64)
        for key in ['normal', 'alternative']:
            arm = study[key]
            frames = arm['frames']
            assert frames[0]['t'] == t and frames[-1]['t'] == arm['result']['tick']
            assert all(0 < b['t']-a['t'] <= 20 for a,b in zip(frames,frames[1:]))
            assert all(len(frame['bodies']) == 20 for frame in frames)
            assert frames[-1]['control'] == arm['result']['score']
            assert frames[0]['bodies'][target['unit']][5] == target['from' if key=='normal' else 'to']
            assert len(arm['receipt']['accepted']) == sum(c['accepted'] for c in arm['receipt']['commanders'])
        for a,b in zip(study['normal']['frames'][0]['bodies'], study['alternative']['frames'][0]['bodies'], strict=True):
            assert a[:5] == b[:5]
        # All numeric claims printed in the two case notes come from these games.
        left, right = study['normal'], study['alternative']
        def shown(pair):
            return [pair[side] // 20, pair[1-side] // 20]
        def at(arm, tick):
            row, = (x for x in arm['frames'] if x['t'] == tick)
            return row
        finals = [shown(x['result']['score']) for x in (left, right)]
        if i == 0:
            assert finals == [[0, 120], [120, 17]]
            assert [shown(at(a, 3220)['control']) for a in (left, right)] == [[0, 59], [24, 17]]
            assert decision['sight'] == dict(observed=797, received=820, source=16, engaged=True)
            assert study['roster'][16][1] == 'Indigo Right Outriders'
            assert study['first']['motion'] - t == 5 and left['insideAt'] - right['insideAt'] == 18
            assert [sorted(x['method'] for x in a['receipt']['accepted']) for a in (left,right)] == [
                ['brace', 'brace', 'cover'], ['brace', 'push', 'screen']]
        else:
            assert finals == [[111, 113], [108, 120]]
            assert left['result']['losses'][side] - right['result']['losses'][side] == 122
            report = decision['alternative']['report']
            assert (report['observed'], report['arrives'], report['cause']) == (980, 1000, 'pressure')
            assert study['roster'][report['source']][1] == 'Vermilion Left Outriders'
            assert [at(a, 1420)['bodies'][target['unit']][3] for a in (left,right)] == [0,128]
            assert [[x['method'] for x in a['receipt']['accepted']] for a in (left,right)] == [
                ['brace','brace'],['brace']]
        study['game'] = i
    assert len(seen) == 10
    assert counts == dict(reviews=531, offered=36, reinforce=56, regroup=1, wins=4)
    return dict(seed=block['seed'], version=VERSION, weights=block['weights'], profiles=profiles,
                counts=counts, games=observed, studies=studies)


def render():
    template = (HERE / 'decisions.html').read_text()
    script = (HERE / 'decisions.mjs').read_text().strip()
    assert '</script' not in script.lower()
    payload = json.dumps(validate(), ensure_ascii=False, separators=(',', ':'), allow_nan=False).replace('<', r'\u003c')
    assert template.count('@@DATA@@') == template.count('@@SCRIPT@@') == 1
    return template.replace('@@SCRIPT@@', script).replace('@@DATA@@', payload).encode()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    page = render()
    if args.output.exists():
        assert args.output.read_bytes() == page, 'Use a new output file'
    else:
        with args.output.open('xb') as out:
            out.write(page)
    print(sha256(page).hexdigest(), len(page))
