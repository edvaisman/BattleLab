"""Verify the fixed archer cohort and count opposite and physically silent outcomes."""

from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import statistics as stats

ROOT = Path("benchmarks/v3/standing-orders/archers")
MAPS = ("v3_contested_ridge", "v4_wooded_valley", "v4_open_steppe", "v3_mixed_crossing")
RIVALS = ("daring-v1", "balanced-v1")
POLICY = "2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd"
ARMS = ("near", "spread")
EVENTS = ("leg", "anchors", "motion", "people", "shots", "control")
ALL = (*EVENTS, "own", "rival")


def require(test, msg):
    if not test:
        raise ValueError(msg)


def agenda():
    for i, m in enumerate(MAPS):
        for j in range(8):
            for rival in RIVALS:
                for side in (0, 1):
                    yield dict(
                        setup=dict(
                            field=m, seed=60000000 + 10000 * i + j, side=side, rival=rival, start=920
                        ),
                        control=j == 0 and rival == RIVALS[0] and side == 0,
                    )


def signature(v):
    return isinstance(v, str) and re.fullmatch(r"[0-9a-f]{16}", v)


def verify_end(e):
    require(
        e["winner"] in (0, 1, 2)
        and 20 <= e["tick"] <= 20000
        and e["reason"]
        and all(
            isinstance(e[k], int) and e[k] >= 0
            for k in ("own", "other", "losses", "otherLosses", "withdrawn", "otherWithdrawn")
        )
        and e["losses"] + e["withdrawn"] <= 1500
        and e["otherLosses"] + e["otherWithdrawn"] <= 1500,
        "ending",
    )


def verify(job, row, first):
    require(job == row["job"], "wrong scenario, intervention or opening")
    if not row["eligible"]:
        require(
            row["eligible"] is False and signature(row["digest"]) and not (set(ARMS) & row.keys()),
            "missing natural game",
        )
        verify_end(row["ending"])
        natural = row
    else:
        require(
            row["eligible"] is True and row["duplicate"] is first and signature(row["prefix"]),
            "wrong replay",
        )
        q = row["choice"]
        opts = q["labels"]
        side = job["setup"]["side"]
        require(
            0 <= q["slot"] < 3
            and q["unit"] in (3 + 10 * side, 4 + 10 * side)
            and (
                q["partner"] == -1
                or (side * 10 <= q["partner"] < (side + 1) * 10 and q["partner"] != q["unit"])
            )
            and q["tick"] >= 1020
            and q["tick"] % 100 == 20
            and q["current"] in ARMS
            and q[q["current"]] == q["normal"]
            and all(0 <= q[arm] < len(opts) and opts[q[arm]] == arm for arm in ARMS)
            and 0 <= q["memory"] < len(opts)
            and signature(q["prior"])
            and signature(q["after"]),
            "wrong menu or leader",
        )
        natural = row[q["current"]]
        require(len(q["x"]) == 2 and abs(abs(q["x"][0] - q["x"][1]) - 0.96) < 1e-8, "wrong spacing")
        for index, key in enumerate(ARMS):
            m = row[key]
            verify_end(m["ending"])
            require(
                signature(m["digest"])
                and signature(m["orders"])
                and q["tick"] < m["until"] <= m["ending"]["tick"] + 1,
                "missing history",
            )
            expected = dict(
                unit=q["unit"],
                slot=q["slot"],
                task="support",
                method="cover",
                partner=q["partner"],
                post=q["post"],
                x=q["x"][index],
                z=q["z"],
            )
            require(m["work"] == expected, "not the same proposed work")
        e = row["effect"]
        require(
            set(e) == set(ALL) | {"until"} and e["until"] == min(row[a]["ending"]["tick"] for a in ARMS),
            "invalid horizon",
        )
        for k in ALL:
            if e[k] is None:
                continue
            if k in EVENTS:
                require(e[k]["near"] != e[k]["spread"] and e[k]["index"] >= 0, "empty effect")
                t = e[k]["tick"]
            else:
                t = e[k]
                require(t > q["tick"] and t % 100 == 20, "not a later review")
            require(
                q["tick"] <= t <= e["until"] and (k != "motion" or t % 5 == 0),
                "first change outside comparison",
            )
        # This receipt includes the accepted shift on the first frame, so
        # the two hashes must differ even when the trajectories coincide.
        require(row["near"]["orders"] != row["spread"]["orders"], "missing shifted post")
        if not any(e[k] for k in ALL):
            require(row["near"]["ending"] == row["spread"]["ending"], "silent ending mismatch")
    if job["control"]:
        c = row["control"]
        require(
            signature(c["native"])
            and c["desk"] == natural["digest"]
            and c["fingerprints"] == ["9b78151d1ad89335", "command-rules-1"],
            "wrong ordinary replay",
        )
    else:
        require("control" not in row, "unexpected comparison")
    return row["eligible"]


def evaluate(rows):
    live = [r for r in rows if r["eligible"]]

    def different(r):
        return r["near"]["ending"]["winner"] != r["spread"]["ending"]["winner"]

    def totals(key):
        u = [r[key] for r in live]
        scores = [
            0.5
            if x["ending"]["winner"] == 2
            else int(x["ending"]["winner"] == r["job"]["setup"]["side"])
            for r, x in zip(live, u, strict=True)
        ]
        dt = [x["until"] - r["choice"]["tick"] for r, x in zip(live, u, strict=True)]
        return dict(
            wdl=[scores.count(s) for s in (1, 0.5, 0)],
            score=sum(scores),
            losses=sum(x["ending"]["losses"] for x in u),
            withdrawn=sum(x["ending"]["withdrawn"] for x in u),
            heldTicks=sum(dt),
            medianHeld=stats.median(dt) if dt else None,
        )

    def bykey(r, key):
        w = r[key]["ending"]["winner"]
        return 0 if w == 2 else 1 if w == r["job"]["setup"]["side"] else -1

    return dict(
        starts=len(rows),
        eligible=len(live),
        changed=sum(map(different, live)),
        nearBetter=sum(bykey(r, "near") > bykey(r, "spread") for r in live),
        spreadBetter=sum(bykey(r, "near") < bykey(r, "spread") for r in live),
        natural=dict(Counter(r["choice"]["current"] for r in live)),
        near=totals("near"),
        spread=totals("spread"),
        linked=sum(r["choice"]["partner"] >= 0 for r in live),
        memory=sum(r["choice"]["memory"] != r["choice"]["normal"] for r in live),
        event={k: sum(r["effect"][k] is not None for r in live) for k in ALL},
        silent=sum(not any(r["effect"][k] for k in ALL) for r in live),
        firstLeg=sum(
            bool(r["effect"]["leg"] and r["choice"]["tick"] == r["effect"]["leg"]["tick"]) for r in live
        ),
    )


def verify_all(rows):
    flags = {k: False for k in MAPS}
    for job, row in zip(agenda(), rows, strict=True):
        m = job["setup"]["field"]
        if verify(job, row, not flags[m]):
            flags[m] = True

    def sub(key, v):
        return evaluate([r for r in rows if r["job"]["setup"][key] == v])

    return dict(
        policy=POLICY,
        full=evaluate(rows),
        replays=sum(flags.values()),
        controls=sum(x["job"]["control"] for x in rows),
        maps={m: sub("field", m) for m in MAPS},
        rivals={r: sub("rival", r) for r in RIVALS},
        sides=[sub("side", i) for i in range(2)],
        partner=[
            evaluate([r for r in rows if r["eligible"] and (r["choice"]["partner"] >= 0) == v])
            for v in (False, True)
        ],
        flips=[
            i
            for i, r in enumerate(rows)
            if r["eligible"] and r["near"]["ending"]["winner"] != r["spread"]["ending"]["winner"]
        ],
    )


def put(path, data, create):
    if create and not path.exists():
        with path.open("xb") as f:
            f.write(data)
    require(path.read_bytes() == data, f"changed {path}")


def archive(folder=None):
    require(
        sha256(Path("packages/simulation-core/src/v3/chain/weights.json").read_bytes()).hexdigest()
        == POLICY,
        "policy",
    )
    parts = {}
    rows = []
    for m in range(4):
        path = ROOT / f"board-{m}.jsonl"
        raw = (
            b"".join((folder / f"{i:03d}.json").read_bytes() for i in range(m * 32, (m + 1) * 32))
            if folder
            else path.read_bytes()
        )
        block = [json.loads(x) for x in raw.splitlines()]
        require(len(block) == 32, "incomplete board")
        rows.extend(block)
        parts[path] = raw
    totals = verify_all(rows)
    totals["checksums"] = {p.name: sha256(data).hexdigest() for p, data in parts.items()}
    for path, data in parts.items():
        put(path, data, folder)
    put(ROOT / "results.json", (json.dumps(totals, indent=2, sort_keys=True) + "\n").encode(), folder)
    return totals


if __name__ == "__main__":
    p = ArgumentParser()
    p.add_argument("--archive", type=Path)
    p.add_argument("--partial", type=Path)
    a = p.parse_args()
    if a.partial:
        seen = set()
        for i, job in enumerate(agenda()):
            path = a.partial / f"{i:03d}.json"
            if not path.exists():
                continue
            v = json.loads(path.read_bytes())
            m = job["setup"]["field"]
            if verify(job, v, m not in seen):
                seen.add(m)
        print("Verified partial set", len(list(a.partial.glob("*.json"))))
    else:
        print(archive(a.archive)["full"])
