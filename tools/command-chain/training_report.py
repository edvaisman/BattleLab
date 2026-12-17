"""Reconcile saved PPO trajectories and the controlled repeat.

Run after all four training processes finish. Requires the local unrounded
checkpoints. The archive retains compact schedules, outcomes and hashes.
"""
import argparse
from collections import Counter
import json
import math
from pathlib import Path

from freeze import verify, frozen, sha

RUNS = {
    'mixed': (120, 241, 4_000_000, False),
    'guided': (60, 242, 7_000_000, False),
    'league': (60, 243, 8_000_000, True),
    'repeat': (60, 243, 8_000_000, True),
}
ROLES = ('general', 'commander')


def compare_rotation(previous, repeat):
    """Ignore training outcomes when matching the inputs to each game."""
    if not previous or len(previous) != len(repeat) or previous[0]['before'] != repeat[0]['before']:
        raise ValueError('Incomplete repeat or changed initialization')
    common = 0
    for left, right in zip(previous, repeat):
        if (left['step'] != right['step'] or left['fixtures'] != right['fixtures'] or
                len(left['matches']) != len(right['matches'])):
            raise ValueError('Opponent or matched-opening mismatch')
        for a, b in zip(left['matches'], right['matches']):
            if a[:2] != b[:2] or a[5] != b[5]:
                raise ValueError('Unpaired map, seed or opening')
        common += sum(bool(c) for _, _, c in left['fixtures'])
    # Only the first update shares actor weights and previous gradients.
    fixed = list(zip(previous[0]['matches'], repeat[0]['matches']))
    return dict(shared_initial=previous[0]['before'], shared_opponents=True,
                identical_opening_hashes=common, paired_games=sum(len(r['matches']) for r in previous),
                first_batch=dict(games=len(fixed), different_finish=sum(a != b for a, b in fixed),
                                 different_winner=sum(a[3] != b[3] for a, b in fixed)))


def describe(rows):
    fixtures, maps, seats, forced, common, decisions = [Counter() for _ in range(6)]
    ticks = 0
    for row in rows:
        games = row['matches']
        for game, (rival, side, digest) in zip(games, row.get('fixtures', [[None]*3]*len(games))):
            board, _, count, _, _, fixed = game
            opponent = rival or 'self'
            ticks += count
            fixtures[opponent] += 1
            maps[board] += 1
            if rival:
                seats[f'{rival}/{side}'] += 1
            if fixed:
                forced[opponent] += 1
            if digest:
                common[opponent] += 1
        decisions.update(row['choices'])
    policies = {}
    for key in ROLES:
        errors = [r[key]['max_logit_error'] for r in rows]
        if not all(math.isfinite(x) and 0 <= x <= 2e-5 for x in errors):
            raise ValueError('Unexpected inference drift')
        policies[key] = dict(
            decisions=sum(r[key]['decisions'] for r in rows),
            choices={k.split('/')[1]: n for k, n in sorted(decisions.items()) if k.startswith(key+'/')},
            max_logit_error=max(errors),
            initial_entropy=rows[0][key]['entropy'], final_entropy=rows[-1][key]['entropy'])
    return dict(steps=len(rows), games=fixtures.total(), ticks=ticks, opponents=fixtures, fixed_seats=seats,
                boards=maps, forced=forced, matched=common, policies=policies)


def report(root):
    manifests, runs, worlds = {}, {}, set()
    teacher = sha((root/'teacher'/'policy.json').read_bytes())
    for run, (steps, seed, first, rotated) in RUNS.items():
        folder = root/run
        config = json.loads((folder/'config.json').read_bytes())
        ledger = (folder/'progress.jsonl').read_bytes()
        rows = [json.loads(b) for b in ledger.splitlines()]
        if (len(rows) != steps or config['seed'] != seed or config['first'] != first or
                config['batch'] != 48 or config.get('league', False) != rotated or
                config.get('feedback', 'interval') != ('decision' if rotated else 'interval') or
                config['curriculum'] != 'mixed' or (run != 'mixed' and rows[0]['before'] != teacher)):
            raise ValueError('Training configuration mismatch in '+run)
        verify(folder, steps)
        screens = {}
        for i in range(0, steps+1, 20):
            data = frozen(folder/f'policy-{i:04d}.json')
            if i or run in ('mixed', 'guided'):
                if data != (root/'frozen'/f'{run}-{i}.json').read_bytes():
                    raise ValueError(f'Screening weight mismatch in {run} step {i}')
            screens[i] = sha(data)
        manifests[run] = rows
        runs[run] = dict(config=config, ledger_sha256=sha(ledger), initial=rows[0]['before'],
                         final=rows[-1]['after'], screened=screens, **describe(rows))
        for row in rows:
            worlds.update((m[0],m[1]) for m in row['matches'])
        if rotated and (runs[run]['opponents'] != {'self':1880,'command-rules':480,'fair':520} or
                        runs[run]['matched'] != {'self':40,'fair':40}):
            raise ValueError('Uneven opponent rotation')
    if runs['league']['config'] != runs['repeat']['config']:
        raise ValueError('Repeat configuration differs')
    paired = compare_rotation(manifests['league'], manifests['repeat'])
    totals = {k:sum(run[k] for run in runs.values()) for k in ('steps','ticks','games')}
    totals['opponents'] = sum((run['opponents'] for run in runs.values()), Counter())
    totals['distinct_worlds'] = len(worlds)
    totals['decisions'] = {role:sum(r['policies'][role]['decisions'] for r in runs.values())
                           for role in ROLES}
    return dict(totals=totals, runs=runs, comparison=paired)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    print(json.dumps(report(parser.parse_args().root), indent=2, allow_nan=False))
