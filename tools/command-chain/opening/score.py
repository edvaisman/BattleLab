"""Paired statistics on the first disputed commander order. See opening/plan.md."""

from __future__ import annotations

from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from random import Random
from statistics import mean
from typing import Callable

from field_archive import lines, save
from field_credit import PIN, RELEASED, checksum, encode
from field_verify import get, require, unpack
from missions.source import signature
from .collect import ROOT, BOARDS, RIVALS, SIZE, load, schedule, verify

Choice = Callable[[dict], int]
DATA = ROOT / "data"


def pack(folder):
    groups, total = [], sha256()
    rows = load(folder)
    for i in range(0, len(rows), 96):
        block = rows[i : i + 96]
        for r in block:
            total.update((encode(r) + "\n").encode())
        groups.append(lines(DATA / f"rows-{i // 96:02d}.jsonl.gz", block))
    save(
        DATA / "manifest.json",
        (json.dumps(dict(source=PIN, rows=total.hexdigest(), parts=groups), indent=2) + "\n").encode(),
    )


def restore():
    manifest = get(DATA / "manifest.json")
    require(manifest["source"] == checksum(RELEASED) == PIN, "Team was changed")
    rows = list(unpack(DATA, manifest["parts"]))
    digest = sha256()
    for j, r in zip(schedule(), rows, strict=True):
        verify(j, r)
        digest.update((encode(r) + "\n").encode())
    require(digest.hexdigest() == manifest["rows"], "Wrong ledger")
    return rows


def contrast(r, choose):
    d = r.get("decision")
    base = r["base"]
    original = candidate = None
    if d:
        index = choose(r)
        require(type(index) is int and 0 <= index < len(r["branches"]), "Not an offered choice")
        original = r["branches"][d["selected"]]
        candidate = r["branches"][index]
    end = candidate if d else base
    seat = r["seat"]
    different = bool(d and original["work"] != candidate["work"])
    return dict(
        seed=r["seed"],
        seat=seat,
        base=base["score"],
        score=end["score"],
        delta=end["score"] - base["score"],
        deltaMargin=end["margin"] - base["margin"],
        deltaInside=end["inside"] - base["inside"],
        deltaLoss=end["losses"][seat] - base["losses"][seat],
        deltaWithdrawn=end["withdrawn"][seat] - base["withdrawn"][seat],
        changedVote=bool(d and index != d["selected"]),
        changedWork=different,
        changedEarlyMotion=end["earlyMotion"] != base["earlyMotion"],
        changedTrajectory=end["movement"] != base["movement"],
    )


def wdl(values):
    return [values.count(n) for n in (1, 0.5, 0)]


def stats(p):
    return dict(
        n=len(p),
        learned=wdl([x["base"] for x in p]),
        alternative=wdl([x["score"] for x in p]),
        better=sum(x["delta"] > 0 for x in p),
        worse=sum(x["delta"] < 0 for x in p),
        same=sum(x["delta"] == 0 for x in p),
        **{
            k: sum(x[k] for x in p)
            for k in ("changedVote", "changedWork", "changedEarlyMotion", "changedTrajectory")
        },
        **{
            k: round(mean(x[k] for x in p), 7) if p else None
            for k in ("delta", "deltaMargin", "deltaInside", "deltaLoss", "deltaWithdrawn")
        },
    )


def pairs(arms, n):
    require(len(arms) == 2 * n and len(set(v["seed"] for v in arms)) == n, "Missing seed pairs")
    out = []
    for i in range(n):
        a, b = arms[2 * i : 2 * i + 2]
        require(a["seed"] == b["seed"] and (a["seat"], b["seat"]) == (0, 1), "Mixed seeds or seats")
        out.append((a["delta"] + b["delta"]) / 2)
    return out


def interval(values):
    a = sorted(values)
    return [a[249], a[9749]]


def comparison(rows, choose: Choice, size=SIZE):
    groups = {}
    for k, opponent in enumerate(RIVALS):
        random = Random(55001 + k)
        sides, fields = [], {}
        for field in BOARDS:
            effects = [contrast(r, choose) for r in rows if r["rival"] == opponent and r["id"] == field]
            sides.append(pairs(effects, size))
            fields[field] = dict(**stats(effects), bySeat=[stats(effects[s::2]) for s in (0, 1)])
        boot = [[sum(random.choices(side, k=size)) / size for side in sides] for i in range(10_000)]
        for j, field in enumerate(BOARDS):
            fields[field]["interval95"] = interval([p[j] for p in boot])
        groups[opponent] = dict(
            fields=fields,
            difference=mean(sides[0]) - mean(sides[1]),
            interval95=interval([a - b for a, b in boot]),
        )
    return groups


def menus(rows):
    eligible = [r for r in rows if r.get("decision")]
    seen = Counter()
    cases = {}
    decisions = [r["decision"] for r in eligible]
    for r in eligible:
        d = r["decision"]
        seen[signature(d["features"])] += 1
        for i, arm in enumerate(r["branches"]):
            key = (
                d["duty"],
                d["names"][d["selected"]],
                d["names"][d["rule"]],
                len(d["members"]),
                arm["name"],
            )
            effects, methods = cases.setdefault(key, ([], Counter()))
            effects.append(contrast(r, lambda row: i))
            methods.update(x.get("method", x["task"]) for x in arm["work"])
    return dict(
        starts=len(rows),
        disagreements=len(decisions),
        uniqueObservations=len(seen),
        mostFrequent=max(seen.values(), default=0),
        menus=sum(len(d["names"]) for d in decisions),
        uniqueWorkSets=len({encode(a["work"]) for r in eligible for a in r["branches"]}),
        firstReview=dict(Counter(str(d["tick"]) for d in decisions)),
        slots=dict(Counter(str(d["slot"]) for d in decisions)),
        options=[
            dict(
                duty=k[0],
                normal=k[1],
                rule=k[2],
                members=k[3],
                alternative=k[4],
                outcomes=stats(v),
                methods=dict(methods),
            )
            for k, (v, methods) in sorted(cases.items())
        ],
    )


def report(rows):
    require(len(rows) == SIZE * 2 * len(BOARDS) * len(RIVALS), "Incomplete schedule")
    require(sum(r["stockControl"] for r in rows) == 24, "Missing stock controls")
    for a, b in zip(rows[::2], rows[1::2], strict=True):
        require(a["id"] == b["id"] and a["seed"] == b["seed"] and a["rival"] == b["rival"], "Pairing")
        if a["rival"] == "neural-v2":
            require(
                a["base"]["digest"] == b["base"]["digest"]
                and a["base"]["orders"] == b["base"]["orders"]
                and a["base"]["score"] + b["base"]["score"] == 1,
                "Two views of a mirror disagree",
            )
    choose = lambda r: r["decision"]["rule"]
    examples = []
    for m in BOARDS:
        for direction in [1, -1]:
            for row in rows:
                if row["id"] != m or row["rival"] != "fair":
                    continue
                x = contrast(row, choose)
                if direction * x["delta"] > 0:
                    d = row["decision"]
                    examples.append(
                        dict(
                            field=m,
                            tick=d["tick"],
                            before=d["names"][d["selected"]],
                            after=d["names"][d["rule"]],
                            **x,
                        )
                    )
                    break
    return dict(
        source=checksum(DATA / "manifest.json"),
        effects=comparison(rows, choose),
        menus={b: menus([r for r in rows if r["id"] == b]) for b in BOARDS},
        examples=examples,
    )


def archive_result(file, data, write):
    if write:
        save(file, (json.dumps(data, sort_keys=True, indent=2) + "\n").encode())
    require(get(file) == data, "Report changed")


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--archive", type=Path)
    args = p.parse_args()
    if args.archive:
        pack(args.archive)
    results = report(restore())
    archive_result(ROOT / "report.json", results, bool(args.archive))
    print(json.dumps(results["effects"]["fair"], indent=2))
