"""A causal, option-conditioned GRU for General decisions (offline only)."""

import numpy as np
import torch
from torch import nn
from torch.nn.utils.rnn import PackedSequence

from field_verify import require
from forecast.model import average, flat_bytes, pair_loss
from .source import ACTION, HISTORY
from .examples import Inputs, Targets

SEED = 61001
WIDTHS = (64, 224, 576)
FIELDS = ("score", "control", "strength", "issues", "arrival", "inside", "casualties", "reply")
REPEAT_GAIN = 0.025
REPEAT_DELAY = 600


def stable():
    torch.set_num_threads(1)
    torch.set_default_dtype(torch.float32)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(SEED)


def value(outputs):
    return outputs[..., 0] + 0.10 * outputs[..., 1] + 0.05 * outputs[..., 2]


class General(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.width = h = width
        self.observation = nn.Linear(HISTORY, h)
        self.gru = nn.GRU(h, h)
        self.option = nn.Linear(ACTION, h)
        self.interaction = nn.Linear(3 * h, h)
        self.predictions = nn.Linear(h, len(FIELDS))

    def history(self, trajectory, sizes):
        e = self.observation(trajectory).tanh()
        return self.gru(PackedSequence(e, sizes))[0].data

    def forecast(self, history, actions):
        a = self.option(actions).tanh()
        joined = self.interaction(torch.cat((history, a, history * a), dim=1)).tanh()
        raw = self.predictions(joined)
        return torch.cat((raw[:, :1].sigmoid(), raw[:, 1:3].tanh(), raw[:, 3:].sigmoid()), dim=1)

    def forward(self, inputs: Inputs):
        h = self.history(inputs.trajectory, inputs.sizes)
        return self.forecast(h[inputs.owner], inputs.actions)


def objective(output, truth: Targets):
    require(truth.actual > 0, "No factual outcomes")
    error = output - truth.y
    # Supervise on every ordinary vote, including games too short for the
    # intended fork. A separate within-menu term learns small differences
    # without letting a large menu dominate the batch by sheer pair count.
    absolute = (error.square() * output.new_tensor([1, 0.2, 0.2, 0.1, 0.2, 0.2, 0.2, 0.1])).sum(1)
    factual = absolute[: truth.actual].mean()
    if truth.menu.numel() == 0:
        return factual
    predicted = average(absolute[truth.menu], truth.valid).mean()
    delta = pair_loss(value(error)[truth.menu], truth.valid)
    auxiliary = torch.stack([pair_loss(y, truth.valid) for y in error[truth.menu].unbind(-1)]).mean()
    return 0.35 * factual + predicted + 2 * delta + 0.5 * auxiliary


def restore(width, raw):
    model = General(width)
    require(len(raw) == sum(p.numel() for p in model.parameters()) * 4, "Checkpoint length")
    vals = torch.from_numpy(np.frombuffer(raw, dtype="<f4").copy())
    require(torch.isfinite(vals).all().item(), "Nonfinite weights")
    nn.utils.vector_to_parameters(vals, model.parameters())
    require(flat_bytes(model) == raw, "Changed checkpoint")
    return model.eval()
