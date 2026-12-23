"""Replay the submitted field games and complete the remaining legal branches."""

from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
import json
from hashlib import sha256
from pathlib import Path
from subprocess import Popen, PIPE
from time import monotonic


ROOT = Path("benchmarks/v3/titan-trial/neon-field")
PINS = dict(
    ridge_transfers="a2154b710896c991d874263aa894fafff5b4e192d7e3a182e3244293f01354ef",
    valley_transfers="b0ee73aa4a79cf5016639aa7a21cfd4d847a4f97714d77b6ea6dbafa85e59762",
    small_maps_commanders="15230f2790a897a883351c07c73196bd99ad07a13ebf1f52097a080c060a80e9",
)
SMALL = ("neon_north_market_peer_40v40", "neon_salt_plain_standard")
LARGE = ("v3_contested_ridge", "v4_wooded_valley")
RIVALS = ("balanced-v1", "daring-v1")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def schedule():
    for board in SMALL:
        for seed in range(19_020_000, 19_020_008):
            for side in (0, 1):
                yield dict(map=board, seed=seed, seat=side)
    for i in range(4):
        for board, start in zip(LARGE, (19_000_000, 19_010_000)):
            for side in (0, 1):
                for rival in RIVALS:
                    yield dict(map=board, seed=start + i, seat=side, rival=rival)


def key(row):
    return row["map"], row["seed"], row["seat"], row.get("rival")


def source():
    refs = {}
    for label, digest in PINS.items():
        data = (ROOT / (label + ".jsonl")).read_bytes()
        require(sha256(data).hexdigest() == digest, "Reported examples changed")
        for line in data.splitlines():
            r = json.loads(line)
            if r.get("eligible") is False:
                # An old checkpoint uses deltaControlTicks for the absent contrast.
                delta = r.pop("deltaControlTicks")
                require(delta == 0, "Missing comparison")
                r["deltaControlMargin"] = delta
            require(key(r) not in refs, "Repeated fixture")
            refs[key(r)] = r
    require(
        len(refs) == 41 and set(refs) <= {key(row) for row in schedule()}, "Reference outside schedule"
    )
    return refs


def ending(side, row, initial):
    require(
        row["winner"] in (0, 1, 2)
        and row["reason"]
        and row["endTick"] >= 20
        and row["seatWon"] == (0.5 if row["winner"] == 2 else int(row["winner"] == side))
        and len(row["finalDigest"]) == 16
        and len(row["controlTicks"]) == 2,
        "Missing or invalid ending",
    )
    for arm in ("seat", "opp"):
        require(
            row[arm + "Initial"] == initial == row[arm + "Casualties"] + row[arm + "Alive"]
            and 0 <= row[arm + "Alive"] <= initial,
            "Wrong strength",
        )


def receipt(branch, ticks):
    require(
        branch["length"] == ticks
        and len(branch["body"]) == 16
        and len(branch["orders"]) == 2
        and all(len(v) == 16 for v in branch["orders"]),
        "Invalid history length or signature",
    )


def difference(d, tick, stop):
    require(
        set(d) == {"own", "reply", "move", "points", "troops"}
        and all(v is None or tick <= v <= stop for v in d.values())
        and (d["move"] is None or d["move"] % 5 == 0)
        and (d["reply"] is None or (d["reply"] > tick and d["reply"] % 100 == 20)),
        "Wrong time or premature response",
    )


def match_stock(stock, branch):
    require(
        len(stock["digest"]) == 16 and {k: v for k, v in stock.items() if k != "digest"} == branch,
        "Different outcomes under original routing",
    )


def validate(job, data, refs):
    r = data["submitted"]
    entry = key(job)
    require(key(r) == entry, "Wrong trial")
    if entry in refs:
        original = refs[entry]
        # Six partial records explicitly say null for ownAlive. Compare
        # every supplied value. Preserve the new count in the local ledger.
        if original.get("choice") and original["choice"]["ownAlive"] is None:
            require(0 <= r["choice"]["ownAlive"] <= r["choice"]["ownInitial"], "Missing count")
            expected = {
                **original,
                "choice": {**original["choice"], "ownAlive": r["choice"]["ownAlive"]},
            }
        else:
            expected = original
        differences = {k: (v, expected.get(k)) for k, v in r.items() if v != expected.get(k)}
        require(r == expected, f"Replay mismatch {entry} {differences}")
    side = job["seat"]
    if job["map"] in SMALL:
        for m in (r["learned"], r["scripted"], data["single"]["result"]):
            ending(side, m, 40)
            require(
                sum(m["tacticsHist"].values()) == m["commanderChoices"]
                and m["reviews"] == 1 + (m["endTick"] - 20) // 100,
                "Wrong decisions",
            )
        for path, k in [("original", "learned"), ("scripted", "scripted"), ("single", None)]:
            receipt(data[path], (r[k] if k else data[path]["result"])["endTick"])
        match_stock(data["stock"], data["original"])
        first = data["first"]
        chosen = r["learned"]["firstDivergence"]
        require(
            chosen == first.get("choice") and not r["scripted"]["firstDivergence"], "No common decision"
        )
        if chosen is not None:
            receipt(first["prefix"], chosen["tick"] - 1)
            end = min(r["learned"]["endTick"], data["single"]["result"]["endTick"])
            difference(first["once"], chosen["tick"], end)
            require(
                chosen["tick"] == first["once"]["own"] == first["prefix"]["length"] + 1
                and len(first["input"]) == 16
                and chosen["learnedTactic"] != chosen["scriptedTactic"],
                "Different first divergence",
            )
        else:
            match_stock(data["stock"], {k: v for k, v in data["single"].items() if k != "result"})
        return
    other = r["noTransfer"]
    ending(side, other, 1500)
    receipt(data["no"], other["endTick"])
    require(
        r["field"] == "profiles-v8"
        and other["branch"] == ("no-transfer" if r["eligible"] else "normal"),
        "Wrong version or arm",
    )
    if not r["eligible"]:
        require(
            r["transfer"] is None
            and r["choice"] is None
            and other["branch"] == "normal"
            and not r["winnerReversal"]
            and r["deltaSeatWon"] == 0,
            "Invalid no-choice case",
        )
        match_stock(data["stock"], data["no"])
        return
    a, c = r["transfer"], r["choice"]
    ending(side, a, 1500)
    match_stock(data["stock"], data["yes"] if r["normalChoseTransfer"] else data["no"])
    tick = c["tick"]
    receipt(data["yes"], a["endTick"])
    receipt(data["before"], tick - 1)
    difference(data["first"], tick, min(a["endTick"], other["endTick"]))
    require(
        c["normalIsTransfer"] == r["normalChoseTransfer"]
        and a["branch"] == "transfer"
        and 0 <= c["ownAlive"] <= c["ownInitial"] <= 1500
        and c["normalScore"] == max(c["transferScore"], c["noTransferScore"]),
        "Invalid natural choice",
    )
    for branch in (a, other):
        require(
            [branch["seatControlTicks"], branch["oppControlTicks"]]
            == [branch["controlTicks"][side], branch["controlTicks"][1 - side]],
            "Incorrect seat",
        )
    require(
        tick == data["before"]["length"] + 1 == data["first"]["own"]
        and tick > 20
        and tick % 100 == 20
        and c["transferIndex"] != c["noTransferIndex"]
        and c["normalIndex"] == c["transferIndex" if r["normalChoseTransfer"] else "noTransferIndex"]
        and 0 < c["menuTransferCount"] < c["menuSize"]
        and len(data["input"]) == 16
        and data["transferWork"][1 - side] == data["otherWork"][1 - side],
        "Wrong intervention or rival changed early",
    )
    require(
        r["deltaSeatWon"] == a["seatWon"] - other["seatWon"]
        and r["winnerReversal"] == (a["winner"] != other["winner"])
        and r["deltaControlMargin"]
        == (a["seatControlTicks"] - a["oppControlTicks"])
        - (other["seatControlTicks"] - other["oppControlTicks"]),
        "Wrong paired result",
    )
    require(
        r["deltaSeatCasualties"] == a["seatCasualties"] - other["seatCasualties"]
        and r["deltaOppCasualties"] == a["oppCasualties"] - other["oppCasualties"]
        and r["reversalDirection"]
        == (
            "transfer_helps"
            if r["deltaSeatWon"] > 0
            else "transfer_hurts"
            if r["deltaSeatWon"] < 0
            else "none"
        ),
        "Wrong strength or outcome",
    )
    for story in ("transferWork", "otherWork"):
        require(len(data[story]) == 2, "Missing matching work")
        for army in data[story]:
            require(
                all(o["tick"] == tick and o["unit"] != o["partner"] for o in army)
                and len(army) == len({o["unit"] for o in army}),
                "Invalid assignments",
            )
    moves = [m for m in c["transferMoves"] if m["from"] >= 0]
    require(len(moves) == len(data["arrivals"]) > 0, "Not an active transfer")
    for move, trace in zip(moves, data["arrivals"], strict=True):
        order = [a for a in data["transferWork"][side] if a["unit"] == move["unit"]]
        require(
            len(order) == 1
            and order[0]["method"] == trace["assignment"]
            and order[0]["post"] == trace["post"],
            "Transferred unit did not receive the expected work",
        )
        require(
            move["from"] == trace["from"]
            and move["to"] == trace["to"]
            and move["from"] != move["to"]
            and trace["tick"] == tick <= trace["end"] <= a["endTick"]
            and (not trace.get("arrived") or tick + 20 <= trace["arrived"] <= trace["end"]),
            "Inconsistent transfer history",
        )


def collect(folder, workers, include, shard=None):
    require(1 <= workers <= 8, "Expected 1 to 8 processes")
    folder.mkdir(exist_ok=True, parents=True)
    refs = source()
    selected = [
        (i, j)
        for i, j in enumerate(schedule())
        if (include == "all" or (include == "small") == (j["map"] in SMALL))
        and (shard is None or i % 2 == shard)
    ]
    start = monotonic()

    def work(worker):
        with Popen(
            ["node", "--import", "tsx", "tools/titan-trial/neon-field/worker.ts"],
            stdin=PIPE,
            stdout=PIPE,
            text=True,
        ) as process:
            try:
                for i, j in selected[worker::workers]:
                    f = folder / f"{i:02d}.json"
                    if f.exists():
                        validate(j, json.loads(f.read_bytes()), refs)
                        continue
                    process.stdin.write(json.dumps(j) + "\n")
                    process.stdin.flush()
                    line = process.stdout.readline()
                    require(line, "Runner failed on " + str(j))
                    result = json.loads(line)
                    pending = f.with_suffix(".pending")
                    pending.write_text(line)
                    validate(j, result, refs)
                    pending.replace(f)
                    print(
                        i,
                        key(j),
                        "exact" if key(j) in refs else "added",
                        result["submitted"]["deltaSeatWon"],
                        f"{monotonic() - start:.1f}s",
                        flush=True,
                    )
            finally:
                process.stdin.close()
            require(process.wait() == 0, "Worker failed")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(work, range(workers)))
    if include == "all" and shard is None:
        raw = b"".join((folder / f"{i:02d}.json").read_bytes() for i in range(64))
        path = ROOT / "matches.jsonl"
        require(not path.exists() or path.read_bytes() == raw, "Archived matches changed")
        path.write_bytes(raw)


def verify():
    refs = source()
    rows = [json.loads(x) for x in (ROOT / "matches.jsonl").read_bytes().splitlines()]
    for job, row in zip(schedule(), rows, strict=True):
        validate(job, row, refs)
    return rows


if __name__ == "__main__":
    ap = ArgumentParser(description=__doc__)
    ap.add_argument("--run", type=Path)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--include", choices=["small", "large", "all"], default="all")
    ap.add_argument("--shard", type=int, choices=[0, 1])
    cfg = ap.parse_args()
    if cfg.run:
        collect(cfg.run, cfg.workers, cfg.include, cfg.shard)
    if cfg.include == "all" and cfg.shard is None:
        print("Verified", len(verify()), "comparisons and", len(source()), "submitted cases")
