"""Predict the physical consequences of the actual assignment for each formation."""
from typing import NamedTuple

import numpy as np
import torch
from torch import nn

from field_verify import require
from forecast.model import average, flat_bytes, pair_loss
from .source import TACTICS

WIDTHS = (64, 192, 448)
SEED = 54103
THRESHOLD = .01


class Batch(NamedTuple):
    context: torch.Tensor
    units: torch.Tensor
    orders: torch.Tensor
    present: torch.Tensor
    legal: torch.Tensor
    identities: torch.Tensor
    labels: torch.Tensor
    original: torch.Tensor

    def rows(self, ix):
        return Batch(*(t[ix] for t in self))

    def scrambled(self):
        rng = torch.Generator().manual_seed(SEED+2)
        labels = self.labels.clone()
        for row, n in enumerate(self.legal.sum(1).tolist()):
            labels[row, :n] = self.labels[row, torch.randperm(n, generator=rng)]
        return self._replace(labels=labels)


def batch(examples):
    b = len(examples)
    m = max(len(e.features['members']) for e in examples)
    p = max(len(e.names) for e in examples)
    context = np.zeros((b, 56), dtype=np.float32)
    units = np.zeros((b, m, 80), dtype=np.float32)
    orders = np.zeros((b, p, m, 36), dtype=np.float32)
    present = np.zeros((b, m), dtype=bool)
    legal = np.zeros((b, p), dtype=bool)
    identities = np.zeros((b, p, len(TACTICS)), dtype=np.float32)
    labels = np.zeros((b, p, 8), dtype=np.float32)
    indices = np.zeros(b, dtype=np.int64)
    for i, ex in enumerate(examples):
        f = ex.features
        n, k = len(f['members']), len(ex.names)
        require(n > 0 and k > 1 and len(f['plans']) == len(ex.labels) == k and 0 <= ex.normal < k,
                'Incomplete assignment')
        context[i] = f['context']
        units[i, :n] = f['members']
        orders[i, :k, :n] = f['plans']
        present[i, :n] = True
        legal[i, :k] = True
        identities[i, range(k), [TACTICS.index(t) for t in ex.names]] = 1.
        labels[i, :k] = ex.labels
        indices[i] = ex.normal
    return Batch(*map(torch.from_numpy, (context, units, orders, present, legal, identities, labels, indices)))


class Mission(nn.Module):
    def __init__(self, width, named=False):
        super().__init__()
        self.width = h = width
        self.context = nn.Linear(56, h)
        self.member = nn.Linear(80, h)
        self.order = nn.Linear(36, h)
        self.gate = nn.Linear(h, h)
        self.joint = nn.Linear(2*h, h)
        self.attention = nn.Linear(h, 1)
        self.state = nn.Linear(2*h, h)
        self.compare = nn.Linear(3*h, h)
        self.refine = nn.Linear(h, h)
        self.update = nn.Linear(h, h)
        self.head = nn.Linear(h, 8)
        # Extra ablation only. Placed last for identical common initialization.
        self.identity = nn.Linear(len(TACTICS), h, bias=False) if named else None

    def forward(self, data):
        # Join order and addressed member *before* pooling. A horse and a
        # shield formation swapping work need not yield the same prediction.
        c = torch.tanh(self.context(data.context))[:, None]
        u = torch.tanh(c + self.member(data.units))
        o = self.order(data.orders)
        if self.identity is not None:
            o = o + self.identity(data.identities)[:, :, None]
        proposed = torch.tanh(o + u[:, None])
        gated = proposed * self.gate(u).sigmoid()[:, None]
        work = torch.tanh(self.joint(torch.cat([proposed, gated], -1)))
        raw = self.attention(work).squeeze(-1)
        attn = raw.masked_fill(~data.present[:, None], -torch.inf).softmax(-1)
        plan = (attn[..., None] * work).sum(2)
        # Both masks matter. Empty rows must never receive probability
        # mass, or change a prediction when batched with a bigger mission.
        pool = plan.masked_fill(~data.legal[..., None], 0.).sum(1, keepdim=True)
        pool = pool / data.legal.sum(1)[:, None, None]
        context = torch.tanh(self.state(torch.cat([c, pool], -1)))
        features = torch.cat([plan, plan-pool, plan*context], -1)
        z = torch.tanh(self.compare(features))
        z = z + self.update(torch.tanh(self.refine(z)))
        # Eight unconstrained conditional means, four per horizon. Do not
        # clamp predicted differences or treat them as win probabilities.
        return self.head(z)


def utility(p):
    return .65*p[..., 4] + .45*p[..., 5] + p[..., 7]


def objective(pred, data):
    err = pred-data.labels
    primary = pair_loss(utility(err), data.legal)
    auxiliary = average(err.square().mean(-1), data.legal).mean()
    # A menu has the same weight regardless of the number of alternatives.
    return primary + .5*auxiliary


def stable():
    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float32)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(SEED)


def restore(width, raw, named=False):
    model = Mission(width, named)
    require(len(raw) == 4*sum(w.numel() for w in model.parameters()), 'Checkpoint size')
    params = torch.frombuffer(bytearray(raw), dtype=torch.float32)
    require(torch.isfinite(params).all(), 'Bad checkpoint')
    nn.utils.vector_to_parameters(params, model.parameters())
    require(raw == flat_bytes(model), 'Parameter order or precision')
    return model.eval()
