"""An action-conditioned field forecast. Both formation and plan counts can vary."""
from math import sqrt
from typing import NamedTuple

import torch
from torch import nn

from field_verify import require

WIDTHS = (56, 138, 304, 536)
SEED = 53109


class Batch(NamedTuple):
    context: torch.Tensor
    groups: torch.Tensor
    plans: torch.Tensor
    present: torch.Tensor
    legal: torch.Tensor
    labels: torch.Tensor
    original: torch.Tensor

    def rows(self, index):
        return Batch(*(t[index] for t in self))

    def independent(self):
        clean = self.context.clone()
        clean[:, 32:] = 0
        return self._replace(context=clean)

    def scrambled(self):
        # Break the link between orders and outcomes, preserving each menu of possible outcomes.
        rng = torch.Generator().manual_seed(SEED + 2)
        shuffled = self.labels.clone()
        for row, num in enumerate(self.legal.sum(-1).tolist()):
            shuffled[row, :num] = self.labels[row, torch.randperm(num, generator=rng)]
        return self._replace(labels=shuffled)


def pad(rows):
    count = torch.tensor([len(r) for r in rows], dtype=torch.long)
    vectors = nn.utils.rnn.pad_sequence([torch.tensor(r, dtype=torch.float32) for r in rows],
                                        batch_first=True)
    return vectors, torch.arange(vectors.shape[1]) < count.unsqueeze(-1)


def batch(examples):
    x, y, original, _ = zip(*examples)
    context, groups, plans = zip(*x)
    g, present = pad(groups)
    p, legal = pad(plans)
    labels, valid = pad(y)
    require(torch.equal(valid, legal) and legal.sum(-1).min() > 1 and present.any(-1).all(),
            'Missing legal option, outcome or unit')
    result = Batch(torch.tensor(context, dtype=torch.float32), g, p, present, legal, labels,
                   torch.tensor(original, dtype=torch.long))
    require(legal.gather(1, result.original[:, None]).all(), 'Original not on menu')
    return result


def average(x, mask):
    """One vote per menu even for commanders with more possible assignments."""
    return x.masked_fill(~mask, 0.).sum(-1) / mask.sum(-1)


def pair_loss(errors, mask):
    """Mean squared error across all distinct option pairs, then across menus.

    Sum_{i<j}(e_i-e_j)^2 = n sum_i(e_i-mean(e))^2. No quadratic tensor.
    """
    centered = (errors - average(errors, mask)[:, None]).masked_fill(~mask, 0.)
    return (2 * centered.square().sum(-1) / (mask.sum(-1)-1)).mean()


def utility(pred):
    return pred[..., 0] + .25 * pred[..., 1] + .1 * pred[..., 2]


class Forecast(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.width = h = width
        self.state = nn.Linear(56, h)
        self.group = nn.Linear(40, h)
        self.plan = nn.Linear(56, h)
        self.query = nn.Linear(h, h, bias=False)
        self.key = nn.Linear(h, h, bias=False)
        self.combine = nn.Linear(3*h, h)
        self.summary = nn.Linear(2*h, h)
        self.update = nn.Linear(2*h, h)
        self.refine = nn.Linear(h, h)
        self.finish = nn.Linear(h, h)
        self.head = nn.Linear(h, 3)

    def forward(self, data):
        # No input from labels, historical choice, order index or a full-world snapshot.
        z = torch.tanh(self.state(data.context))[:, None, :]
        g = torch.tanh(self.group(data.groups) + z)
        p = torch.tanh(self.plan(data.plans) + z)
        logits = torch.bmm(self.query(p), self.key(g).transpose(1, 2)) / sqrt(self.width)
        attention = logits.masked_fill(~data.present[:, None, :], -torch.inf).softmax(-1)
        e = torch.tanh(self.combine(torch.cat((z.expand_as(p), p, torch.bmm(attention, g)), -1)))
        pooled = e.masked_fill(~data.legal[..., None], 0.).sum(1, keepdim=True)
        pooled = pooled / data.legal.sum(1)[:, None, None]
        s = torch.tanh(self.summary(torch.cat((pooled, z), -1)))
        a = torch.tanh(self.update(torch.cat((e, s.expand_as(e)), -1)))
        final = a + self.finish(torch.tanh(self.refine(a)))
        out = self.head(final)
        return torch.cat((out[..., :1].sigmoid(), out[..., 1:].tanh()), -1)


def objective(pred, data):
    # Predict absolute match score, control and strength as well as utility differences.
    error = pred - data.labels
    absolute = error[..., 0].square() + .25*error[..., 1].square() + .1*error[..., 2].square()
    return pair_loss(utility(error), data.legal) + .35*average(absolute, data.legal).mean()


def stable():
    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float32)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(SEED)


def flat_bytes(model):
    import numpy as np
    return b''.join(w.detach().numpy().astype(np.dtype('<f4'), copy=False).tobytes()
                    for w in model.parameters())


def restore(width, raw):
    model = Forecast(width)
    require(len(raw) == 4*sum(w.numel() for w in model.parameters()), 'Invalid checkpoint length')
    vals = torch.frombuffer(bytearray(raw), dtype=torch.float32)
    require(torch.isfinite(vals).all(), 'Invalid checkpoint values')
    torch.nn.utils.vector_to_parameters(vals, model.parameters())
    require(raw == flat_bytes(model), 'Checkpoint did not round-trip')
    return model.eval()
