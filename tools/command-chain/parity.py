"""Recompute exported TypeScript decisions with the trainer's PyTorch modules.

Check raw training precision and the quantized player contract separately.
All tensors are float64 on CPU. No simulator, RNG draws or scoring rules
are used to infer the expected action from the exported input.
"""
from collections import Counter
import argparse
from hashlib import sha256
import json
from pathlib import Path

import torch

from preferences import decode
from learn import WIDTHS
from train import pad


def rounded(x):
    # JavaScript Math.round ties toward positive infinity.
    return torch.floor(x * 1e6 + .5) / 1e6


@torch.no_grad()
def check(actor, rows):
    obs = [r['obs'] for r in rows]
    context = torch.tensor([o['context'] for o in obs])
    groups, gm = pad([o['groups'] for o in obs])
    plans, pm = pad([o['plans'] for o in obs])
    before = torch.tensor([r['prior'] for r in rows])
    state = torch.tensor([r['memory'] for r in rows])
    scores, valid = pad([r['scores'] for r in rows])
    pick = torch.tensor([r['selected'] for r in rows])
    if not torch.equal(valid, pm):
        raise ValueError('Candidate count differs')
    raw, _, h = actor(context, groups, gm, plans, pm, before)
    error = (raw[valid]-scores[valid]).abs().max().item()
    drift = (h-state).abs().max().item()
    if not (error <= 2e-5 and drift <= 2e-6):
        raise ValueError(f'Inference diverged before rounding. Scores {error}, memory {drift}')
    if not torch.equal(rounded(h), state):
        raise ValueError('Quantized recurrent state differs')
    p = torch.tanh(actor.plan(plans))
    m = rounded(h).unsqueeze(1).expand_as(p)
    x = torch.cat((p, m, p*m), -1)
    logits = rounded(actor.logit(torch.tanh(actor.actor(x))).squeeze(-1))
    if not torch.equal(logits[valid], scores[valid]):
        raise ValueError('Quantized legal scores differ')
    masked = logits.masked_fill(~valid, -torch.inf)
    if not torch.equal(masked.argmax(-1), pick):
        raise ValueError('Greedy choice differs')
    tied = (masked == masked.amax(1,keepdim=True)).sum(1) > 1
    return dict(decisions=len(rows), scores=valid.sum().item(), states=state.numel(),
                seats=[sum(r['side']==s for r in rows) for s in (0,1)],
                repeated=sum(any(r['prior']) for r in rows), ties=tied.sum().item(),
                before_rounding=dict(score_error=error, state_error=drift,
                                    different_picks=(raw.argmax(-1)!=pick).sum().item()),
                exact_after_rounding=True)


def audit(weights, cases, profile):
    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float64)
    torch.manual_seed(0)
    torch.use_deterministic_algorithms(True)
    pin = sha256(weights).hexdigest()
    if pin != profile['sha256']:
        raise ValueError('Unexpected policy file')
    actors = decode(weights)
    streams, counts = {}, Counter()
    groups = {key:[] for key in WIDTHS}
    for r in cases:
        key = (r['id'], r['seed'], r['side'], r['slot'])
        role = 'general' if r['slot'] == -1 else 'commander'
        if r['weights'] != pin or r['side'] not in (0,1) or r['slot'] not in (-1,0,1,2,3):
            raise ValueError('Policy or actor changed')
        prior_tick, state = streams.get(key, (-1,[0]*WIDTHS[role]))
        if r['tick'] <= prior_tick or r['tick'] % 100 != 20 or r['prior'] != state:
            raise ValueError('Out-of-order or missing private memory')
        streams[key] = (r['tick'], r['memory'])
        counts[key[0], key[1], role] += 1
        groups[role].append(r)
    expected = Counter({(g['id'],g['seed'],k):g[k]['decisions']
                        for g in profile['records'] for k in WIDTHS})
    if counts != expected or not all(groups.values()):
        raise ValueError('Missing decision samples')
    return dict(weights=pin, streams=len(streams), sample_count=sum(counts.values()),
                roles={k:check(actors[k],r) for k,r in groups.items()})


if __name__ == '__main__':
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument('--weights', type=Path, default=Path('packages/simulation-core/src/v3/chain/weights.json'))
    arg.add_argument('--profile', type=Path, required=True)
    arg.add_argument('--samples', type=Path, required=True)
    args = arg.parse_args()
    with args.samples.open() as samples:
        result = audit(args.weights.read_bytes(), map(json.loads, samples), json.loads(args.profile.read_bytes()))
    print(json.dumps(result, allow_nan=False, indent=2))
