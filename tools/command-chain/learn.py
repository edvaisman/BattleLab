"""Two policies, separate critics and optimizers, one team reward per seat."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import json
from pathlib import Path
import subprocess
import sys
import time

import torch
from torch import nn
from schedule import field_manifest, fixture

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'neural'))
from train import check_resume, digest, encode, improve, rollout
from model import General

# Keep Four Bells mirrored and Long Orchard wooded out of train and selection.
SALT = 'neon_salt_plain_standard'
BELLS = 'neon_four_bells_standard'
DISTRICT = 'v3_district'
SMALL = [BELLS, SALT, 'v3_court', 'neon_lantern_relay', 'neon_long_orchard_clearing',
         'neon_north_market_peer_40v40', 'neon_league_games', SALT]
MIXED = SMALL + [DISTRICT, BELLS, SALT, 'v3_bellstone']
CURRICULA = {'ridge': ['v3_contested_ridge'], 'mixed': MIXED, 'small': SMALL, 'quick': [SALT, 'v3_court'],
             'district': [DISTRICT], 'control': [SALT, BELLS, 'v3_bellstone', DISTRICT]}
WIDTHS = {'general': 40, 'commander': 24}
GROUP, PLAN, CONTEXT = 40, 56, 32


class Actor(General):
    """No weights shared between army and local policies. All commanders
    train the same actor on separately credited recurrent trajectories."""
    def __init__(self, h):
        nn.Module.__init__(self)
        self.group = nn.Linear(GROUP, h)
        self.groupGate = nn.Linear(h, 1)
        self.plan = nn.Linear(PLAN, h)
        self.planGate = nn.Linear(h, 1)
        self.gru = nn.GRUCell(CONTEXT + 2*h, h)
        self.actor = nn.Linear(3*h, 2*h)
        self.logit = nn.Linear(2*h, 1)
        self.critic = nn.Sequential(nn.Linear(h, 2*h), nn.Tanh(), nn.Linear(2*h, 1))

    def forward(self, context, groups, group_mask, plans, plan_mask, old):
        g = torch.tanh(self.group(groups))
        p = torch.tanh(self.plan(plans))
        x = torch.cat((context, self.pool(g, self.groupGate, group_mask),
                       self.pool(p, self.planGate, plan_mask)), dim=-1)
        h = self.gru(x, old)
        state = h.unsqueeze(1).expand_as(p)
        nodes = torch.cat((p, state, p * state), -1)
        logits = self.logit(torch.tanh(self.actor(nodes))).squeeze(-1)
        return logits.masked_fill(~plan_mask, -torch.inf), self.critic(h).squeeze(-1), h


def bundle(actors):
    return dict(version=2, **{name: model.export()['layers'] for name, model in actors.items()})


def batches(args, step, policy, schedule, rivals=None):
    # Cost-aware scheduling, independent of model choices or game outcomes.
    jobs = []
    for i in range(step * args.batch, (step + 1) * args.batch):
        board = schedule[i % len(schedule)]
        forced = not rivals and (i + i // len(schedule)) % 3 == 0
        jobs.append(dict(id=board, seed=args.first + i, sampleSeed=args.seed + i, sameOpening=forced,
                         feedback=args.feedback, **fixture(i, schedule, args.league, rivals, args.seed)))
    cost = {DISTRICT: 20, 'v3_bellstone': 5, 'neon_league_games': 2}
    chunks = [[] for _ in range(args.workers)]
    loads = [0] * len(chunks)
    for job in sorted(jobs, key=lambda j: -cost.get(j['id'], 1)):
        k = loads.index(min(loads))
        if not chunks[k]:
            job['model'] = policy
        chunks[k].append(job)
        loads[k] += cost.get(job['id'], 1)
    return chunks


def initialize(actors, path):
    """Transfer the two demonstrator policies, never their optimizer state."""
    checkpoint = torch.load(path, weights_only=True, map_location='cpu')
    actors.load_state_dict(checkpoint['actors'], strict=True)
    checksum = digest(encode(bundle(actors)))
    if checkpoint['sha256'] != checksum or checkpoint['config']['width'] != WIDTHS:
        raise ValueError('Initial policy checksum or architecture mismatch')
    if any(not torch.isfinite(x).all() for x in actors.parameters()):
        raise ValueError('Non-finite teacher parameter')
    return checksum


def train(args):
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(args.seed)
    torch.set_default_dtype(torch.float64)
    actors = nn.ModuleDict({k: Actor(h) for k, h in WIDTHS.items()})
    optim = {k: torch.optim.Adam(m.parameters(), lr=args.lr) for k, m in actors.items()}
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    conf = {k: v for k, v in vars(args).items() if k not in ('steps', 'workers', 'out', 'resume', 'init', 'feedback', 'league', 'profiles')}
    if args.feedback != 'interval':
        conf['feedback'] = args.feedback
    if args.league:
        conf['league'] = True
    if getattr(args, 'profiles', False):
        conf['opponents'] = field_manifest()
    if args.init is not None:
        conf['init_sha256'] = initialize(actors, args.init)
    conf.update(widths=WIDTHS, schedule=CURRICULA[args.curriculum], version=2)
    start = 0
    if args.resume:
        saved = torch.load(out / 'latest.pt', weights_only=True)
        if saved['config'] != conf or json.loads((out / 'config.json').read_text()) != conf:
            raise ValueError('Training configuration changed on resume')
        start = saved['step']
        if start > args.steps:
            raise ValueError('Cannot resume to an earlier update')
        actors.load_state_dict(saved['weights'])
        for k, opt in optim.items():
            opt.load_state_dict(saved['optimizer'][k])
        check_resume(out, saved, bundle(actors))
    else:
        if any(out.iterdir()):
            raise FileExistsError('Choose an empty output directory or --resume')
        (out / 'config.json').write_text(encode(conf))
    with ExitStack() as stack:
        runners = [stack.enter_context(subprocess.Popen(
            ['node', '--import', 'tsx', 'tools/command-chain/rollout.ts'], text=True,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE)) for _ in range(args.workers)]
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=len(runners)))
        log = stack.enter_context((out / 'progress.jsonl').open('a'))
        for step in range(start, args.steps + 1):
            policy = bundle(actors)
            payload = encode(policy)
            (out / 'next.json').write_text(payload)
            (out / 'next.json').replace(out / f'policy-{step:04d}.json')
            if step == args.steps:
                break
            tick = time.monotonic()
            chunks = batches(args, step, policy, conf['schedule'], conf.get('opponents'))
            games = sorted([g for batch in pool.map(rollout, runners, chunks) for g in batch],
                           key=lambda g: g['seed'])
            expected = args.first + step * args.batch
            assert [g['seed'] for g in games] == list(range(expected, expected + args.batch))
            for j, game in enumerate(games, step*args.batch):
                scheduled = fixture(j, conf['schedule'], args.league, conf.get('opponents'), args.seed)
                assert game['id'] == conf['schedule'][j % len(conf['schedule'])]
                assert game.get('rival') == scheduled.get('rival')
                assert game.get('rivalSeat') == scheduled.get('rivalSeat')
                if conf.get('opponents'):
                    assert not game['sameOpening'] and game['field'] == conf['opponents']['field']
                    assert len(game['general']) <= 1
                assert bool(game.get('common')) == bool(scheduled.get('matched'))
            stats = {k: improve(m, optim[k], [{'paths': g[k]} for g in games], args.epochs)
                     for k, m in actors.items()}
            choices = Counter()
            for game in games:
                choices.update(game['choices'])
            stats.update(step=step + 1, games=len(games), seconds=round(time.monotonic() - tick, 3),
                         before=digest(payload), after=digest(encode(bundle(actors))), choices=choices,
                         matches=[[g['id'], g['seed'], g['ticks'], g['winner'], g['reason'],
                                   g['sameOpening']] for g in games])
            if args.league or conf.get('opponents'):
                stats['fixtures'] = [[g.get('rival'), g.get('rivalSeat'), g.get('common')] for g in games]
            line = encode(stats)
            torch.save(dict(step=step+1, weights=actors.state_dict(),
                            optimizer={k: o.state_dict() for k, o in optim.items()},
                            config=conf, last_row=line), out / 'next.pt')
            (out / 'next.pt').replace(out / 'latest.pt')
            print(line, file=log, flush=True)
            print(step+1, stats['seconds'], 's', [(k, stats[k]['decisions'], round(stats[k]['entropy'], 4),
                  round(stats[k]['max_logit_error'], 8)) for k in actors], flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--init', type=Path, help='Optional teacher.pt from distill.py, also required on resume')
    p.add_argument('--steps', type=int, default=100)
    p.add_argument('--batch', type=int, default=48)
    p.add_argument('--epochs', type=int, default=5)
    p.add_argument('--lr', type=float, default=0.003)
    p.add_argument('--seed', type=int, default=241)
    p.add_argument('--first', type=int, default=4000000)
    p.add_argument('--curriculum', choices=CURRICULA, default='mixed')
    p.add_argument('--workers', type=int, default=4)
    p.add_argument('--feedback', choices=['interval', 'decision'], default='interval',
                   help='Use decision to close each reward interval immediately before the next choice')
    p.add_argument('--league', action='store_true',
                   help='Include active Fair, scripted commanders and common District releases')
    p.add_argument('--profiles', action='store_true',
                   help='Use each frozen profile in each seat per ten Ridge games')
    p.add_argument('--resume', action='store_true')
    cfg = p.parse_args()
    if min(cfg.workers, cfg.steps, cfg.batch, cfg.epochs, cfg.first) <= 0 or \
            cfg.first + cfg.steps * cfg.batch > 10_000_000 or not (0 < cfg.lr < 1):
        p.error('Use positive sizes, a valid learning rate and the training seed interval')
    if cfg.league and (cfg.curriculum != 'mixed' or cfg.feedback != 'decision'):
        p.error('The opponent rotation uses --curriculum mixed --feedback decision')
    if cfg.profiles != (cfg.curriculum == 'ridge') or (cfg.profiles and
            (cfg.league or cfg.feedback != 'decision' or cfg.batch % 10 != 0)):
        p.error('Use --profiles --curriculum ridge --feedback decision and a batch divisible by ten')
    train(cfg)
