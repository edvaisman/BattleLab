"""Replay prefix-only forecasts in Node without passing choice or ending."""

from base64 import b64encode
import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
import torch

from field_credit import encode
from field_verify import require
from .examples import batch
from .source import STATE
from .model import restore, value, stable

TOL = 1e-5


def pack(v):
    return b64encode(v.tobytes()).decode()


def observation(e, mode):
    require(mode in ("full", "reset", "reverse") and e.turn >= 0, "No decision")
    earlier = e.votes[: e.turn]
    if mode == "reset":
        earlier = earlier[:0]
    elif mode == "reverse":
        earlier = earlier[::-1]
    return dict(
        earlier=list(map(pack, earlier)),
        current=pack(e.votes[e.turn, :STATE]),
        options=list(map(pack, e.legal)),
    )


@torch.inference_mode()
def verify_parity(raw, width, data, modes=("full", "reset", "reverse")):
    stable()
    net = restore(width, raw)
    selected = [e for e in data if e.turn >= 0]
    require(len(selected) > 0, "Empty parity set")
    feed = []
    answers = []
    for mode in modes:
        for i in range(0, len(selected), 96):
            rows = selected[i : i + 96]
            feed.extend(encode(observation(e, mode)) for e in rows)
            x, y = batch(rows, mode=mode)
            history = net.history(x.trajectory, x.sizes)[x.owner]
            output = net.forecast(history, x.actions)
            val = value(output.double())
            for menu, valid in zip(y.menu, y.valid, strict=True):
                indices = menu[valid]
                answers.append(
                    (history[indices[0]].numpy(), output[indices].numpy(), val[indices].numpy())
                )
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "weights.f32"
        path.write_bytes(raw)
        result = subprocess.run(
            ["node", "--import", "tsx", str(Path(__file__).with_suffix(".ts")), str(path), str(width)],
            input="\n".join(feed) + "\n",
            text=True,
            stdout=subprocess.PIPE,
            check=True,
        )
    hidden = errors = values = 0.0
    decisions = differences = exact_ties = choices = 0
    worst_disagreement = 0.0
    for (h, labels, utility), line in zip(answers, result.stdout.splitlines(), strict=True):
        p = json.loads(line)
        memory = np.array(p["hidden"])
        out = np.array([z["estimates"] for z in p["menu"]])
        v = np.array([z["value"] for z in p["menu"]])
        require(
            memory.shape == h.shape
            and out.shape == labels.shape
            and utility.shape == v.shape
            and np.isfinite(memory).all()
            and np.isfinite(out).all()
            and np.isfinite(v).all()
            and p["chosen"] == int(v.argmax()),
            "Inconsistent runtime output",
        )
        hidden = max(hidden, float(abs(memory - h).max()))
        errors = max(errors, float(abs(out - labels).max()))
        values = max(values, float(abs(v - utility).max()))
        choices += len(v)
        decisions += 1
        exact_ties += int((utility == utility.max()).sum() > 1)
        if p["chosen"] != int(utility.argmax()):
            differences += 1
            worst_disagreement = max(worst_disagreement, float(utility.max() - utility[p["chosen"]]))
    require(
        max(errors, hidden, values) < TOL and worst_disagreement < 2 * TOL,
        "Forecast implementations disagree",
    )
    return dict(
        modes=list(modes),
        decisions=decisions,
        options=choices,
        hidden=hidden,
        outputs=errors,
        value=values,
        exactTies=exact_ties,
        choiceDifferences=differences,
        maxGap=worst_disagreement,
    )
