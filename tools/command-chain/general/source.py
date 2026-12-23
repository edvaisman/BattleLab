"""Play the fixed schedule and authenticate each ordinary trajectory and alternative."""

import argparse
from base64 import b64decode
from collections import Counter
from pathlib import Path
import re

from field_archive import PROOF, lines, save
from field_credit import PIN, RELEASED, checksum, collect, encode, outcome
from field_verify import get, require, unpack
from missions.collect import MAPS, RIVALS, TRANSFER

ROOT = PROOF / "general"
STATE, ACTION = 80, 112
HISTORY = STATE + ACTION
ORDINAL = (2, 3, 4, 6, 9, 13)
SPLITS = {"train": (0, 384), "tune": (384, 448), "sealed": (448, 512)}


def schedule(stage="collection"):
    if stage == "transfer":
        for k, (board, rival, n) in enumerate(TRANSFER):
            for i in range(n):
                for seat in (0, 1):
                    yield dict(
                        id=board,
                        seed=61_200_000 + k * 1000 + i,
                        rival=rival,
                        seat=seat,
                        ordinal=ORDINAL[i % 6],
                    )
        return
    start, count = {"collection": (61_000_000, 512), "primary": (61_100_000, 64)}[stage]
    for i in range(count):
        for b, board in enumerate(MAPS):
            for j, rival in enumerate(RIVALS):
                for seat in (0, 1):
                    yield dict(
                        id=board,
                        seed=start + b * 10_000 + j * 1000 + i,
                        rival=rival,
                        seat=seat,
                        ordinal=ORDINAL[i % 6],
                    )


def check_label(values, tick, end, n):
    require(len(values) == 6 and all(type(x) is int and x >= 0 for x in values), "Bad execution target")
    elapsed, assigned, arrived, inside, loss, replies = values
    require(
        elapsed == min(400, end - tick + 1)
        and elapsed > 0
        and arrived <= assigned <= n
        and inside <= n * elapsed
        and loss <= n
        and replies <= (elapsed - 1) // 100,
        "Wrong measurement window",
    )


def signature(v):
    return isinstance(v, str) and re.fullmatch("[0-9a-f]{16}", v)


def check(job, row, pin):
    require(pin == PIN == row["weights"] and all(row[k] == v for k, v in job.items()), "Fixture changed")
    n = row["army"][job["seat"]]
    require(
        n > 0 and len(row["army"]) == 2 and len(row["logs"]) == 2 and all(map(signature, row["logs"])),
        "Missing army",
    )
    base = row["base"]
    outcome(job, base)
    last = 0
    votes = row["history"]
    require(isinstance(votes, list), "History")
    for tick, raw, *labels in votes:
        require(
            tick % 100 == 20
            and last < tick <= base["ticks"]
            and len(b64decode(raw, validate=True)) == HISTORY,
            "Timing or width",
        )
        check_label(labels, tick, base["ticks"], n)
        last = tick
    d = row["decision"]
    index = job["ordinal"] - 1
    if len(votes) <= index:
        require(d is None, "Invented decision")
        return
    require(d and signature(d["prefix"]) and signature(d["observation"]), "Missing receipt")
    m = len(d["branches"])
    require(m >= 2 and len(d["labels"]) == m and 0 <= d["normal"] < m, "Incomplete option set")
    t = d["tick"]
    menu = b64decode(d["menu"], validate=True)
    s = d["normal"] * ACTION
    require(
        t == votes[index][0]
        and len(menu) == ACTION * m
        and menu[s : s + ACTION] == b64decode(votes[index][1])[STATE:],
        "Wrong review or natural action",
    )
    natural = d["branches"][d["normal"]]
    require(
        natural["ending"] == base
        and natural["window"] == votes[index][2:]
        and natural["ours"] is None
        and natural["rival"] is None,
        "Natural continuation mismatch",
    )
    for name, p in zip(d["labels"], d["branches"], strict=True):
        require(signature(p["first"]) and isinstance(name, str) and "/" in name, "Missing label")
        outcome(job, p["ending"])
        end = p["ending"]["ticks"]
        require(end >= t, "Early ending")
        check_label(p["window"], t, end, n)
        for field, low in [("ours", t), ("rival", t + 100)]:
            q = p[field]
            require(q is None or q % 100 == 20 and low <= q <= min(end, base["ticks"]), "Order history")
        require((p["ours"] == t) == (natural["first"] != p["first"]), "Initial work")


def verify_pairs(data):
    require(len(data) % 2 == 0, "One seat missing")
    for i in range(0, len(data), 2):
        a, b = data[i : i + 2]
        require(
            (a["id"], a["seed"], a["rival"], a["ordinal"])
            == (b["id"], b["seed"], b["rival"], b["ordinal"])
            and [a["seat"], b["seat"]] == [0, 1],
            "Unmatched seats",
        )
        if a["rival"] == "neural-v2":
            require(
                a["base"]["digest"] == b["base"]["digest"]
                and a["base"]["score"] + b["base"]["score"] == 1
                and a["logs"] == b["logs"],
                "Neural mirror changed",
            )


def counts(rows):
    return dict(
        starts=len(rows),
        eligible=sum(bool(r["decision"]) for r in rows),
        votes=sum(len(x["history"]) for x in rows),
        full_branches=sum(len(x["decision"]["branches"]) for x in rows if x["decision"]),
        no_orders=sum(v[3] == 0 for x in rows for v in x["history"]),
        arm_sizes=dict(Counter(str(len(x["decision"]["labels"])) for x in rows if x["decision"])),
    )


def drive(folder, workers):
    require(checksum(RELEASED) == PIN, "Released weights")
    jobs = list(schedule())
    collect(folder, jobs, RELEASED, workers, script="general/worker", check=check)
    for i in range(0, len(jobs), 24):
        block = []
        for j in range(i, i + 24):
            row = get(folder / f"{j:05d}.json")
            check(jobs[j], row, PIN)
            block.append(row)
        verify_pairs(block)
    print("All trajectory checks passed", len(jobs))


def archive(folder):
    root = ROOT / "source"
    planned = list(schedule())
    for name, (a, b) in SPLITS.items():
        summary = []
        for i in range(a * 24, b * 24, 96):
            block = []
            for j in range(i, i + 96):
                row = get(folder / f"{j:05d}.json")
                check(planned[j], row, PIN)
                block.append(row)
            verify_pairs(block)
            p = root / f"{name}-{i // 96:03d}.jsonl.gz"
            part = lines(p, block)
            require(p.stat().st_size < 790000, "Split large ledger")
            summary.append(part)
        index = dict(pin=PIN, parts=summary)
        save(root / f"{name}.json", (encode(index) + "\n").encode())
        rows = load(name)
        if name != "sealed":
            print(name, counts(rows))
        else:
            print("Integrity checked sealed starts", len(rows))


def load(name):
    root = ROOT / "source"
    doc = get(root / f"{name}.json")
    a, b = SPLITS[name]
    require(checksum(RELEASED) == PIN == doc["pin"], "Changed reference")
    require(
        [x["file"] for x in doc["parts"]] == [f"{name}-{i:03d}.jsonl.gz" for i in range(a // 4, b // 4)],
        "Parts",
    )
    rows = unpack(root, doc["parts"])
    for job, row in zip(list(schedule())[24 * a : 24 * b], rows, strict=True):
        check(job, row, PIN)
    verify_pairs(rows)
    return rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--run", type=Path)
    group.add_argument("--archive", type=Path)
    ap.add_argument("--workers", type=int, default=3)
    args = ap.parse_args()
    if args.run:
        drive(args.run, args.workers)
    elif args.archive:
        archive(args.archive)
    else:
        for subset in SPLITS:
            print(subset, counts(load(subset)))
