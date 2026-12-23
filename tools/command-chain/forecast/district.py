"""Post-test attribution. Freeze after the first change on all 96 Market District starts."""

from argparse import ArgumentParser
from collections import Counter
from functools import partial
from pathlib import Path
from random import Random
from statistics import mean

from field_archive import lines, save
from field_compare import seal, paired
from field_credit import PIN, RELEASED, checksum, collect, read
from field_verify import require, unpack, get
from .source import DEST
from .play import jobs, controls, validate, stats

FIELD = "v3_district"
SRC = DEST / "transfer"
OUT = DEST / "district"


def schedule():
    tasks = [job for job in jobs("transfer") if job["id"] == FIELD]
    require(len(tasks) == 96 and all(t["rival"] == "fair" for t in tasks), "Wrong diagnostic set")
    return tasks


def repeat(folder, workers):
    from .score import unpack as frozen

    lock, raw = frozen()
    pin = lock["sha256"]
    path = folder / "selected.f32"
    save(path, raw)
    tasks = schedule()
    check = partial(validate, player="once")
    root = folder / "once"
    collect(root, tasks, path, workers, "forecast/worker", check, ("once",))
    rows = list(read(root, tasks, pin, check))
    seal(OUT / "once.json", [lines(OUT / "once.jsonl.gz", rows)])


def contrast(left, right):
    score, effects = paired(left, right)
    rng = Random(53032)
    samples = sorted(sum(rng.choices(effects, k=len(effects))) / len(effects) for _ in range(10000))
    return dict(
        **score,
        ci95=[samples[249], samples[9749]],
        deltaCasualties=sum(
            b["base"]["losses"][b["seat"]] - a["base"]["losses"][a["seat"]]
            for a, b in zip(left, right, strict=True)
        ),
        deltaControlSeconds=mean(
            (b["base"]["margin"] - a["base"]["margin"]) / 20 for a, b in zip(left, right, strict=True)
        ),
    )


def report():
    require(checksum(RELEASED) == PIN, "Changed base")
    pin = get(DEST / "checkpoint.json")["sha256"]
    tasks = schedule()
    groups = {}
    for mode in ("released", "once", "learn"):
        root = OUT if mode == "once" else SRC
        group = [r for r in unpack(root, get(root / (mode + ".json"))) if r["id"] == FIELD]
        for job, r in zip(tasks, group, strict=True):
            validate(job, r, pin, mode)
        groups[mode] = group
    controls(groups)
    a, b, c = groups.values()
    changes = [r["forecast"]["interventions"] for r in c]
    require(all(q for q in changes), "Different treatment coverage")
    detail = []
    for base, early, repeated, seq in zip(a, b, c, changes, strict=True):
        outcomes = [r["base"]["score"] for r in (base, early, repeated)]
        if len(set(outcomes)) > 1:
            detail.append(
                dict(
                    seed=base["seed"],
                    seat=base["seat"],
                    outcomes=outcomes,
                    losses=[r["base"]["losses"][r["seat"]] for r in (base, early, repeated)],
                    orders=[[d["tick"], d["slot"], d["before"], d["after"]] for d in seq],
                )
            )
    return dict(
        sources=[checksum(SRC / "result.json"), checksum(OUT / "once.json")],
        teams={k: stats(v) for k, v in groups.items()},
        first=contrast(a, b),
        additional=contrast(b, c),
        total=contrast(a, c),
        interventions=dict(Counter(str(len(seq)) for seq in changes)),
        firstOrder=dict(
            Counter(
                f"{q[0]['tick']} {q[0]['duty']} {q[0]['before']} to {q[0]['after']}" for q in changes
            )
        ),
        changes=detail,
    )


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path)
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()
    if args.run:
        repeat(args.run, args.workers)
    summary = report()
    if args.run:
        seal(OUT / "result.json", summary)
    require(get(OUT / "result.json") == summary, "Diagnostic changed")
    for key in ("first", "additional", "total"):
        print(key, summary[key])
