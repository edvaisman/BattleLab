"""The 200 extra head-to-head games are outside both frozen experiments.

Check the TypeScript result, then compare the two openings. Each seed
contributes a pair of starting seats in both conditions. Only the shared
release arm must match the tick-20 states of the primary trial.
"""
import argparse
import json
from pathlib import Path

from recompute import DISTRICT, V1, cases, insist, interval, load, mean, outcome, pair_values, points


def district(rows, pin, rival, opening):
    result = []
    for i, row in enumerate(rows):
        key = (row['version'], row['v1'], row['weights'], row['candidate'], row['opponent'],
               row['id'], row['seed'], row['opening'])
        insist(key == (1, V1, pin, 'neural-v2', rival, DISTRICT, 30000000 + i, opening),
               'Unexpected head-to-head assignment')
        games = row['games']
        insist([g['seat'] for g in games] == [0, 1], 'Missing paired starting side')
        for game in games:
            insist(bool(game.get('common')) == (opening == 'release'), 'Opening marker')
            insist(game.get('common') == games[0].get('common'), 'Mismatched seats')
        result.extend(games)
    insist(len(result) == 200, 'Expected 100 head-to-head seeds')
    return result


def compare(released, free, anchors):
    rows = []
    for i, (a, b, c) in enumerate(zip(released, free, anchors, strict=True)):
        insist(a['common'] == c['common'] and a['common'], 'Different state at handoff')
        insist(a['seat'] == b['seat'] == c['seat'] == i % 2, 'Different starting side')
        def describe(g):
            return dict(result=points(g), tick=g['tick'], margin=g['margin'], digest=g['digest'],
                        reason=g['reason'], first=g['first'], opposingFirst=g['opposingFirst'],
                        points=g['points'], orders=g['candidate']['orders'], replies=g['opponent']['orders'])
        rows.append(dict(seed=30000000 + i//2, seat=a['seat'], common=a['common'],
                         release=describe(a), free=describe(b)))
    diffs = [a - b for a, b in zip(pair_values(released), pair_values(free), strict=True)]
    return dict(rows=rows, delta=mean(diffs), interval95=interval(diffs),
                better=sum(r['release']['result'] > r['free']['result'] for r in rows),
                worse=sum(r['release']['result'] < r['free']['result'] for r in rows))


def verify(root):
    locked = root/'locked'
    pin = load(locked, 'schedule.json')['weights']['selected']
    anchors = district(cases(locked/'primary-both.jsonl'), pin, 'fair', 'release')
    other = [r for r in cases(locked/'transfer-rules.jsonl') if r['id'] == DISTRICT]
    free = district(other, pin, 'command-rules', 'free')
    released = district(cases(root/'direct-rules.jsonl'), pin, 'command-rules', 'release')
    summary, = load(root, 'direct-summary.json')
    insist((summary['id'], summary['first'], summary['candidate'], summary['opponent'],
            summary['weights'], summary['opening']) ==
           (DISTRICT, 30000000, 'neural-v2', 'command-rules', pin, 'release'), 'Different direct result')
    outcome(released, summary)
    # The original games belong to the official 3,000. They are only linked here.
    control, = [b for b in load(locked, 'summary.json')['transfer']['rules'] if b['id'] == DISTRICT]
    outcome(free, control)
    return dict(supplemental=True, games=len(released), summary=summary,
                **compare(released, free, anchors))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    evidence = verify(parser.parse_args().root)
    del evidence['rows']
    print(json.dumps(evidence, indent=2, allow_nan=False))
