"""Evaluate the already selected formation model on the frozen disputed menus."""

from __future__ import annotations
from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import json

from field_credit import checksum, encode
from field_verify import require
from forecast.score import decisions
from missions import source
from missions.model import THRESHOLD, batch, stable, utility
from missions.score import parity
from missions.train import FIT, output, released_selection
from .collect import ROOT, BOARDS, RIVALS
from .score import DATA, archive_result, comparison, contrast, restore, stats


def inputs(rows):
    # No access to scores, future orders, opponent type, seed, position,
    # scripted choice or individual unit IDs inside the network.
    examples = []
    for i, r in enumerate(rows):
        if d := r.get("decision"):
            f = d["features"]
            names = d["names"]
            examples.append(
                source.Example(
                    f, [[0.0] * 8 for _ in names], names, d["selected"], (i,), source.signature(f)
                )
            )
    return examples


def common(examples, training):
    # Do the same cross-partition deduplication as missions.source.examples.
    # Keep all repetitions in a partition, count exact overlaps separately.
    wanted = {e.signature for e in examples}
    result = {}
    for r in training:
        split = source.partition(r["seed"])
        for d in r["decisions"]:
            key = source.signature(d["features"])
            if key in wanted:
                result.setdefault(key, split)
    return result


def choose(examples, info, blob, net):
    data = batch(examples)
    out = output(net, data)
    values = utility(out.double())
    selected = decisions(values, data.legal, data.original, THRESHOLD)
    with TemporaryDirectory() as folder:
        path = Path(folder) / "selected.f32"
        path.write_bytes(blob)
        checked = parity(path, info, examples, data, out)
    # Pin the decision for each stored input before joining any end results.
    picks, trace = {}, sha256()
    for e, index in zip(examples, selected.tolist(), strict=True):
        i = e.position[0]
        require(i not in picks and index in range(len(e.names)), "Bad forecast choice")
        picks[i] = index
        trace.update((encode([i, e.signature.hex(), e.normal, index]) + "\n").encode())
    return picks, trace.hexdigest(), checked


def evaluate(rows, examples, picks, overlaps):
    active = {e.position[0]: e for e in examples}
    require(
        set(active) == set(picks) == {i for i, r in enumerate(rows) if r.get("decision")},
        "Missing or extra forecast",
    )
    selections = {(rows[i]["seed"], rows[i]["seat"]): index for i, index in picks.items()}
    require(len(selections) == len(picks), "Repeated forecast world")
    select = lambda r: selections[(r["seed"], r["seat"])]
    fields = {}
    for board in BOARDS:
        eligible = [i for i in active if rows[i]["id"] == board]
        keys = [active[i].signature for i in eligible]
        splits = [overlaps.get(key, "new") for key in keys]
        distinct = set(keys)

        # A held-out check observation has had no role in fitting or
        # selection. Still report the stricter completely new subset.
        def subset(exclude):
            wanted = [i for i, s in zip(eligible, splits, strict=True) if s not in exclude]
            return {
                rival: stats([contrast(rows[i], select) for i in wanted if rows[i]["rival"] == rival])
                for rival in RIVALS
            }

        fields[board] = dict(
            menus=len(keys),
            distinct=len(distinct),
            overlap=dict(Counter(splits)),
            distinctOverlap=dict(Counter(overlaps.get(k, "new") for k in distinct)),
            unseenDuringSelection=subset({"fit", "tune"}),
            unseenInEntireStudy=subset(set(source.PARTS)),
        )
    return dict(effects=comparison(rows, select), menus=fields)


def report():
    stable()
    info, blob, net = released_selection()
    rows = restore()
    examples = inputs(rows)
    picks, trace, checked = choose(examples, info, blob, net)
    overlaps = common(examples, source.restore())
    return dict(
        source=checksum(DATA / "manifest.json"),
        selection=checksum(FIT / "selection.json"),
        sha256=info["sha256"],
        threshold=THRESHOLD,
        decisions=trace,
        parity=checked,
        **evaluate(rows, examples, picks, overlaps),
    )


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--archive", action="store_true")
    args = p.parse_args()
    result = report()
    archive_result(ROOT / "forecast.json", result, args.archive)
    print(json.dumps(result["menus"], indent=2))
