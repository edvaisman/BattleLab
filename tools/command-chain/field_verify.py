"""Check published ledgers from a clean checkout. No training directory needed."""
import argparse
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path

from field_archive import PROOF, lines, recover, save
from field_compare import compare, paired, record, verify
from field_credit import PIN, RELEASED, checksum, fixtures, outcome, validation


def require(ok, message):
    if not ok:
        raise ValueError(message)


def get(path):
    return json.loads(path.read_bytes())


def unpack(folder, parts):
    rows = []
    for part in parts:
        p = folder / part['file']
        require(p.parent == folder and p.name.endswith('.jsonl.gz'), 'Invalid path')
        data = gzip.decompress(p.read_bytes())
        require(sha256(data).hexdigest() == part['sha256'], f'Changed ledger in {p}')
        chunk = [json.loads(line) for line in data.splitlines()]
        require(len(chunk) == part['rows'], f'Missing rows in {p}')
        rows.extend(chunk)
    return rows


def archive_controls(root, logs):
    parts = []
    for name, source in [('delays', 'delay'), ('listing', 'listing-pilot')]:
        rows = [json.loads(line) for line in (logs / (source + '.log')).read_text().splitlines()]
        parts.append(lines(root / (name + '.jsonl.gz'), rows))
    save(root / 'controls.json', (json.dumps(parts, indent=2) + '\n').encode())


def controls(root, first):
    a, b = get(root / 'controls.json')
    rows = unpack(root, [b])
    boards = {r['id'] for r in first}
    tested = set()
    for row in rows:
        x, y = row['result']
        require(row['seed'] == 19990500 and not row['first'] and x['winner'] >= 0 and
                all(x[k] == y[k] for k in ('tick', 'winner', 'points')), 'Listing control failed')
        tested.add((row['id'], row['modes'].index('neural-v2')))
    require(len(rows) == 12 and tested == {(b, s) for b in boards for s in (0, 1)}, 'Listing coverage')
    expected = [(i, j) for i, r in enumerate(first[:576]) if len({a['motion'] for a in r['branches']}) == 1
                for j in range(len(r['branches'])) if j != r['decision']['selected']]
    delays = unpack(root, [a])
    require([(r['i'], r['index']) for r in delays] == expected, 'Wrong delayed comparisons')
    totals = Counter()
    for row in delays:
        menu = first[row['i']]
        d = menu['decision']
        require(all(row[k] == menu[k] for k in ('seed', 'seat', 'rival')) and
                all(row[k] == d[k] for k in ('tick', 'slot', 'duty')), 'Delay identity')
        for j, choice in zip((d['selected'], row['index']), row['choices'], strict=True):
            require(all(k in choice and choice[k] == menu['branches'][j][k]
                        for k in ('winner', 'label', 'losses', 'digest', 'ticks', 'points')), 'Delay result')
        totals.update(row['first'].keys())
        totals['reversals'] += row['choices'][0]['winner'] != row['choices'][1]['winner']
    print('12 paired listing controls. Delays', len({r['i'] for r in delays}), 'menus,', len(delays),
          'alternatives,', dict(totals))


def training(root, count):
    # The raw tensor hash in report.json requires regeneration. The reduced
    # ledger is sufficient to redo counts, outcomes and the epoch choice.
    from field_fit import tabulate
    pins = {'released': PIN, 'rules': PIN}
    previous, train, val, history = PIN, 0, 0, []
    for rnd in range(1, count + 1):
        name = f'round{rnd}'
        folder = root / name
        tasks = list(fixtures(f'train{rnd}'))
        report = get(folder / 'report.json')
        pair = recover(folder / 'head.json')
        key = sha256(pair).hexdigest()
        log = report['ledger'][-1]
        require(report['output'] == key and log['source'] == previous and log['round'] == rnd and
                report['ledger'][:-1] == history, 'Broken model chain')
        history.append(log)
        rows = unpack(folder, get(folder / 'menus.json'))
        for row, job in zip(rows, tasks, strict=True):
            require(all(row[k] == v for k, v in job.items()), 'Wrong menu order')
            outcome(job, row['base'])
            if not row['branches']:
                require('decision' not in row, 'Missing branches')
                continue
            d = row['decision']
            require(d['side'] == job['seat'] and d['tick'] % 100 == 20 and
                    d['labels'] == [a['label'] for a in row['branches']] and
                    len(d['scores']) == len(d['labels']) and d['scores'].index(max(d['scores'])) == d['selected'],
                    'Wrong commander choice')
            require(all(row['branches'][d['selected']][k] == v for k, v in row['base'].items()),
                    'Null differs')
            for branch in row['branches']:
                outcome(job, branch)
            if validation(job):
                val += 1
            else:
                train += 1
        require(log['counts'] == tabulate(rows) and log['parity']['exact_after_rounding'], 'Unverified counts')
        require(report['train'] == train and report['validation'] == val, 'Unexpected split')
        require(len(report['history']) == 25 and
                report['selected'] == max(report['history'], key=lambda a: a['validation']),
                'Wrong validation choice')
        print(name, key, log['counts']['total'])
        if rnd == 1:
            controls(root, rows)
        pins[name] = previous = key
    return pins


def games(root, pins, stage, team):
    folder = root / stage
    info = get(folder / (team + '.json'))
    rows = unpack(folder, info.pop('files'))
    player = team if team in ('released', 'once', 'rules') else 'learn'
    for job, row in zip(fixtures(stage), rows, strict=True):
        verify(job, row, pins[team], player)
    require(record(rows) == info, 'Summary mismatch')
    for a, b in zip(rows[::2], rows[1::2], strict=True):
        require(a.get('common') == b.get('common'), 'Common release mismatch')
        if team == 'released' and a['rival'] == 'neural-v2':
            require(a['base']['digest'] == b['base']['digest'] and
                    a['base']['score'] + b['base']['score'] == 1, 'Mirror mismatch')
    return rows


def results(root, pins):
    teams = {'released': games(root, pins, 'dev', 'released')}
    scores = {'released': record(teams['released'])}
    seen = {PIN}
    for n in range(1,4):
        name = f'round{n}'
        if pins[name] not in seen:
            seen.add(pins[name])
            teams[name] = rows = games(root, pins, 'dev', name)
            scores[name] = dict(**record(rows), effect=paired(teams['released'], rows)[0])
    best = max((name for name in scores if name != 'released'), key=lambda name:scores[name]['score'])
    choice = get(root / 'selection.json')
    require(choice == dict(team=best, weights=pins[best], development=scores), 'Selection changed')
    pins['once'] = pins['candidate'] = pins[best]
    for stage, team in [('dev','once'),('primary','candidate'),('primary','rules'),('transfer','candidate')]:
        old = games(root, pins, stage, 'released')
        new = games(root, pins, stage, team)
        if team == 'once':
            require(all(a.get('change') == b.get('change') for a,b in zip(teams[best], new, strict=True)),
                    'Wrong first disagreement')
        require(compare(stage, old, new) == get(root / f'{stage}-{team}.json'), 'Paired result mismatch')
        print(stage, team, len(new), 'games and estimates verified')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', default=PROOF, type=Path)
    parser.add_argument('--archive-controls', type=Path)
    parser.add_argument('--only-training', type=int, choices=[1, 2, 3])
    args = parser.parse_args()
    require(checksum(RELEASED) == PIN, 'Base changed')
    if args.archive_controls:
        archive_controls(args.root, args.archive_controls)
    models = training(args.root, args.only_training or 3)
    if not args.only_training:
        results(args.root, models)
