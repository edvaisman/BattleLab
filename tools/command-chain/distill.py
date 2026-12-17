"""Learn two policies from the rules hierarchy before further self-play.

Labels come from each current decision. Actions actually executed to reach
the next observation may differ. Use the entire sequence in each training
minibatch and select an epoch on disjoint teacher worlds.
"""
import argparse
import copy
from pathlib import Path
from hashlib import sha256
import gzip
import json

import torch
from torch import nn

from demos import SCHEDULE
from learn import Actor, WIDTHS, bundle, encode
from train import pad


def read_demos(folder, index):
    games = []
    for i, job in enumerate(index):
        seed = job['seed']
        if seed != 6000000+i or job['id'] != SCHEDULE[i % len(SCHEDULE)]:
            raise ValueError('Not the training demonstration sequence')
        if job['noise'] != [0, 0.12, 0.35][(i // len(SCHEDULE) + i) % 3]:
            raise ValueError('Wrong disturbance schedule')
        raw = gzip.decompress((folder / f'{seed}.json.gz').read_bytes())
        if sha256(raw).hexdigest() != job['sha256']:
            raise ValueError('Invalid demonstration checksum')
        game = json.loads(raw)
        if not all(game[k] == job[k] for k in ('id', 'seed', 'noise')):
            raise ValueError('Game mismatch')
        if game['winner'] not in (0, 1, 2) or not game['commander'] or len(game['general']) != 2:
            raise ValueError('Incomplete demonstration')
        for role in WIDTHS:
            for path in game[role]:
                before = 0
                for row in path:
                    if (not before < row['tick'] <= game['tick'] or row['tick'] % 100 != 20 or
                            not 0 <= row['target'] < len(row['obs']['plans']) or
                            not 0 <= row['action'] < len(row['obs']['plans']) or
                            (not job['noise'] and row['target'] != row['action'])):
                        raise ValueError('Invalid recurrent trajectory')
                    before = row['tick']
        games.append(game)
    return games


def make_batch(games, role):
    paths = sorted((path for g in games for path in g[role] if path), key=len, reverse=True)
    rows = []
    sizes = []
    for t in range(len(paths[0])):
        active = [path[t] for path in paths if len(path) > t]
        sizes.append(len(active))
        rows.extend(active)
    obs = [r['obs'] for r in rows]
    return (torch.tensor([o['context'] for o in obs]),
            *pad([o['groups'] for o in obs]), *pad([o['plans'] for o in obs]),
            torch.tensor([r['target'] for r in rows]), sizes)


def step(model, batch, opt=None):
    contexts, groups, gm, plans, pm, y, sizes = batch
    g = torch.tanh(model.group(groups))
    p = torch.tanh(model.plan(plans))
    x = torch.cat((contexts, model.pool(g, model.groupGate, gm),
                   model.pool(p, model.planGate, pm)), -1)
    h = torch.zeros((sizes[0], model.gru.hidden_size))
    hidden = []
    for i, tick in enumerate(x.split(sizes)):
        if i % 8 == 0:
            h = h.detach()
        h = model.gru(tick, h[:len(tick)])
        hidden.append(h)
    state = torch.cat(hidden).unsqueeze(1).expand_as(p)
    nodes = torch.cat((p, state, p * state), -1)
    logits = model.logit(torch.tanh(model.actor(nodes))).squeeze(-1).masked_fill(~pm, -torch.inf)
    log_p = logits.log_softmax(-1)
    nll = -log_p.gather(-1, y[:, None]).mean()
    if opt is not None:
        # Mild smoothing on legal options only. Retain exploration for PPO.
        uniform = -(log_p.masked_fill(~pm, 0).sum(-1) / pm.sum(-1)).mean()
        loss = 0.95 * nll + 0.05 * uniform
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.0, error_if_nonfinite=True)
        opt.step()
    return len(y), int((logits.argmax(-1) == y).sum()), nll.item()


def aggregate(model, batches, opt=None):
    total, hits, nll = 0, 0, 0.
    for batch in batches:
        n, correct, ce = step(model, batch, opt)
        total += n
        hits += correct
        nll += ce*n
    return dict(choices=total, hits=hits, accuracy=hits/total, nll=nll/total)


def train(folder, out, seed, epochs, held):
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(seed)
    torch.set_default_dtype(torch.float64)
    index = (folder / 'index.json').read_bytes()
    games = read_demos(folder, json.loads(index))
    group = len(SCHEDULE)
    if len(games) <= held or len(games) % group != 0 or held <= 0 or held % group != 0:
        raise ValueError('Reserve whole blocks and at least one train and validation block')
    out.mkdir(exist_ok=True, parents=True)
    if any(out.iterdir()):
        raise ValueError('Use an empty distillation directory')
    actors = nn.ModuleDict({k: Actor(h) for k, h in WIDTHS.items()})
    config = dict(seed=seed, epochs=epochs, games=len(games), held=held, first=games[0]['seed'],
                  index_sha256=sha256(index).hexdigest(), width=WIDTHS)
    stats = {}
    for role, model in actors.items():
        opt = torch.optim.Adam(model.parameters(), lr=0.003)
        history = []
        batches = [make_batch(games[k:k+group], role) for k in range(0, len(games), group)]
        validation = batches[-held//group:]
        training = batches[:-held//group]
        best, saved = None, None
        for epoch in range(epochs+1):
            fit = None
            if epoch:
                fit = aggregate(model, [training[i] for i in torch.randperm(len(training))], opt)
            with torch.no_grad():
                check = aggregate(model, validation)
            history.append(dict(epoch=epoch, train=fit, validation=check))
            if best is None or check['nll'] < history[best]['validation']['nll']:
                best = epoch
                saved = copy.deepcopy(model.state_dict())
            print(role, epoch, 'validation', round(check['accuracy'], 5),
                  'nll', round(check['nll'], 4), 'best', best, flush=True)
        model.load_state_dict(saved)
        stats[role] = dict(best=best, history=history)
        del batches, training, validation
    data = encode(bundle(actors))
    stats.update(config=config, sha256=sha256(data.encode()).hexdigest())
    (out / 'policy.json').write_text(data)
    (out / 'report.json').write_text(json.dumps(stats, indent=2, allow_nan=False)+'\n')
    torch.save(dict(actors=actors.state_dict(), sha256=stats['sha256'], config=config), out / 'teacher.pt')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('folder', type=Path)
    p.add_argument('out', type=Path)
    p.add_argument('--epochs', type=int, default=20)
    p.add_argument('--seed', type=int, default=242)
    p.add_argument('--held', type=int, default=48)
    args = p.parse_args()
    if args.epochs < 1:
        p.error('Use a positive epoch count')
    train(args.folder, args.out, args.seed, args.epochs, args.held)
