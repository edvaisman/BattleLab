"""Calibrate the two action scorers with matched counterfactual outcomes."""
import argparse
from collections import Counter
import copy
import hashlib
import json
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

from collect import REFERENCE, read, worlds
from freeze import frozen
from learn import Actor, WIDTHS, bundle, encode
from train import pad


@torch.no_grad()
def decode(data):
    """Inverse of the portable actor export. Critic weights are never used."""
    model = json.loads(data)
    actors = nn.ModuleDict({role: Actor(width) for role, width in WIDTHS.items()})

    def assign(target, values):
        target.copy_(torch.tensor(values, dtype=target.dtype).reshape(target.shape))

    for role, actor in actors.items():
        for name, values in model[role].items():
            if name in ('input', 'recurrent'):
                key = 'ih' if name == 'input' else 'hh'
                w, b = (getattr(actor.gru, x + '_' + key) for x in ('weight', 'bias'))
            else:
                layer = getattr(actor, name)
                w, b = layer.weight, layer.bias
            assign(w, values[:w.numel()])
            assign(b, values[w.numel():])
    if encode(bundle(actors)).encode() != data:
        raise ValueError('Could not round-trip actor file')
    return actors


@torch.no_grad()
def prepare(actor, examples):
    """Cache the fixed encoders. Validate the actual recurrence before fitting."""
    old, valid = pad([row['logits'] for row in examples])
    obs = [r['obs'] for r in examples]
    groups, gmask = pad([o['groups'] for o in obs])
    plans, pmask = pad([o['plans'] for o in obs])
    if not torch.equal(valid, pmask):
        raise ValueError('Action padding mismatch')
    prior = torch.tensor([r['memory'] for r in examples], dtype=torch.float64)
    check, _, state = actor(torch.tensor([o['context'] for o in obs], dtype=torch.float64), groups, gmask, plans, pmask, prior)
    logit_error = (old[valid] - check[valid]).abs().max().item()
    memory_error = (state - torch.tensor([r['next'] for r in examples], dtype=torch.float64)).abs().max().item()
    if not (logit_error <= 2e-5 and memory_error <= 2e-6):
        raise ValueError(f'Reference inference mismatch {logit_error} {memory_error}')
    plans = torch.tanh(actor.plan(plans))
    h = state.unsqueeze(1).expand_as(plans)
    x = torch.cat((plans, h, plans * h), -1)
    pairs = torch.tensor([[r['chosen'], r['alternative']] for r in examples])
    gaps = torch.tensor([r['advantage'] for r in examples], dtype=torch.float64)
    if not torch.isfinite(gaps).all() or not valid.gather(1, pairs).all():
        raise ValueError('Invalid preference')
    # Use the same numerical implementation on both sides of the likelihood ratio.
    return (x, valid, check, pairs, gaps), dict(max_logit_error=logit_error, max_memory_error=memory_error)


def relative_loss(model, data, indices):
    x, valid, old, pairs, gaps = (m[indices] for m in data)
    logits = model.logit(torch.tanh(model.actor(x))).squeeze(-1).masked_fill(~valid, -torch.inf)
    delta = (logits.gather(1, pairs) - old.gather(1, pairs))
    relative = delta[:, 1] - delta[:, 0]
    nll = F.softplus(-0.4 * gaps.sign() * relative)
    p = old.softmax(-1)
    # Mask the padded entries before subtracting to avoid infinity minus infinity.
    kl = (p * (old.log_softmax(-1).masked_fill(~valid, 0) -
               logits.log_softmax(-1).masked_fill(~valid, 0))).sum(-1)
    changed = logits.argmax(-1) != old.argmax(-1)
    return nll * gaps.abs(), kl, changed


def fit(actor, data, train_ids, valid_ids, epochs=24):
    if not train_ids.numel() or not valid_ids.numel():
        raise ValueError('Missing training or validation rows')
    for param in actor.parameters():
        param.requires_grad_(False)
    params = [p for m in (actor.actor, actor.logit) for p in m.parameters()]
    for p in params:
        p.requires_grad_(True)
    opt = torch.optim.Adam(params, lr=.002)
    history, best, snapshot = [], 0, None
    scale = data[4][train_ids].abs().mean().item()
    valid_weight = data[4][valid_ids].abs().sum().item()
    if not (scale > 0 and valid_weight > 0):
        raise ValueError('No non-tied preferences')
    for epoch in range(epochs+1):
        if epoch:
            order = train_ids[torch.randperm(train_ids.numel())]
            for ids in order.split(64):
                nll, kl, _ = relative_loss(actor, data, ids)
                loss = nll.mean() / scale + .02 * kl.mean()
                opt.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(params, .5, error_if_nonfinite=True)
                opt.step()
        with torch.no_grad():
            train_loss = relative_loss(actor, data, train_ids)[0].mean().item() / scale
            nll, kl, changed = relative_loss(actor, data, valid_ids)
            metric = nll.sum().item() / valid_weight
            history.append(dict(epoch=epoch, train_loss=train_loss, validation_loss=metric,
                                validation_kl=kl.mean().item(), different_argmax=changed.sum().item()))
            if epoch == 0 or metric < history[best]['validation_loss']:
                best = epoch
                snapshot = copy.deepcopy(actor.state_dict())
    actor.load_state_dict(snapshot)
    return dict(selected=history[best], history=history, training=train_ids.numel(), validation=valid_ids.numel())


def run(path, reference, out, n=160, first=9_000_000, valid=32, epochs=24):
    if out.exists() and any(out.iterdir()):
        raise FileExistsError('Use a fresh directory')
    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float64)
    torch.manual_seed(244)
    torch.use_deterministic_algorithms(True)
    raw = reference.read_bytes()
    if hashlib.sha256(raw).hexdigest() != REFERENCE:
        raise ValueError('Wrong guided checkpoint')
    actors = decode(raw)
    roles = list(actors.keys())
    split = first + n - valid
    rows = {role: [] for role in roles}
    metrics = {role: Counter() for role in roles}
    slots = list(worlds(n, first))
    summary = []
    for trial in read(path, slots, True):
        branches = []
        for b in trial['branches']:
            role = b['role']
            record = metrics[role]
            record['offered'] += 1
            record['changed_orders'] += int(b['changedOrders'])
            record['changed_winner'] += int(b['result']['winner'] != trial['base']['winner'])
            record['better'] += int(b['advantage'] > 0)
            record['worse'] += int(b['advantage'] < 0)
            rows[role].append((trial['seed'], b))
            exclude = {'obs', 'memory', 'logits', 'next'}
            branches.append({k: v for k, v in b.items() if k not in exclude})
        summary.append({**trial, 'branches': branches})
    report = dict(reference=REFERENCE, dataset_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                  worlds=len(slots), first=first, split=split, epochs=epochs, seed=244,
                  games=len(slots) + sum(len(x) for x in rows.values()), counts=metrics, roles={})
    for role, actor in actors.items():
        ids = torch.tensor([seed for seed, _ in rows[role]])
        data, error = prepare(actor, [r for _, r in rows[role]])
        train_ids = torch.where(ids < split)[0]
        valid_ids = torch.where(ids >= split)[0]
        result = fit(actor, data, train_ids, valid_ids, epochs)
        report['roles'][role] = dict(**result, **error)
        print(role, metrics[role], result['selected'], error, flush=True)
    out.mkdir(parents=True, exist_ok=True)
    model = out / 'policy.json'
    model.write_text(encode(bundle(actors)))
    data = frozen(model)
    (out / 'frozen.json').write_bytes(data)
    report['frozen'] = hashlib.sha256(data).hexdigest()
    (out / 'report.json').write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    (out / 'outcomes.jsonl').write_text(''.join(encode(r)+'\n' for r in summary))
    print(report['games'], report['frozen'], flush=True)
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--data', type=Path, required=True)
    p.add_argument('--weights', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    run(args.data, args.weights, args.out)
