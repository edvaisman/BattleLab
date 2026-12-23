"""Learn on the training trajectories. Select on matched alternatives in tune only."""

import argparse
import gzip
from hashlib import sha256
import json
from math import ceil, inf, isfinite, sqrt
from pathlib import Path
import platform
from time import monotonic, process_time

import numpy as np
import torch

from field_archive import save
from field_credit import checksum
from field_verify import get, require
from forecast.model import flat_bytes
from .examples import example, batch, shuffle_outcomes
from .model import (
    General,
    WIDTHS,
    SEED,
    FIELDS,
    REPEAT_DELAY,
    REPEAT_GAIN,
    stable,
    value,
    objective,
    restore,
)
from .source import ROOT, load, counts

EPOCHS = 12
SIZE = 96
RUNS = {**{"w" + str(h): h for h in WIDTHS}, "current": 224, "permuted": 224}
FIT = ROOT / "fit"
SHARD = 320000


def groups(data):
    return [data[j : j + SIZE] for j in range(0, len(data), SIZE)]


def tuning(data, mode="full"):
    return [batch(g, mode=mode) for g in groups([e for e in data if e.turn >= 0])]


@torch.inference_mode()
def regret(model, batches):
    all_errors = []
    for x, y in batches:
        actual = value(y.y.double())[y.menu].masked_fill(~y.valid, -torch.inf)
        estimated = value(model(x).double())[y.menu].masked_fill(~y.valid, -torch.inf)
        pick = estimated.argmax(1, keepdim=True)
        all_errors.append(actual.amax(1) - actual.gather(1, pick).squeeze(1))
    return torch.cat(all_errors).mean().item()


def learning_rate(width):
    return 0.0015 * sqrt(WIDTHS[0] / width)


def fit(name, data, validate, epochs=EPOCHS):
    stable()
    start = monotonic()
    cpu = process_time()
    mode = "reset" if name == "current" else "full"
    if name == "permuted":
        data = shuffle_outcomes(data, SEED + 2)
    width = RUNS[name]
    net = General(width)
    count = sum(t.numel() for t in net.parameters())
    optimizer = torch.optim.AdamW(net.parameters(), lr=learning_rate(width), weight_decay=0.01)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, epochs, eta_min=1e-5)
    generator = torch.Generator().manual_seed(SEED + 1)
    log = []
    best = inf
    steps = 0
    for epoch in range(1, epochs + 1):
        net.train()
        total = 0.0
        for indices in torch.randperm(len(data), generator=generator).split(SIZE):
            x, y = batch([data[i] for i in indices.tolist()], training=True, mode=mode)
            optimizer.zero_grad(set_to_none=True)
            loss = objective(net(x), y)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0, error_if_nonfinite=True)
            optimizer.step()
            total += loss.item() * len(indices)
            steps += 1
        net.eval()
        score = regret(net, validate)
        require(isfinite(score) and isfinite(total), "Nonfinite fit")
        log.append(dict(epoch=epoch, updates=steps, objective=total / len(data), regret=score))
        if score < best:
            best = score
            pin = flat_bytes(net)
        scheduler.step()
        print(
            name,
            count,
            epoch,
            steps,
            f"loss {total / len(data):.7f} regret {score:.7f}",
            f"{monotonic() - start:.1f}s ({process_time() - cpu:.1f} CPU)",
            flush=True,
        )
    wall = monotonic() - start
    training = process_time() - cpu
    require(regret(restore(width, pin), validate) == best, "Restored selection")
    return dict(
        name=name,
        width=width,
        mode=mode,
        parameters=count,
        bytes=len(pin),
        trainingGames=len(data),
        updates=steps,
        wallSeconds=round(wall, 3),
        cpuSeconds=round(training, 3),
        sha256=sha256(pin).hexdigest(),
        log=log,
        chosen=min(log, key=lambda q: q["regret"]),
    ), pin


def select(reports):
    table = {r["name"]: r for r in reports}
    require(len(reports) == len(RUNS) and table.keys() == RUNS.keys(), "Incomplete size ladder")
    candidates = [table[f"w{h}"] for h in WIDTHS]
    return min(candidates, key=lambda r: (r["chosen"]["regret"], r["width"], r["chosen"]["epoch"]))


def audit(report, epochs=EPOCHS):
    name = report["name"]
    width = RUNS[name]
    per = ceil(report["trainingGames"] / SIZE)
    require(
        width == report["width"]
        and report["bytes"] == 4 * report["parameters"]
        and report["mode"] == ("reset" if name == "current" else "full")
        and report["updates"] == epochs * per
        and report["cpuSeconds"] > 0
        and report["wallSeconds"] > 0
        and [z["epoch"] for z in report["log"]] == list(range(1, epochs + 1))
        and all(
            z["updates"] == per * z["epoch"] and isfinite(z["objective"]) and 0 <= z["regret"] <= 1.31
            for z in report["log"]
        )
        and report["chosen"] == min(report["log"], key=lambda z: z["regret"]),
        "Changed selection",
    )


def verify(report, raw, epochs=EPOCHS):
    audit(report, epochs)
    require(
        len(raw) == report["bytes"] and sha256(raw).hexdigest() == report["sha256"], "Changed weights"
    )
    return restore(report["width"], raw)


def sources():
    return {k: checksum(ROOT / "source" / (k + ".json")) for k in ("train", "tune")}


def freeze(raw):
    parts = []
    for i in range(0, len(raw), SHARD):
        chunk = raw[i : i + SHARD]
        path = FIT / f"policy-{i // SHARD:02d}.f32.gz"
        compressed = bytearray(gzip.compress(chunk, mtime=0))
        compressed[9] = 255
        require(gzip.decompress(compressed) == chunk, "Broken part")
        save(path, bytes(compressed))
        parts.append(dict(file=path.name, sha256=sha256(chunk).hexdigest()))
    return parts


def protocol():
    return dict(
        seed=SEED,
        epochs=EPOCHS,
        batch=SIZE,
        fields=list(FIELDS),
        inputs=sources(),
        repeatGain=REPEAT_GAIN,
        repeatDelay=REPEAT_DELAY,
        architecture="general-gru-1",
    )


def frozen():
    doc = get(FIT / "selection.json")
    require(doc["protocol"] == protocol(), "Selection protocol")
    for report in doc["runs"]:
        audit(report)
        require(report["trainingGames"] == doc["train"]["starts"] - doc["empty"], "Training examples")
    chosen = select(doc["runs"])
    require(
        chosen["name"] == doc["selected"] and chosen["sha256"] == doc["sha256"], "Different selection"
    )
    full = bytearray()
    for i, part in enumerate(doc["parts"]):
        require(part["file"] == f"policy-{i:02d}.f32.gz", "Wrong part")
        raw = gzip.decompress((FIT / part["file"]).read_bytes())
        require(
            len(raw) == min(SHARD, chosen["bytes"] - i * SHARD)
            and sha256(raw).hexdigest() == part["sha256"],
            "Shard integrity",
        )
        full.extend(raw)
    verify(chosen, full)
    return chosen, bytes(full)


def train(folder):
    stable()
    rows = load("train")
    train_summary = counts(rows)
    data = [example(r) for r in rows if r["history"]]
    del rows
    hold = load("tune")
    tune_summary = counts(hold)
    hold = [example(r) for r in hold]
    batches = {mode: tuning(hold, mode) for mode in ("full", "reset")}
    reports = []
    for name in RUNS:
        validate = batches["reset" if name == "current" else "full"]
        path = folder / (name + ".json")
        f = folder / (name + ".f32")
        if not path.exists():
            record, blob = fit(name, data, validate)
            save(f, blob)
            save(path, (json.dumps(dict(protocol=protocol(), report=record), indent=2) + "\n").encode())
        item = get(path)
        report = item["report"]
        require(item["protocol"] == protocol() and report["name"] == name, "Fit source")
        require(
            regret(verify(report, f.read_bytes()), validate) == report["chosen"]["regret"],
            "Validation moved",
        )
        reports.append(report)
    best = select(reports)
    parts = freeze((folder / (best["name"] + ".f32")).read_bytes())
    summary = dict(
        protocol=protocol(),
        train=train_summary,
        tune=tune_summary,
        empty=train_summary["starts"] - len(data),
        python=platform.python_version(),
        torch=str(torch.__version__),
        numpy=np.__version__,
        selected=best["name"],
        sha256=best["sha256"],
        runs=reports,
        parts=parts,
    )
    save(FIT / "selection.json", (json.dumps(summary, indent=2) + "\n").encode())
    require(frozen()[0] == best, "Selection roundtrip")
    print("Frozen", best["name"], best["chosen"], best["sha256"])


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", type=Path)
    train(cli.parse_args().folder)
