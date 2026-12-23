"""Locked native teams and common-General controls. Never use these worlds for learning."""

from argparse import ArgumentParser
import json
from pathlib import Path

from field_credit import FIELD, PIN, RELEASED, checksum, collect, outcome, read
from field_archive import lines, save
from field_verify import unpack
from .design import PATH, SEEDS, TEAMS, WIDTH, config, require, packed
from .models import MANIFEST, code, material, pairs, verify

CORE = [
    (board, rival, 60)
    for board in ("neon_north_market_peer_40v40", "neon_salt_plain_standard", "neon_four_bells_standard")
    for rival in ("command-rules", "neural-v2")
]
TRANSFER = [
    ("neon_four_bells_mirrored", "command-rules", 24),
    ("neon_long_orchard_wooded", "command-rules", 24),
    ("v3_contested_ridge", "daring-v1", 4),
    ("v4_wooded_valley", "balanced-v1", 4),
    ("v3_mixed_crossing", "disciplined-v1", 4),
]
EVIDENCE = PATH / "matches"
RELEASE = (-1, "released")
ALL = (RELEASE, *pairs())


def participant(k, arm):
    require((k, arm) in ALL, "Ineligible team")
    if arm == "released":
        return arm, arm
    return code(k, arm), config(k, arm)["size"]


def jobs(k, arm):
    _, size = participant(k, arm)

    def block(context, origin, common):
        for m, (board, rival, n) in enumerate(context):
            for i in range(n):
                for seat in (0, 1):
                    yield dict(
                        id=board,
                        rival=rival,
                        seat=seat,
                        seed=origin + 1000 * m + i,
                        block=k,
                        team=arm,
                        size=size,
                        commonGeneral=common,
                    )

    yield from block(CORE, 63000000, False)
    if arm in WIDTH:
        yield from block(CORE, 63000000, True)
    yield from block(TRANSFER[:2] if arm == "interval" else TRANSFER, 64000000, False)


def check(job, row, pin):
    require(
        all(row[k] == v for k, v in job.items())
        and row["weights"] == pin
        and row["general"] == (PIN if job["commonGeneral"] else pin)
        and (job["team"] == "released") == (pin == PIN),
        "Wrong team or fixture",
    )
    require(
        row["field"] == ("profiles-v8" if job["id"] in FIELD else "original")
        and not row.get("common")
        and row["duplicate"] is (job["seed"] % 1000 == 0),
        "Rules or duplicate check",
    )
    outcome(job, row["base"])
    require(
        all(len(row[k]) == 16 for k in ("orders", "reply", "first"))
        and all(
            isinstance(row[k], int) and row[k] >= 0
            for k in ("reviews", "reserve", "transfers", "accepted", "opponentOrders")
        )
        and row["reviews"] > 0
        and row["transfers"] + row["reserve"] <= row["accepted"],
        "Order audit",
    )
    require(
        all(len(row[k]) == 2 for k in ("micros", "votes", "repeat"))
        and len(row["base"]["losses"]) == 2
        and min(row["base"]["losses"]) >= 0,
        "Misaligned measurements",
    )
    for i, key in enumerate(["plans", "tactics"]):
        n = row["votes"][i]
        require(
            n == sum(row[key].values())
            and all(x >= 0 for x in row[key].values())
            and 0 <= row["repeat"][i] <= max(0, n - 1)
            and row["micros"][i] >= 0,
            "Vote tally",
        )
    require(
        sum(row["votes"]) > 0 and sum(row["byDuty"].values()) == row["votes"][1],
        "Missing non-trivial decisions",
    )


def manifest(expected):
    require(len(expected) == 64 and checksum(MANIFEST) == expected, "Require prespecified team index")
    index = verify()
    require(len(index) == len(SEEDS) * len(TEAMS), "Missing fits")
    return index


def play(root, expected, workers, teams):
    index = manifest(expected)
    for k, arm in ALL:
        name, size = participant(k, arm)
        if teams and name not in teams:
            continue
        path = RELEASED
        if arm != "released":
            path = root / "inference" / (name + ".json")
            save(path, material(name, index[name]))
        print("Evaluating", name, flush=True)
        collect(
            root / "games" / name,
            list(jobs(k, arm)),
            path,
            workers,
            "scale_study/worker",
            check,
            (size,),
        )


def archive(root, expected):
    index = manifest(expected)
    pieces = {}
    for k, arm in ALL:
        name, _ = participant(k, arm)
        pin = PIN if arm == "released" else index[name]["sha256"]
        rows = list(read(root / "games" / name, list(jobs(k, arm)), pin, check))
        pieces[name] = [
            lines(EVIDENCE / f"{name}-{i // 720}.jsonl.gz", rows[i : i + 720])
            for i in range(0, len(rows), 720)
        ]
    save(EVIDENCE / "files.json", packed(dict(teams=expected, matches=pieces)) + b"\n")


def recover():
    files = json.loads((EVIDENCE / "files.json").read_bytes())
    index = manifest(files["teams"])
    require(set(files["matches"]) == {participant(*p)[0] for p in ALL}, "Wrong scorecards")
    data = {}
    for k, arm in ALL:
        name, _ = participant(k, arm)
        pin = PIN if arm == "released" else index[name]["sha256"]
        parts = files["matches"][name]
        plan = list(jobs(k, arm))
        require(
            [r["file"] for r in parts]
            == [f"{name}-{n // 720}.jsonl.gz" for n in range(0, len(plan), 720)]
            and all(r["rows"] == min(720, len(plan) - 720 * j) for j, r in enumerate(parts)),
            "Match files changed",
        )
        rows = unpack(EVIDENCE, parts)
        for job, r in zip(plan, rows, strict=True):
            check(job, r, pin)
        data[k, arm] = rows
    require(sum(len(v) for v in data.values()) == 28320, "Missing games")
    return data


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--run", type=Path)
    mode.add_argument("--archive", type=Path)
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--teams", nargs="+", choices=[participant(*p)[0] for p in ALL])
    parser.add_argument("--pin")
    opt = parser.parse_args()
    if opt.run or opt.archive:
        require(opt.pin, "Supply the published SHA-256 of teams/index.json")
    if opt.run:
        play(opt.run, opt.pin, opt.workers, opt.teams)
    else:
        if opt.archive:
            archive(opt.archive, opt.pin)
        evidence = recover()
        print(
            sum(len(r) for r in evidence.values()),
            "endings and",
            sum(x["duplicate"] for r in evidence.values() for x in r),
            "duplicate checks",
        )
