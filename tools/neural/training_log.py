"""Validate a self-play run and condense it to a portable checkpoint ledger."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from freeze import frozen


def record(folder, selected):
    config = json.loads((folder / 'config.json').read_text())
    rows = [json.loads(line) for line in (folder / 'progress.jsonl').read_text().splitlines()]

    def actor(step):
        return folder / f'policy-{step:04d}.json'

    if not 0 < selected <= len(rows):
        raise ValueError('Choose a completed update')
    maps, finishes = Counter(), Counter()
    updates = []
    before = sha256(actor(0).read_bytes()).hexdigest()
    for i, row in enumerate(rows, 1):
        after = sha256(actor(i).read_bytes()).hexdigest()
        if (row['step'], row['before'], row['after']) != (i, before, after) or before == after:
            raise ValueError(f'Broken checkpoint chain at update {i}')
        before = after
        first = config['first'] + (i-1)*config['batch']
        if [r[1] for r in row['matches']] != list(range(first, first + config['batch'])):
            raise ValueError(f'Unexpected game seeds at update {i}')
        for game, seed, ticks, winner, reason in row['matches']:
            if not (0 < seed < 10000000 and ticks > 0 and winner in [0, 1, 2] and reason):
                raise ValueError(f'Incomplete training game at {seed}')
            maps[game] += 1
            finishes[reason] += 1
        updates.append({k: row[k] for k in ('step', 'decisions', 'entropy', 'mse', 'max_logit_error', 'after')})
    return dict(config=config, games=maps.total(), decisions=sum(u['decisions'] for u in updates),
                by_map=maps, by_finish=finishes, selected=selected,
                selected_games=selected*config['batch'],
                selected_decisions=sum(u['decisions'] for u in updates[:selected]),
                initial_sha256=sha256(frozen(actor(0))).hexdigest(),
                deployed_sha256=sha256(frozen(actor(selected))).hexdigest(), updates=updates)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('folder', type=Path)
    p.add_argument('--selected', type=int, required=True)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    data = record(args.folder, args.selected)
    args.out.write_text(json.dumps(data, indent=2, allow_nan=False) + '\n')
    print(data['games'], 'games,', data['decisions'], 'decisions, deployed', data['deployed_sha256'])
