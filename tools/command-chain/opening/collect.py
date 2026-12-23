"""Repeat one disputed command under three rival policies on two 40v40 fields."""

from argparse import ArgumentParser
from math import isfinite
from pathlib import Path

from field_archive import PROOF
from field_credit import NORTH, SALT, PIN, RELEASED, collect, outcome, read
from field_verify import require
from missions.collect import features

ROOT = PROOF / "opening"
BOARDS = (NORTH, SALT)
RIVALS = ("fair", "command-rules", "neural-v2")
SIZE = 128


def schedule():
    for offset in range(SIZE):
        for i, field in enumerate(BOARDS):
            for j, opponent in enumerate(RIVALS):
                for side in (0, 1):
                    yield dict(
                        id=field,
                        rival=opponent,
                        seat=side,
                        seed=55_000_000 + 10_000 * i + 1_000 * j + offset,
                    )


def verify(job, r, pin=PIN):
    require(pin == PIN == r["weights"] and all(r[k] == v for k, v in job.items()), "Team or job")
    require(r["stockControl"] == (job["seed"] % 1000 < 2), "Missing stock control")

    if r["stockControl"]:
        require(
            len(r["stock"]) == 16
            and (r["stock"] == r["base"]["digest"]) == (job["rival"] != "command-rules"),
            "Unexpected policy identity on the stock comparison",
        )
    else:
        require("stock" not in r, "Extra stock control")

    def end(a):
        outcome(job, a)
        require(
            all(len(a[k]) == 16 for k in ("orders", "movement", "earlyMotion")) and a["inside"] >= 0,
            "Physical outcome",
        )
        for p, c, w in zip(a["present"], a["losses"], a["withdrawn"], strict=True):
            require(p + c + w == 40 and min(p, c, w) >= 0, "Field strength and withdrawals")
        require(len(a["losses"]) == 2, "Missing army")

    end(r["base"])
    arms = r["branches"]
    if not r.get("decision"):
        require(not arms, "Invented order")
        return
    d = r["decision"]
    n = len(arms)
    require(
        d["tick"] % 100 == 20
        and 0 <= d["slot"] < 3
        and 20 <= d["tick"] <= r["base"]["ticks"]
        and n == len(d["names"]) == len(set(d["names"])) >= 2
        and d["selected"] != d["rule"]
        and all(len(d[k]) == 16 for k in ("prefix", "input", "outside", "next")),
        "Incomplete menu",
    )
    for name, index in [("learned", "selected"), ("script", "rule")]:
        scores = d[name]
        require(
            len(scores) == n and all(map(isfinite, scores)) and d[index] == scores.index(max(scores)),
            "Policy choice inconsistent with menu",
        )
    features(d["features"], n)
    own = {u["id"] for u in d["members"]}
    require(len(own) == len(d["members"]) == len(d["features"]["members"]) > 0, "Wrong commander roster")
    for label, a in zip(d["names"], arms, strict=True):
        end(a)
        require(
            a["name"] == label and a["ticks"] >= d["tick"] and a["inside"] <= 4000, "Wrong continuation"
        )
        issued = {o["j"] for o in a["work"]}
        require(
            issued <= own
            and len(issued) == len(a["work"])
            and all(
                o["j"] != o["partner"]
                and (o["partner"] == -1 or o["partner"] in own)
                and isfinite(o["x"])
                and isfinite(o["z"])
                for o in a["work"]
            ),
            "Wrong assignment",
        )
    require(
        {k: v for k, v in arms[d["selected"]].items() if k not in ("name", "work")} == r["base"],
        "Repeated learned choice changed battle",
    )


def load(folder):
    return list(read(folder, list(schedule()), PIN, verify))


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--run", type=Path, required=True)
    p.add_argument("--workers", type=int, default=2)
    args = p.parse_args()
    require(1 <= args.workers <= 6, "Out of range")
    collect(args.run, list(schedule()), RELEASED, args.workers, "opening/worker", verify)
    rows = load(args.run)
    print("Verified", len(rows), "starts,", sum(len(r["branches"]) for r in rows), "paired alternatives")
