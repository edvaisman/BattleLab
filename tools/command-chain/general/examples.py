"""Join field labels after observation. Never pass labels into the recurrent model."""

from base64 import b64decode
from typing import NamedTuple

import numpy as np
import torch

from field_verify import require
from .source import STATE, ACTION, HISTORY


def target(ending, window, people):
    dt, issued, arrived, inside, casualties, reply = window
    return [
        ending["score"],
        ending["control"],
        ending["strength"],
        int(issued > 0),
        arrived / max(issued, 1),
        inside / (dt * people),
        casualties / people,
        int(reply > 0),
    ]


class Episode(NamedTuple):
    votes: np.ndarray  # Authorized observations followed by actual action bytes
    factual: np.ndarray  # End and work after each of these actions
    turn: int  # Vote at which the tree forked, -1 for ineligible starts
    legal: np.ndarray
    labels: np.ndarray
    normal: int


def example(row):
    people = row["army"][row["seat"]]
    visits = row["history"]
    votes = np.frombuffer(b"".join(b64decode(v[1], validate=True) for v in visits), dtype="i1").reshape(
        -1, HISTORY
    )
    factual = np.asarray([target(row["base"], v[2:], people) for v in visits], dtype="f4").reshape(-1, 8)
    d = row["decision"]
    if d is None:
        return Episode(
            votes, factual, -1, np.empty((0, ACTION), dtype="i1"), np.empty((0, 8), dtype="f4"), -1
        )
    menu = np.frombuffer(b64decode(d["menu"], validate=True), dtype="i1").reshape(-1, ACTION)
    effects = np.asarray([target(b["ending"], b["window"], people) for b in d["branches"]], dtype="f4")
    k = row["ordinal"] - 1
    require(
        len(menu) == len(effects)
        and np.array_equal(votes[k, STATE:], menu[d["normal"]])
        and np.array_equal(factual[k], effects[d["normal"]]),
        "Action and labels must match",
    )
    return Episode(votes, factual, k, menu, effects, d["normal"])


class Inputs(NamedTuple):
    trajectory: torch.Tensor
    sizes: torch.Tensor  # Number of ongoing episodes on successive packed steps
    actions: torch.Tensor
    owner: torch.Tensor  # Index of the matching observation for each forecast


class Targets(NamedTuple):
    y: torch.Tensor
    menu: torch.Tensor  # Lookup into forecasts, padded with the first legal option
    valid: torch.Tensor
    ordinary: torch.Tensor
    actual: int  # Number of factual targets before the first menu


def shuffle_outcomes(data, seed):
    # Leave all ordinary histories intact. Only break the supervision linking
    # one arm to its measured result among options at the same instant.
    rng = np.random.default_rng(seed)
    return [e._replace(labels=e.labels[rng.permutation(len(e.labels))]) for e in data]


def batch(data, *, training=False, mode="full"):
    """Training uses every actual vote. Assessment stops at the one matched vote.

    The state of a current vote gets only the PREVIOUS action. A reset keeps
    the full current legal observation, including any recent dispatch flags,
    clears the prior action and starts a new GRU sequence. Reversal only
    reorders complete earlier observation/action pairs, leaving the present
    observation and its legal actions alone.
    """
    require(
        mode in ("full", "reset", "reverse") and not (training and mode == "reverse"), "History policy"
    )
    require(
        bool(data) and all(len(e.votes) and (training or e.turn >= 0) for e in data), "Empty trajectory"
    )
    lengths = np.asarray([len(e.votes) if training else e.turn + 1 for e in data])
    b = len(data)
    # Permute votes into PyTorch packed order. Store the inverse as well,
    # so output refers to the caller's exact order including equal lengths.
    pos = np.arange(lengths.max())[:, None]
    order = np.argsort(-lengths, kind="stable")
    present = pos < lengths[order]
    begins = lengths.cumsum() - lengths
    packed = (begins[order] + pos)[present]
    undo = np.empty_like(packed)
    undo[packed] = np.arange(len(packed))
    n = len(packed)
    raw = np.concatenate([e.votes[:l] for e, l in zip(data, lengths, strict=True)])
    if mode == "reverse":
        for start, l in zip(begins, lengths, strict=True):
            raw[start : start + l - 1] = raw[start : start + l - 1][::-1].copy()
    shifted = np.zeros_like(raw)
    shifted[:, :STATE] = raw[:, :STATE]
    sizes = present.sum(1, dtype=np.int64)
    if mode == "reset":
        sizes = np.array([n], dtype=np.int64)
    else:
        shifted[1:, STATE:] = raw[:-1, STATE:]
        shifted[begins, STATE:] = 0
    ids = np.asarray([i for i, e in enumerate(data) if e.turn >= 0], dtype=np.int64)
    num = np.array([len(data[i].legal) for i in ids], dtype=np.int64)
    require(len(num) == 0 or num.min() >= 2, "Menu")
    actions = [data[i].legal for i in ids]
    labels = [data[i].labels for i in ids]
    ordinary = [data[i].normal for i in ids]
    which = np.repeat(undo[begins[ids] + np.array([data[i].turn for i in ids], dtype=np.int64)], num)
    if training:
        actions.insert(0, raw[:, STATE:])
        labels.insert(0, np.concatenate([e.factual for e in data]))
        which = np.concatenate([undo, which])
    offset = n if training else 0
    width = int(num.max(initial=0))
    slot = np.arange(width)[None, :]
    valid = slot < num[:, None]
    ix = (num.cumsum() - num + offset)[:, None] + np.where(valid, slot, 0)
    require(
        len(lengths) == b and len(which) == offset + num.sum() and len(shifted) == sizes.sum(),
        "Unaligned rows",
    )

    def floats(x):
        return torch.from_numpy(x.astype("f4") / np.float32(127))

    inputs = Inputs(
        floats(shifted[packed]),
        torch.from_numpy(sizes),
        floats(np.concatenate(actions)),
        torch.from_numpy(which),
    )
    targets = Targets(
        torch.from_numpy(np.concatenate(labels)),
        torch.from_numpy(ix),
        torch.from_numpy(valid),
        torch.tensor(ordinary, dtype=torch.long),
        offset,
    )
    return inputs, targets
