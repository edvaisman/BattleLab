"""Separate engineering games on development seeds. Never use a test seed to fit or audit."""

import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from field_credit import RELEASED, PIN
from .design import SCHEDULE, config, export, fixture, packed, require, sha, validate
from .evaluate import check


def run(args, jobs):
    # A short, fixed audit only. Evaluation uses persistent workers.
    data = b"".join(packed(row) + b"\n" for row in jobs)
    out = subprocess.run(
        ["node", "--import", "tsx", "tools/command-chain/" + args[0] + ".ts", *map(str, args[1:])],
        input=data,
        stdout=subprocess.PIPE,
        check=True,
    )
    require(len(out.stdout.splitlines()) == len(jobs), "Missing game")
    return list(map(json.loads, out.stdout.splitlines()))


def paths():
    conf = config(-1, "small")
    work = [fixture(conf, i) for i in range(8)]
    work[0]["model"] = json.loads(RELEASED.read_bytes())
    original = run(["rollout"], work)
    repeat = run(["rollout", "--scale", "small"], work)
    require(
        original == repeat and [g["id"] for g in repeat] == list(SCHEDULE),
        "Changed default training game",
    )
    print(
        "Unchanged rollout",
        len(work),
        "entire games",
        sum(g["audit"]["decisions"] for g in repeat),
        "actor votes",
    )


def evaluate(path, size):
    released = size == "released"
    block = -1 if released else 0
    pin = sha(path.read_bytes())
    require((pin == PIN) == released, "Expected released control")
    batch = [
        dict(
            id=b,
            seed=9801000 + 1000 * i,
            seat=i % 2,
            rival="command-rules" if not i % 2 else "neural-v2",
            team=size,
            size=size,
            block=block,
            commonGeneral=c,
        )
        for i, b in enumerate((SCHEDULE[0], SCHEDULE[1], SCHEDULE[5]))
        for c in (False, True)
    ]
    out = run(["scale_study/worker", path, size], batch)
    for r, j in zip(out, batch):
        check(j, r, pin)
    if released:
        earlier = run(["timing-worker", path, path, "released"], batch)
        for r, s in zip(out, earlier):
            require(
                all(r[k] == v for k, v in s.items() if k != "commander"),
                "Changed released outcome or orders",
            )
    print(
        size,
        len(out),
        "native and cross games plus duplicates. Nontrivial votes",
        *(sum(r["votes"][i] for r in out) for i in (0, 1)),
        flush=True,
    )


def pilot(root):
    from .fit import models_for, bundle, optimizer_check, setup, torch

    setup()
    conf = config(-1, "large")
    loc = root / "pilot" / "large"
    saved = torch.load(loc / "latest.pt", map_location="cpu", weights_only=True)
    end = validate(conf, saved["rows"], 1)
    m = models_for(conf)
    require(
        saved["config"] == conf and saved["rows"][0]["before"] == sha(packed(bundle(m))), "Bad pilot"
    )
    m.load_state_dict(saved["weights"], strict=True)
    optimizer_check(saved["optimizer"], m, 1)
    raw = packed(bundle(m))
    require(sha(raw) == end, "Raw weights changed")
    with TemporaryDirectory() as d:
        target = Path(d) / "large.json"
        target.write_bytes(export(raw, conf))
        evaluate(target, "large")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot", type=Path)
    args = parser.parse_args()
    if args.pilot:
        pilot(args.pilot)
    else:
        paths()
        evaluate(RELEASED, "released")
