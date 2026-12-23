"""Reissue one legal General choice with the same observations and policies."""

import argparse
from hashlib import sha256
import gzip
from pathlib import Path
from random import Random
import sys
from statistics import mean

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from field_archive import PROOF, lines, save
from field_credit import SALT, NORTH, BELLS, PIN, RELEASED, collect, checksum, encode, read, outcome
from field_verify import get, unpack, require

ROOT = PROOF / "timing" / "repeat"
WEIGHTS = ROOT.parent / "decision-100.json.gz"
PINNED = "49c8aeb753d9cdc2ca73db8607b5e39d23c6da781d5599673425e21d3bf72f1c"
ARMS = ("natural", "wait", "cover", "space")
MAPS = (BELLS, SALT, NORTH)
RIVALS = ("command-rules", "neural-v2")
STEP = 128


def jobs():
    for i, board in enumerate(MAPS):
        for j, rival in enumerate(RIVALS):
            start = 59_000_000 + 1000 * (2 * i + j)
            for n in range(128 if not i else 64):
                for seat in range(2):
                    yield dict(id=board, seed=start + n, seat=seat, rival=rival, control=n == 0)


def verify(job, row, pin):
    require(
        row["weights"] == pin == PINNED and row["control"] is job["control"], "Changed policy or control"
    )
    games = row["games"]
    require(set(games) == set(ARMS), "Missing run")
    a = games["natural"]
    w = row["witness"]
    if w:
        t = w["tick"]
        require(
            t % 100 == 20
            and 0 < w["gap"] < t
            and w["gap"] % 100 == 0
            and w["arrivals"] >= 0
            and w["earlier"] == dict(tick=t - w["gap"], id="press", focus=w["focus"]),
            "Not a repeat",
        )
        require(
            all(len(w[k]) == 16 for k in ("prefix", "observed", "incoming", "next")),
            "Missing observation",
        )
        require(all(0 <= w[k] < len(w["options"]) for k in ("normal", "wait", "cover")), "Invalid menu")
        opts = w["options"]
        require(
            opts[w["normal"]] == ["press", w["focus"]]
            and opts[w["wait"]] == ["continue", -1]
            and opts[w["cover"]] == ["protect", w["focus"]],
            "Wrong alternative",
        )
    for mode, g in games.items():
        require(
            all(g[k] == v for k, v in job.items() if k != "control") and g["field"] == "original",
            "Changed fixture",
        )
        outcome(job, g["base"])
        require(
            g["decisions"] == sum(g["plans"].values())
            and g["repeats"] < g["decisions"]
            and g["decisions"] <= g["reviews"]
            and g["accepted"] >= len(g["at"] or []),
            "Bad count",
        )
        require(
            g["first"] == a["first"] and all(len(g[k]) == 16 for k in ("orders", "reply", "first")),
            "Bad opening",
        )
        if not w:
            require(
                g == a
                and g["at"] is None
                and g["repeats"] == 0
                and g["changes"] == []
                and g["diff"] is None,
                "Ineligible game changed",
            )
            continue
        require(
            g["repeats"] > 0 and isinstance(g["at"], list) and w["tick"] <= g["base"]["ticks"],
            "Missing trigger",
        )
        if mode == "natural":
            require(not g["changes"] and g["diff"] is None, "Natural policy changed")
            continue
        delta = g["diff"]
        require(
            set(delta) == {"orders", "motion", "people", "control", "reply", "later"}
            and all(
                v is None
                or t + int(k in ("reply", "later")) <= v <= min(a["base"]["ticks"], g["base"]["ticks"])
                for k, v in delta.items()
            ),
            "Effect before choice or past shared ending",
        )
        require(delta["motion"] is None or delta["motion"] % 5 == 0, "Motion sample")
        for k in ("orders", "reply", "later"):
            require(delta[k] is None or delta[k] % 100 == 20, "Off-review order")
        require(
            (g["at"] != a["at"]) == (delta["orders"] == t), "Accepted orders do not match the trigger"
        )
        require(
            len(g["changes"]) == (g["repeats"] if mode == "space" else 1)
            and g["changes"][0]
            == dict(tick=t, proposed=w["normal"], issued=w["cover" if mode == "cover" else "wait"]),
            "Wrong substitution",
        )
        last = t - 200
        for change in g["changes"]:
            require(
                change["tick"] % 100 == 20
                and last + 200 <= change["tick"] <= g["base"]["ticks"]
                and change["proposed"] != change["issued"],
                "Bad recurrence",
            )
            last = change["tick"]
    if w:
        require(games["space"]["at"] == games["wait"]["at"], "First skip changed")
        if games["space"]["repeats"] == 1:
            require(games["space"] == games["wait"], "One skip does not reproduce")


def collect_games(folder, n, limit):
    material = gzip.decompress(WEIGHTS.read_bytes())
    require(sha256(material).hexdigest() == PINNED, "Training export changed")
    policy = folder / "policy.json"
    save(policy, material)
    planned = list(jobs())
    if limit:
        planned = planned[:limit]
    collect(folder / "games", planned, policy, n, script="repeat/worker", check=verify)
    return list(read(folder / "games", planned, PINNED, verify))


def compare(rows, mode):
    old = [row["games"]["natural"] for row in rows]
    new = [row["games"][mode] for row in rows]
    effect = [b["base"]["score"] - a["base"]["score"] for a, b in zip(old, new)]
    n = sum(row["witness"] is not None for row in rows)

    def totals(games):
        return dict(
            wdl=[sum(g["base"]["score"] == s for g in games) for s in (1, 0.5, 0)],
            accepted=sum(g["accepted"] for g in games),
            losses=[sum(g["base"]["losses"][g["seat"] ^ seat] for g in games) for seat in [0, 1]],
            ticks=sum(g["base"]["ticks"] for g in games),
            presses=sum(g["plans"].get("press", 0) for g in games),
            repeats=sum(g["repeats"] for g in games),
        )

    return dict(
        n=len(rows),
        eligible=n,
        fresh=sum(bool(r["witness"] and r["witness"]["arrivals"]) for r in rows),
        better=sum(x > 0 for x in effect),
        worse=sum(x < 0 for x in effect),
        same=effect.count(0),
        delta=mean(effect) if effect else None,
        eligible_delta=sum(effect) / n if n else None,
        old=totals(old),
        new=totals(new),
        assigned=sum(a["at"] != b["at"] for a, b in zip(old, new)),
        events={
            k: sum(g["diff"] is not None and g["diff"][k] is not None for g in new)
            for k in ("orders", "motion", "people", "control", "reply", "later")
        },
        substitutions=sum(len(g["changes"]) for g in new),
    )


def interval(rows):
    # The two seats share the map and random seed. Draw one pair at a time.
    groups = []
    for rival in RIVALS:
        pool = [r["games"] for r in rows if r["games"]["natural"]["rival"] == rival]
        require(len(pool) == 256, "Partial stratum")
        values = []
        for i in range(0, len(pool), 2):
            a, b = pool[i : i + 2]
            require(
                a["natural"]["seed"] == b["natural"]["seed"]
                and [a["natural"]["seat"], b["natural"]["seat"]] == [0, 1],
                "Broken pair",
            )
            values.append(
                sum(g["wait"]["base"]["score"] - g["natural"]["base"]["score"] for g in [a, b])
            )
        groups.append(values)
    rng = Random(59001)
    samples = sorted(
        sum(sum(rng.choices(block, k=len(block))) for block in groups) / len(rows) for _ in range(10000)
    )
    return [samples[249], samples[9749]]


def summary(rows):
    expected = list(jobs())
    require(len(rows) == len(expected) == 1024, "Incomplete tournament")
    for row, job in zip(rows, expected):
        verify(job, row, PINNED)

    def select(**keys):
        return [r for r in rows if all(r["games"]["natural"][k] == v for k, v in keys.items())]

    primary = select(id=BELLS)

    def report(batch):
        return {mode: compare(batch, mode) for mode in ARMS[1:]}

    return dict(
        policy=PINNED,
        reference=PIN,
        starts=len(rows),
        endings=len(rows) * len(ARMS),
        duplicate=sum(r["control"] * len(ARMS) for r in rows),
        null=sum(r["control"] for r in rows),
        four_bells_wait_interval=interval(primary),
        boards={
            board: dict(
                total=report(select(id=board)),
                rivals={r: report(select(id=board, rival=r)) for r in RIVALS},
                seats=[report(select(id=board, seat=i)) for i in [0, 1]],
                blocks={r: [report(select(id=board, rival=r, seat=i)) for i in (0, 1)] for r in RIVALS},
            )
            for board in MAPS
        },
    )


def publish(folder):
    rows = list(read(folder / "games", list(jobs()), PINNED, verify))
    totals = summary(rows)
    parts = [
        lines(ROOT / f"games-{i // STEP:02d}.jsonl.gz", rows[i : i + STEP])
        for i in range(0, len(rows), STEP)
    ]
    save(ROOT / "index.json", (encode(dict(parts=parts, summary=totals)) + "\n").encode())


def recover():
    require(
        checksum(RELEASED) == PIN
        and sha256(gzip.decompress(WEIGHTS.read_bytes())).hexdigest() == PINNED,
        "Changed participant",
    )
    doc = get(ROOT / "index.json")
    parts = doc["parts"]
    require(
        [p["file"] for p in parts] == [f"games-{i:02d}.jsonl.gz" for i in range(8)]
        and all(p["rows"] == STEP for p in parts),
        "Wrong partition",
    )
    rows = unpack(ROOT, parts)
    require(doc["summary"] == summary(rows), "Totals changed")
    return doc["summary"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--run", type=Path)
    mode.add_argument("--archive", type=Path)
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()
    if args.run:
        print("Verified", len(collect_games(args.run, args.workers, None)), "starts")
    else:
        if args.archive:
            publish(args.archive)
        totals = recover()
        print(
            "Verified",
            totals["endings"],
            "endings with",
            totals["duplicate"],
            "duplicates and",
            totals["null"],
            "null repeats",
        )
        print("Four Bells, wait once", totals["boards"][BELLS]["total"]["wait"])
        print("Paired interval", totals["four_bells_wait_interval"])
