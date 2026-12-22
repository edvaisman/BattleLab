"""Improve just the local action scorer using complete counterfactual menus."""
import argparse
from collections import Counter, defaultdict
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path

import torch

from field_credit import PIN, RELEASED, checksum, encode, fixtures, read, validation
from learn import bundle
from parity import check
from preferences import decode
from train import pad


def deterministic(seed):
    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float64)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(seed)


def center(raw, valid):
    """Identical consequences give zero credit regardless of prior progress."""
    masked = raw.masked_fill(~valid, 0.)
    mean = masked.sum(-1, keepdim=True) / valid.sum(-1, keepdim=True)
    return (masked - mean).masked_fill(~valid, 0.)


@torch.no_grad()
def prepare(reference, menus):
    """All actors share the released encoders. Use the verified, rounded GRU state."""
    actions = [row['decision'] for row in menus]
    plans, valid = pad([d['obs']['plans'] for d in actions])
    memory = torch.tensor([d['memory'] for d in actions])
    rewards, observed = pad([[r['utility'] for r in row['branches']] for row in menus])
    if not torch.equal(valid, observed) or not torch.isfinite(rewards).all():
        raise ValueError('Incomplete menu')
    p = torch.tanh(reference.plan(plans))
    h = memory.unsqueeze(1).expand_as(p)
    x = torch.cat((p, h, p*h), -1)
    old = scores(reference, x, valid)
    return x, valid, old.log_softmax(-1), center(rewards, valid)


def scores(actor, x, valid):
    value = actor.logit(torch.tanh(actor.actor(x))).squeeze(-1)
    return value.masked_fill(~valid, -torch.inf)


def objective(actor, data, rows):
    x, valid, prior, advantage = [v[rows] for v in data]
    raw = scores(actor, x, valid)
    p = raw.softmax(-1)
    # Mask both sides before subtracting. Never compute inf-inf for padding.
    delta = raw.log_softmax(-1).masked_fill(~valid, 0.) - prior.masked_fill(~valid, 0.)
    gain = (p * advantage).sum(-1)
    divergence = (p * delta).sum(-1)
    top = raw.argmax(-1, keepdim=True)
    released = prior.argmax(-1, keepdim=True)
    change = advantage.gather(-1, top) - advantage.gather(-1, released)
    return gain - .02 * divergence, divergence, change, top != released


def fit(actor, data, train, valid, epochs=24):
    if (not train.numel() or not valid.numel() or torch.isin(train, valid).any()
            or train.numel()+valid.numel() != data[0].shape[0]):
        raise ValueError('Expected disjoint training and validation sets')
    actor.requires_grad_(False)
    params = [p for layer in (actor.actor, actor.logit) for p in layer.parameters()]
    for p in params:
        p.requires_grad_(True)
    optimizer = torch.optim.Adam(params, lr=.002)
    history, best, snapshot = [], 0, None
    for epoch in range(epochs+1):
        if epoch:
            for batch in train[torch.randperm(len(train))].split(64):
                loss = -objective(actor, data, batch)[0].mean()
                optimizer.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(params, .5, error_if_nonfinite=True)
                optimizer.step()
        with torch.no_grad():
            train_value = objective(actor, data, train)[0].mean().item()
            value, kl, gain, changed = objective(actor, data, valid)
            history.append(dict(epoch=epoch, train=train_value, validation=value.mean().item(),
                                kl=kl.mean().item(), changed=changed.sum().item(),
                                greedy_advantage=gain.mean().item()))
            if epoch == 0 or history[epoch]['validation'] > history[best]['validation']:
                best = epoch
                snapshot = deepcopy(actor.state_dict())
    actor.load_state_dict(snapshot)
    return dict(train=len(train), validation=len(valid), history=history, selected=history[best])


def portable(actors):
    """Round the two changed layers only and reject drift anywhere else."""
    model = bundle(actors)
    old = json.loads(RELEASED.read_bytes())
    for layer in ('actor', 'logit'):
        values = [round(x, 6) for x in model['commander'][layer]]
        if not all(abs(x) <= 100 for x in values):
            raise ValueError('Invalid scorer')
        old['commander'][layer] = model['commander'][layer] = values
    if encode(model) != encode(old):
        raise ValueError('Frozen parameters moved')
    raw = encode(model).encode()
    decode(raw)
    return raw


def tabulate(rows):
    counts = defaultdict(Counter)
    for row in rows:
        for key in ('total', row['id'], row['rival']):
            c = counts[key]
            c['starts'] += 1
            arms = row['branches']
            c['finishes'] += 1 + len(arms)
            if not arms:
                c['ineligible'] += 1
                continue
            c['null_repeats'] += 1
            base = arms[row['decision']['selected']]
            c['alternatives'] += len(arms)-1
            c['menus_with_reversal'] += int(any(r['winner'] != base['winner'] for r in arms))
            c['changed_orders'] += sum(r['orders'] != base['orders'] for r in arms)
            c['changed_motion'] += sum(r['motion'] != base['motion'] for r in arms)
            c['better_result'] += sum(r['score'] > base['score'] for r in arms)
            c['worse_result'] += sum(r['score'] < base['score'] for r in arms)
    return counts


def collect_menus(root, rnd):
    if not 1 <= rnd <= 3 or checksum(RELEASED) != PIN:
        raise ValueError('Wrong round or reference')
    source = RELEASED.read_bytes()
    menus, ledger = [], []
    for i in range(1, rnd+1):
        folder = root / f'round{i}'
        pin = sha256(source).hexdigest()
        jobs = list(fixtures(f'train{i}'))
        rows = list(read(folder/'menus', jobs, pin))
        checked = [r for r in rows if 'decision' in r]
        parity = check(decode(source)['commander'], [r['decision'] for r in checked])
        digest = sha256()
        for row in rows:
            digest.update((encode(row)+'\n').encode())
        ledger.append(dict(round=i, source=pin, data=digest.hexdigest(), parity=parity, counts=tabulate(rows)))
        menus.extend(checked)
        if i < rnd:
            source = (folder/'team.json').read_bytes()
            previous = json.loads((folder/'report.json').read_bytes())
            if previous['output'] != sha256(source).hexdigest() or previous['ledger'] != ledger:
                raise ValueError('Broken training history')
    return source, menus, ledger


def write_once(path, raw):
    if path.exists() and path.read_bytes() != raw:
        raise ValueError(f'Conflicting result at {path}')
    staging = path.with_suffix('.part')
    staging.write_bytes(raw)
    staging.replace(path)


def run(root, rnd):
    seed = 371 + rnd
    deterministic(seed)
    source, menus, ledger = collect_menus(root, rnd)
    actors = decode(source)
    reference = decode(RELEASED.read_bytes())['commander']
    data = prepare(reference, menus)
    held = torch.tensor([validation(row) for row in menus])
    report = fit(actors['commander'], data, torch.where(~held)[0], torch.where(held)[0])
    model = portable(actors)
    report.update(seed=seed, ledger=ledger, output=sha256(model).hexdigest())
    out = root/f'round{rnd}'
    write_once(out/'team.json', model)
    write_once(out/'report.json', (encode(report)+'\n').encode())
    print(ledger[-1]['counts']['total'], report['selected'], report['output'], flush=True)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--round', type=int, choices=[1, 2, 3], required=True)
    cfg = parser.parse_args()
    run(cfg.out, cfg.round)
