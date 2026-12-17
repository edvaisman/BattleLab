"""Batched self-play with clipped PPO and a shared recurrent actor/critic."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import hashlib
import json
from pathlib import Path
import subprocess
import time
import torch
from torch.nn.utils.rnn import pad_sequence
from model import General

# Keep the mirrored and wooded layouts out of both learning and selection.
SMALL = ['neon_four_bells_standard', 'neon_salt_plain_standard', 'v3_court',
         'neon_lantern_relay', 'neon_four_bells_standard', 'neon_salt_plain_standard',
         'neon_north_market_peer_40v40', 'neon_league_games']
MIXED = SMALL + ['v3_district', 'neon_four_bells_standard', 'neon_salt_plain_standard', 'v3_bellstone']
CURRICULA = {'small': SMALL, 'mixed': MIXED, 'district': ['v3_district'],
             'quick': ['neon_salt_plain_standard', 'v3_court']}


def encode(data):
    return json.dumps(data, allow_nan=False, separators=(',', ':'))


def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()


def check_resume(out, checkpoint, actor):
    """Check the existing run before appending, including an interrupted final write."""
    step = checkpoint['step']
    progress = out / 'progress.jsonl'
    lines = progress.read_text().splitlines(keepends=True)
    saved = checkpoint.get('last_row')
    # The optimizer checkpoint is replaced atomically before logging. Only
    # the very last line may be missing or partially written on interruption.
    repair = False
    if saved is not None:
        if len(lines) == step - 1:
            lines.append('')
        if len(lines) != step or not (saved + '\n').startswith(lines[-1]):
            raise ValueError('Training log does not match the saved checkpoint')
        repair = lines[-1] != saved + '\n'
        lines[-1] = saved + '\n'
    if len(lines) != step or not lines[-1].endswith('\n'):
        raise ValueError('Incomplete training log')
    previous = None
    for i, line in enumerate(lines):
        row = json.loads(line)
        actual = hashlib.sha256((out / f'policy-{i:04d}.json').read_bytes()).hexdigest()
        if row['step'] != i + 1 or row['before'] != actual or (i and previous != actual):
            raise ValueError(f'Broken checkpoint chain before update {i+1}')
        previous = row['after']
    if previous != digest(encode(actor)):
        raise ValueError('Actor does not match the training log')
    if repair:
        tmp = out / 'next.jsonl'
        tmp.write_text(''.join(lines))
        tmp.replace(progress)


def rollout(worker, rows):
    result = []
    for row in rows:
        worker.stdin.write(encode(row) + '\n')
        worker.stdin.flush()
        line = worker.stdout.readline()
        if not line:
            raise RuntimeError('Simulation worker exited before returning a result')
        result.append(json.loads(line))
    return result


def pad(seq):
    data = pad_sequence([torch.tensor(row, dtype=torch.float64) for row in seq], batch_first=True)
    valid = torch.arange(data.size(1))[None, :] < torch.tensor([len(row) for row in seq])[:, None]
    return data, valid


def improve(model, optim, games, epochs):
    paths = [path for game in games for path in game['paths'] if path]
    rows = [row for path in paths for row in path]
    if not rows:
        raise ValueError('No strategic choices in batch')
    obs = [row['obs'] for row in rows]
    args = (torch.tensor([o['context'] for o in obs]),
            *pad([o['groups'] for o in obs]), *pad([o['plans'] for o in obs]),
            torch.tensor([r['memory'] for r in rows]))
    actions = torch.tensor([r['action'] for r in rows])
    old, mask = pad([r['logits'] for r in rows])
    old_dist = torch.distributions.Categorical(logits=old.masked_fill(~mask, -torch.inf))
    old_logp = old_dist.log_prob(actions)
    with torch.no_grad():
        check, values, h = model(*args)
        error = (check[mask] - old[mask]).abs().max().item()
        if error > 2e-5:
            raise ValueError(f'TypeScript/Python logit discrepancy {error}')
        # Bootstrap only within one side of one match. A rare decision can
        # span several reviews. The last transition always ends at terminal.
        advantages = []
        offset = 0
        for path in paths:
            adv = 0.
            rev = []
            for j in reversed(range(len(path))):
                i = offset + j
                delta = path[j]['reward'] - values[i].item()
                if j + 1 < len(path):
                    elapsed = (path[j+1]['tick'] - path[j]['tick']) / 100
                    gamma = 0.995 ** elapsed
                    delta += gamma * values[i+1].item()
                    if (h[i] - args[-1][i+1]).abs().max().item() > 2e-6:
                        raise ValueError('GRU recurrence mismatch')
                    adv *= gamma * 0.96
                adv += delta
                rev.append(adv)
            advantages.extend(reversed(rev))
            offset += len(path)
        adv = torch.tensor(advantages)
        returns = adv + values
        adv = (adv - adv.mean()) / (adv.std(unbiased=False) + 1e-8)
    # One decision of truncated BPTT. Each row starts from the actual
    # recurrent state saved while sampling the previous frozen policy.
    for _ in range(epochs):
        logits, value, _ = model(*args)
        dist = torch.distributions.Categorical(logits=logits)
        ratio = (dist.log_prob(actions) - old_logp).exp()
        gain = torch.minimum(ratio * adv, ratio.clamp(.8, 1.2) * adv).mean()
        mse = (returns - value).square().mean()
        entropy = dist.entropy().mean()
        loss = -gain + .5 * mse - .012 * entropy
        optim.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), .5, error_if_nonfinite=True)
        optim.step()
    return dict(decisions=len(rows), gain=gain.item(), mse=mse.item(), entropy=entropy.item(),
                max_logit_error=error, mean_abs_return=returns.abs().mean().item())


def train(args):
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(args.seed)
    # Match TypeScript's double precision dot products.
    torch.set_default_dtype(torch.float64)
    model = General()
    optim = torch.optim.Adam(model.parameters(), lr=args.lr)
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    conf = {k: v for k, v in vars(args).items() if k not in ('steps', 'workers', 'out', 'resume')}
    start = 0
    if args.resume:
        saved = torch.load(out / 'latest.pt', weights_only=True)
        if saved['config'] != conf or json.loads((out / 'config.json').read_text()) != conf:
            raise ValueError('Training configuration changed on resume')
        start = saved['step']
        if start > args.steps:
            raise ValueError('Cannot resume to an earlier update')
        model.load_state_dict(saved['weights'])
        optim.load_state_dict(saved['optimizer'])
        check_resume(out, saved, model.export())
    else:
        if any(out.iterdir()):
            raise FileExistsError('Choose an empty output directory or --resume')
        (out / 'config.json').write_text(encode(conf))
    schedule = CURRICULA[args.curriculum]
    with ExitStack() as stack:
        runners = [stack.enter_context(subprocess.Popen(
            ['node', '--import', 'tsx', 'tools/neural/rollout.ts'], text=True,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE)) for _ in range(args.workers)]
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=len(runners)))
        log = stack.enter_context((out / 'progress.jsonl').open('a'))
        for step in range(start, args.steps + 1):
            policy = model.export()
            payload = encode(policy)
            (out / f'policy-{step:04d}.json').write_text(payload)
            if step == args.steps:
                break
            jobs = []
            for i in range(step * args.batch, (step + 1) * args.batch):
                seed = args.first + i
                jobs.append(dict(id=schedule[i % len(schedule)], seed=seed,
                                 sampleSeed=args.seed + i, model=policy))
            # Cost-aware scheduling, deterministic assembly. One pipe per worker.
            tick = time.monotonic()
            chunks = [[] for _ in runners]
            loads = [0] * len(runners)
            for job in sorted(jobs, key=lambda j: j['id'] != 'v3_district'):
                k = loads.index(min(loads))
                chunks[k].append(job)
                loads[k] += 20 if job['id'] == 'v3_district' else 1
            games = sorted([g for batch in pool.map(rollout, runners, chunks) for g in batch],
                           key=lambda g: g['seed'])
            stats = improve(model, optim, games, args.epochs)
            stats.update(step=step + 1, games=len(games), seconds=round(time.monotonic() - tick, 3),
                         before=digest(payload), after=digest(encode(model.export())),
                         matches=[[g['id'], g['seed'], g['ticks'], g['winner'], g['reason']] for g in games])
            line = encode(stats)
            torch.save(dict(step=step+1, weights=model.state_dict(), optimizer=optim.state_dict(),
                            config=conf, last_row=line), out / 'next.pt')
            (out / 'next.pt').replace(out / 'latest.pt')
            print(line, file=log, flush=True)
            print(step + 1, stats['decisions'], 'decisions', stats['seconds'], 's',
                  'entropy', round(stats['entropy'], 4), 'error', stats['max_logit_error'], flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--steps', type=int, default=20)
    p.add_argument('--batch', type=int, default=24)
    p.add_argument('--epochs', type=int, default=5)
    p.add_argument('--lr', type=float, default=0.003)
    p.add_argument('--seed', type=int, default=173)
    p.add_argument('--first', type=int, default=3000000)
    p.add_argument('--curriculum', choices=CURRICULA, default='mixed')
    p.add_argument('--workers', type=int, default=4)
    p.add_argument('--resume', action='store_true')
    cfg = p.parse_args()
    if min(cfg.workers, cfg.steps, cfg.batch, cfg.epochs, cfg.first) <= 0 or \
            cfg.first + cfg.steps * cfg.batch > 10_000_000 or not (0 < cfg.lr < 1):
        p.error('Use positive sizes, a valid learning rate and the training seed interval')
    train(cfg)
