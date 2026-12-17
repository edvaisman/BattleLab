"""Replay the first opponent-rotation update. No model selection or exports.

Run with the same simulation revision as the recorded run. On the corrected
controller, also toggle only the reward endpoint and require identical games,
observations, actions and recurrent states. Never train on evaluation seeds.
"""
from argparse import ArgumentParser, Namespace
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from copy import deepcopy
import json
from pathlib import Path
import subprocess

import torch
from torch import nn
from learn import Actor, WIDTHS, batches, bundle, digest, encode, improve, initialize, rollout
from train import pad


def without_rewards(games):
    rows = deepcopy(games)
    for g in rows:
        for k in WIDTHS:
            for path in g[k]:
                for r in path:
                    del r['reward']
    return rows


def prove_same(a, b):
    """Compare unrounded, sampled data from both actual simulation runs."""
    x = encode(without_rewards(a))
    y = encode(without_rewards(b))
    if x != y:
        raise ValueError('Non-reward trajectory change')
    return digest(x)


def changes(a, b):
    if not a.numel() or a.shape != b.shape or not torch.isfinite(a).all() or not torch.isfinite(b).all():
        raise ValueError('Invalid paired measurement')
    diff = (a-b).abs()
    return dict(changed=int((diff > 1e-12).sum()), mean_abs=float(diff.mean()),
                max_abs=float(diff.max()))


def replay(cwd, params, policy, schedule):
    chunks = batches(params, 0, policy, schedule)
    with ExitStack() as stack:
        runners = [stack.enter_context(subprocess.Popen(
            ['node', '--import', 'tsx', 'tools/command-chain/rollout.ts'], text=True, cwd=cwd,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE)) for _ in chunks]
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=len(chunks)))
        games = sorted((g for batch in pool.map(rollout, runners, chunks) for g in batch),
                       key=lambda g:g['seed'])
    if [g['seed'] for g in games] != list(range(params.first, params.first+params.batch)):
        raise ValueError('Incomplete first update')
    return games


def inputs(rows):
    obs = [r['obs'] for r in rows]
    return (torch.tensor([o['context'] for o in obs]),
            *pad([o['groups'] for o in obs]), *pad([o['plans'] for o in obs]),
            torch.tensor([r['memory'] for r in rows]))


def advantages(games, role, values):
    """Independent expansion of generalized advantage estimation by path."""
    if sum(len(path) for g in games for path in g[role]) != len(values):
        raise ValueError('Wrong sequence length')
    result = []
    for g in games:
        for path in g[role]:
            offset = len(result)
            for i in range(len(path)):
                total, weight = 0., 1.
                for j in range(i, len(path)):
                    delta = path[j]['reward'] - values[offset+j]
                    next_choice = j+1 < len(path)
                    if next_choice:
                        distance = path[j+1]['tick'] - path[j]['tick']
                        if distance <= 0:
                            raise ValueError('Out-of-order trajectory')
                        gamma = 0.995 ** (distance/100)
                        delta += gamma * values[offset+j+1]
                    total += weight * delta
                    if next_choice:
                        weight *= gamma * .96
                result.append(total)
    return torch.tensor(result)


def by_role(games, actors, role, values, obs):
    rows = [r for game in games for path in game[role] for r in path]
    credit = torch.tensor([r['reward'] for r in rows])
    advantage = advantages(games, role, values)
    normal = (advantage-advantage.mean())/(advantage.std(unbiased=False)+1e-8)
    with torch.no_grad():
        logits, _, _ = actors[role](*obs)
        probs = logits.softmax(-1)
        action = logits.argmax(-1)
    return credit, advantage, normal, probs, action


def run(root, rotation, directory, workers, compare):
    if not 1 <= workers <= 4:
        raise ValueError('Use 1–4 workers')
    configs = json.loads((root/rotation/'config.json').read_text())
    args = Namespace(**configs, workers=workers)
    if (args.feedback, args.league, args.seed, args.first, args.batch, args.lr, args.epochs) != (
            'decision',True,243,8_000_000,48,.0005,3):
        raise ValueError('Not the preregistered rotation')
    saved = json.loads((root/rotation/'progress.jsonl').read_text().splitlines()[0])
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    torch.set_default_dtype(torch.float64)
    teacher = nn.ModuleDict({k:Actor(h) for k,h in WIDTHS.items()})
    before = initialize(teacher,root/'teacher'/'teacher.pt')
    if before!=saved['before'] or before!=args.init_sha256:
        raise ValueError('Teacher mismatch')
    reference = bundle(teacher)
    def one(mode):
        args.feedback = mode
        games = replay(directory,args,reference,args.schedule)
        models = deepcopy(teacher)
        stats = {k:improve(model,torch.optim.Adam(model.parameters(),lr=args.lr),
                           [{'paths':g[k]} for g in games],args.epochs) for k,model in models.items()}
        ident = digest(encode(bundle(models)))
        return games, models, stats, ident
    games, trained, stats, after = one('decision')
    matches = [[g['id'],g['seed'],g['ticks'],g['winner'],g['reason'],g['sameOpening']] for g in games]
    fixtures = [[g.get('rival'),g.get('rivalSeat'),g.get('common')] for g in games]
    if saved['matches']!=matches or saved['fixtures']!=fixtures or after!=saved['after']:
        raise ValueError('Could not reproduce recorded first update')
    if any(saved[k]!=stats[k] for k in WIDTHS):
        raise ValueError('Different optimization diagnostics')
    out = dict(run=rotation,before=before,after=after,games=len(games),reproduced=True,stats=stats)
    if not compare:
        return out
    old, other, _, alternative = one('interval')
    same = prove_same(games,old)
    out.update(interval_after=alternative,trajectory_except_rewards=same,roles={})
    for k in WIDTHS:
        rows = [r for game in games for path in game[k] for r in path]
        obs = inputs(rows)
        with torch.no_grad():
            values = teacher[k](*obs)[1].tolist()
        x = by_role(games,trained,k,values,obs)
        y = by_role(old,other,k,values,obs)
        tv = (x[3]-y[3]).abs().sum(-1)*.5
        # Count only the exported actor layers. Critics remain local.
        a,b = [torch.cat([p.detach().view(-1) for name,p in model[k].named_parameters()
                          if not name.startswith('critic.')]) for model in (trained,other)]
        out['roles'][k] = dict(choices=len(rows),rewards=changes(x[0],y[0]),
            advantages=changes(x[1],y[1]),normalized=changes(x[2],y[2]),
            mean_abs_return=float((x[1]+torch.tensor(values)).abs().mean()),
            standardized_sign_flips=int((x[2]*y[2]<0).sum()),
            parameters=a.numel(),actor_parameters=changes(a,b),
            mean_policy_tv=float(tv.mean()),max_policy_tv=float(tv.max()),
            argmax_changes=int((x[4]!=y[4]).sum()))
        if abs(out['roles'][k]['mean_abs_return']-stats[k]['mean_abs_return'])>1e-12:
            raise ValueError('Independent GAE check failed')
    return out


if __name__ == '__main__':
    p = ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,required=True)
    p.add_argument('--directory',type=Path,default=Path.cwd())
    p.add_argument('--rotation',choices=('league','repeat'),required=True)
    p.add_argument('--workers',type=int,default=2)
    p.add_argument('--compare',action='store_true')
    a=p.parse_args()
    print(json.dumps(run(a.root,a.rotation,a.directory,a.workers,a.compare),indent=2,allow_nan=False))
