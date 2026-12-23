"""Locked forecasts on unseen menus. Run only after publishing the selection."""

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path

import numpy as np
import torch

from field_archive import save, lines
from field_credit import checksum, encode
from field_verify import get, unpack, require
from .examples import example, batch
from .model import FIELDS, stable
from .parity import observation, verify_parity
from .source import ROOT, load, counts
from .train import FIT, groups, frozen, verify, regret, tuning

SCORES = ROOT / "predictions"
MODES = ("full", "reset", "reverse")


def eligible(rows):
    return [example(r) for r in rows if r["decision"]]


def inputs_key(e, how):
    return sha256(encode(observation(e, how)).encode()).digest()


def repeated_inputs(data):
    result = {}
    training = eligible(load("train"))
    for mode in ("full", "reset"):
        seen = {inputs_key(e, mode) for e in training}
        check = [inputs_key(e, mode) for e in data]
        result[mode] = dict(
            uniqueTraining=len(seen), uniqueSealed=len(set(check)), seen=sum(q in seen for q in check)
        )
    return result


def utility(a):
    return a[..., 0] + 0.10 * a[..., 1] + 0.05 * a[..., 2]


def record(data, policy):
    require(len(policy) == len(data), "One action per fork")
    effects = np.array([e.labels[j] for e, j in zip(data, policy, strict=True)], dtype="f8")
    ordinary = np.array([e.labels[e.normal] for e in data], dtype="f8")
    best = np.array([utility(e.labels.astype("f8")).max() for e in data])
    y = utility(effects)
    return dict(
        average=dict(zip(FIELDS, effects.mean(0).tolist())),
        value=float(y.mean()),
        regret=float((best - y).mean()),
        bestCount=int(np.sum(best == y)),
        changed=sum(int(j != e.normal) for e, j in zip(data, policy, strict=True)),
        wins=int(sum(effects[:, 0] == 1)),
        draws=int(sum(effects[:, 0] == 0.5)),
        losses=int(sum(effects[:, 0] == 0)),
        improved=int(sum(effects[:, 0] > ordinary[:, 0])),
        worse=int(sum(effects[:, 0] < ordinary[:, 0])),
    )


def metrics(data, predictions):
    deltas = []
    absolute = []
    picks = []
    error = []
    for e, options in zip(data, predictions, strict=True):
        p = np.asarray(options, dtype="f8")
        require(
            p.shape == e.labels.shape and np.isfinite(p).all() and (abs(p) <= 1).all(),
            "Invalid forecasts",
        )
        diff = p - e.labels
        error.append((diff**2).mean(0))
        absolute.append(np.abs(diff).mean(0))
        i, j = np.triu_indices(len(p), 1)
        deltas.append(
            np.square(
                (utility(p) - utility(e.labels.astype("f8")))[i]
                - (utility(p) - utility(e.labels.astype("f8")))[j]
            ).mean()
        )
        picks.append(int(utility(p).argmax()))
    return dict(
        pairRmse=math.sqrt(float(np.mean(deltas))),
        mse=dict(zip(FIELDS, np.mean(error, axis=0).tolist())),
        mae=dict(zip(FIELDS, np.mean(absolute, axis=0).tolist())),
        **record(data, picks),
    ), picks


def baselines(data):
    normal = [e.normal for e in data]
    optimum = [int(utility(e.labels.astype("f8")).argmax()) for e in data]
    same = [[[0.0] * len(FIELDS) for p in e.legal] for e in data]
    first, _ = metrics(data, same)
    duplicate = conflict = different = winners = ties = 0
    for e in data:
        arms = [bytes(x) for x in e.legal]
        duplicate += int(len(set(arms)) < len(arms))
        conflict += int(
            any(
                a == b and not np.array_equal(e.labels[i], e.labels[j])
                for i, a in enumerate(arms)
                for j, b in enumerate(arms)
                if i < j
            )
        )
        different += int(np.ptp(utility(e.labels.astype("f8"))) > 0)
        winners += int(np.ptp(e.labels[:, 0]) > 0)
        ties += int(np.ptp(e.labels[:, 0]) == 0 and np.ptp(utility(e.labels.astype("f8"))) > 0)
    return dict(
        ordinary=record(data, normal),
        hindsight=record(data, optimum),
        first=first,
        duplicateMenu=duplicate,
        aliasConflict=conflict,
        differentValue=different,
        differentScore=winners,
        sameScoreDifferentValue=ties,
    )


@torch.inference_mode()
def forecasts(model, data, mode):
    out = []
    for g in groups(data):
        x, y = batch(g, mode=mode)
        v = model(x)
        out.extend(v[i[ok]].tolist() for i, ok in zip(y.menu, y.valid, strict=True))
    return out


def versions(report):
    return MODES if report["name"].startswith("w") else (report["mode"],)


def tables(data, runs, results):
    summarised = {}
    for r in runs:
        name = r["name"]
        full = None
        for how in versions(r):
            info, picks = metrics(data, results[name][how])
            if full is None:
                full = picks
            info["differentFromIntact"] = sum(a != b for a, b in zip(picks, full, strict=True))
            summarised[name + "/" + how] = info
    return summarised


def check_runtime(folder):
    # Runs exclusively on selection inputs, before any sealed comparison.
    chosen, blob = frozen()
    data = eligible(load("tune"))
    path = folder / "frozen.f32"
    save(path, blob)
    require(checksum(path) == chosen["sha256"], "Frozen bytes")
    report = verify_parity(blob, chosen["width"], data[:: max(1, len(data) // 96)])
    report["sha256"] = chosen["sha256"]
    report["set"] = "tune"
    save(FIT / "parity.json", (json.dumps(report, indent=2) + "\n").encode())
    print("Parity", report, flush=True)


def sealed(folder):
    stable()
    chosen, pin = frozen()
    runs = get(FIT / "selection.json")["runs"]
    require(get(FIT / "parity.json")["sha256"] == chosen["sha256"], "Parity missing")
    hold = eligible(load("tune"))
    rows = load("sealed")
    data = eligible(rows)
    results = {}
    for r in runs:
        name = r["name"]
        f = folder / (name + ".f32")
        model = verify(r, pin if name == chosen["name"] else f.read_bytes())
        require(regret(model, tuning(hold, r["mode"])) == r["chosen"]["regret"], "Wrong tuning score")
        results[name] = {mode: forecasts(model, data, mode) for mode in versions(r)}
        print(name, "complete", flush=True)
    files = []
    for j in range(0, len(data), 96):
        chunk = [
            dict(index=i, runs={k: {m: results[k][m][i] for m in results[k]} for k in results})
            for i in range(j, min(j + 96, len(data)))
        ]
        path = SCORES / f"pred-{j // 96:02d}.jsonl.gz"
        files.append(lines(path, chunk))
        require(path.stat().st_size < 400000, "Large forecast file")
    result = report(rows, data, runs, results, files)
    save(SCORES / "summary.json", (json.dumps(result, indent=2) + "\n").encode())


def report(rows, data, runs, results, files):
    return dict(
        selection=checksum(FIT / "selection.json"),
        source=checksum(ROOT / "source" / "sealed.json"),
        files=files,
        starts=counts(rows),
        repeats=repeated_inputs(data),
        controls=baselines(data),
        models=tables(data, runs, results),
    )


def verify_sealed():
    stable()
    chosen, pin = frozen()
    runs = get(FIT / "selection.json")["runs"]
    doc = get(SCORES / "summary.json")
    rows = load("sealed")
    data = eligible(rows)
    parts = doc["files"]
    require(
        [p["file"] for p in parts]
        == [f"pred-{i:02d}.jsonl.gz" for i in range(math.ceil(len(data) / 96))],
        "Parts",
    )
    entries = unpack(SCORES, parts)
    require([v["index"] for v in entries] == list(range(len(data))), "Order changed")
    results = {}
    for r in runs:
        name = r["name"]
        results[name] = {m: [v["runs"][name][m] for v in entries] for m in versions(r)}
    require(report(rows, data, runs, results, parts) == doc, "Changed forecasts or summaries")
    model = verify(chosen, pin)
    for mode in MODES:
        estimates = forecasts(model, data, mode)
        for a, b in zip(estimates, results[chosen["name"]][mode], strict=True):
            require(np.max(np.abs(np.array(a) - np.array(b))) < 1e-5, "Changed selected model")
    print("Controls", doc["starts"], doc["repeats"])
    for name, rec in doc["models"].items():
        print(
            name,
            round(rec["pairRmse"], 6),
            round(rec["regret"], 6),
            rec["wins"],
            rec["draws"],
            rec["losses"],
        )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    flags = cli.add_mutually_exclusive_group()
    flags.add_argument("--parity", type=Path)
    flags.add_argument("--archive", type=Path)
    args = cli.parse_args()
    if args.parity:
        check_runtime(args.parity)
    else:
        if args.archive:
            sealed(args.archive)
        verify_sealed()
