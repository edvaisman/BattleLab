"""Matched reward boundaries. Validate raw trajectories before either optimizer runs."""
from collections import Counter
import argparse
import json
import math
from pathlib import Path
import subprocess

from freeze import frozen  # load the two-level exporter before learn adds tools/neural
from learn import (Actor, WIDTHS, nn, batches, bundle, digest, encode, rollout, torch, MIXED)
from field_credit import PIN, RELEASED, checksum
from field_compare import seal
from tempfile import TemporaryDirectory

FIRST, SEED, BATCH = 9_200_000, 241, 48
MODES = ('interval', 'decision')
RAW = 'da9140ee84916e1bf31217d442d3fddbe0058debbab4689e7509988b3fff11f2'
INITIAL = 'b5f55026596d4765a834dd9e9cc27e5af4232015fedf8502826aba166e71e9da'


def initial():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(SEED)
    torch.set_default_dtype(torch.float64)
    policy = bundle(nn.ModuleDict({k: Actor(h) for k, h in WIDTHS.items()}))
    with TemporaryDirectory() as tmp:
        path = Path(tmp)/'policy-0000.json'
        path.write_text(encode(policy))
        if digest(frozen(path).decode()) != INITIAL:
            raise ValueError('Frozen starting pair changed')
    if digest(encode(policy)) != RAW or checksum(RELEASED) != PIN:
        raise ValueError('Initialization or released control changed')
    return policy


def close(a, b):
    return math.isclose(a, b, rel_tol=1e-11, abs_tol=1e-11)


def compare(games):
    if len(games) != len(MODES):
        raise ValueError('Need both reward modes')
    data = []
    rewards = []
    for mode, game in zip(MODES, games):
        # The same pre-decision boundaries and choices must appear in both runs.
        # Compare actual transitions with a separate potential-difference ledger.
        a = game['audit']
        paths = []
        fields = {'interval': 'interval', 'decision': 'before'}
        for name in WIDTHS:
            for path, obs in zip(game[name], a[name], strict=True):
                if not path or len(path) != len(obs):
                    raise ValueError('Invalid path')
                side = obs[0]['side']
                winner = game['winner']
                final = a['potential'] + (1 if winner == 0 else -1 if winner == 1 else 0)
                sign = 1 if side == 0 else -1
                start = [o[fields[mode]] for o in obs] + [final]
                pay = []
                last_tick = 0
                for j, (row, meta) in enumerate(zip(path, obs)):
                    if (meta['side'] != side or meta['slot'] != obs[0]['slot'] or
                            (meta['slot'] < 0) != (name == 'general') or
                            not last_tick < row['tick'] <= game['ticks'] or
                            len(row['logits']) < 2 or row['tick'] % 100 != 20 or
                            (game['sameOpening'] and row['tick'] == 20)):
                        raise ValueError('Unexpected stream')
                    last_tick = row['tick']
                    pay.append(row.pop('reward'))
                    if not close(pay[-1], sign*(start[j+1]-start[j])):
                        raise ValueError(f'Wrong reward for {name}, {mode} at tick {last_tick}')
                if not close(sum(pay), sign*(final-start[0])):
                    raise ValueError('Overlapping intervals')
                paths.append((name, pay))
        rewards.append(paths)
        data.append(encode(game))
    if data[0] != data[1]:
        raise ValueError('Policy, actions, dispatches or simulation changed with bookkeeping')
    if a['decisions'] != sum(len(p) for _, p in rewards[0]):
        raise ValueError('Missing decisions')
    counts = Counter(games=1, decisions=a['decisions'], skipped=a['skipped'], forced=a['forced'],
                     offCycle=int(game['ticks'] % 20 != 0), sameOpening=int(game['sameOpening']))
    for (name, old), (_, corrected) in zip(*rewards, strict=True):
        counts[name+'Paths'] += 1
        counts[name+'Decisions'] += len(old)
        counts[name+'Shifted'] += sum(not close(a, b) for a, b in zip(old, corrected, strict=True))
        counts[name+'StartLeak'] += int(not close(sum(old), sum(corrected)))
    return dict(summary=counts, gameplay=digest(data[0]), orders=a['orders'], world=a['digest'],
                outcome=[game[k] for k in ('id', 'seed', 'ticks', 'winner', 'reason', 'sameOpening')])


def audit(folder, origin=FIRST, runtime=None):
    actor = initial()
    sets = []
    for mode in MODES:
        args = argparse.Namespace(batch=BATCH, seed=SEED, first=origin, league=False,
                                  workers=1, feedback=mode)
        sets.extend(batches(args, 0, actor, MIXED))
    results = []
    with subprocess.Popen(['node', '--import', 'tsx', 'tools/command-chain/rollout.ts'],
                          text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=runtime) as p:
        try:
            for pair in zip(*sets, strict=True):
                games = rollout(p, [dict(**g, auditTiming=True) for g in pair])
                row = compare(games)
                print(*row['outcome'][:4], row['summary']['decisions'], flush=True)
                results.append(row)
        finally:
            p.stdin.close()
    if p.returncode or len(results) != BATCH:
        raise ValueError('Did not audit the whole batch')
    results.sort(key=lambda row: row['outcome'][1])
    totals = sum((r['summary'] for r in results), Counter())
    if min(totals[k] for k in ('skipped', 'offCycle', 'forced', 'sameOpening',
                              'commanderShifted', 'generalShifted')) < 1:
        raise ValueError('Missing a required control or timing had no effect')
    if [r['outcome'][1] for r in results] != list(range(origin, origin+BATCH)):
        raise ValueError('Wrong seeds')
    folder.mkdir(exist_ok=True, parents=True)
    seal(folder/'boundaries.json', dict(initial=INITIAL, raw=RAW, total=totals, games=results))
    print(dict(totals), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    audit(parser.parse_args().out)
