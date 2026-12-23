"""Check a second recording of physical work on the same pairs."""

from argparse import ArgumentParser
from collections import Counter
import json
from math import isfinite
from pathlib import Path

from score import ROOT, FIELDS, check, collect, effect, jobs, pin, require


def comparable(game, row, job):
    check(game, job)
    require(
        row["g"] == job and row["prefix"] == game["prefix"] and pin(row["inputs"]), "Mismatched start"
    )
    require(
        row["normal"] == game["baseline"]["chosen"] and row["pressed"] == game["right"]["chosen"],
        "Mismatched intervention",
    )
    require(len(row["ends"]) == 2 and all(map(pin, row["ends"])), "Missing state")
    tmax = min([1720] + [game[k]["final"]["ticks"] for k in ("baseline", "right")])
    seat = job["seat"]

    def validate(key, side):
        event = row[key]
        if event is None:
            return None
        tick = event["tick"]
        require(
            (920 if key == "own" else 1020) <= tick <= tmax and tick % 100 == 20, "Event out of range"
        )
        for arm in ("normal", "pressed"):
            orders = event[arm]
            ids = [o["j"] for o in orders]
            require(
                ids == sorted(set(ids)) and all(i in range(10 * side, 10 * side + 10) for i in ids),
                "Inconsistent side or duplicate assignment",
            )
            for o in orders:
                require(
                    set(o).issubset({"j", "task", "post", "method", "x", "z", "partner"})
                    and o["task"]
                    and o["post"] == 0
                    and isfinite(o["x"])
                    and isfinite(o["z"])
                    and (
                        o["partner"] == -1
                        or (o["partner"] in range(10 * side, 10 * side + 10) and o["partner"] != o["j"])
                    ),
                    "Invalid assignment",
                )
        require(event["normal"] != event["pressed"], "Empty change")
        return tick

    own = validate("own", seat)
    reply = validate("enemy", 1 - seat)
    changed = own == 920
    expected = []
    if changed:
        a, b = ({o["j"]: o for o in row["own"][k]} for k in ("normal", "pressed"))
        expected = sorted(j for j in set(a) | set(b) if a.get(j) != b.get(j))
    affected = row["touched"]
    require(expected == [u["j"] for u in affected], "Missing changed formation")
    for u in affected:
        require(
            u["id"] == f"side{seat}_{u['j'] - 10 * seat + 1}"
            and u["role"]
            and all(type(u[k]) is int and 0 <= u[k] <= 20000 for k in ("normal", "pressed")),
            "Wrong formation or number inside",
        )
    if row["normal"] == row["pressed"]:
        require(row["ends"][0] == row["ends"][1] and own is None and reply is None, "Control drift")
    return dict(
        **job,
        local=changed,
        fullReceipt=game["changedWork"],
        first=own,
        response=reply,
        receiptResponse=game["reply"],
        outcomeDelta=effect(game),
        troopTicksChange=sum(x["pressed"] - x["normal"] for x in affected),
        units=affected,
    )


def summarize(rows):
    changed = [r for r in rows if r["local"]]
    affected = [u for r in changed for u in r["units"]]
    return dict(
        n=len(rows),
        changed=len(changed),
        changedLater=sum(r["first"] not in (None, 920) for r in rows),
        differentFirstOrders=sum(r["fullReceipt"] != r["local"] for r in rows),
        differentFirstOpposition=sum(r["response"] != r["receiptResponse"] for r in rows),
        initialChangesByRole=dict(Counter(u["role"] for u in affected)),
        changedWithinWindow=sum(r["response"] is not None for r in rows),
        changedFormations=len(affected),
        changedTimeInside=sum(u["pressed"] != u["normal"] for u in affected),
        moreTimeInside=sum(r["troopTicksChange"] > 0 for r in changed),
        lessTimeInside=sum(r["troopTicksChange"] < 0 for r in changed),
        totalChangePersonTicks=sum(r["troopTicksChange"] for r in changed),
        firstReplyTicks=dict(Counter(str(r["response"]) for r in changed)),
    )


def report(games, actions):
    rows = [comparable(g, r, j) for g, r, j in zip(games, actions, jobs(), strict=True)]
    return dict(
        overall=summarize(rows),
        byField={f: summarize([r for r in rows if r["mapId"] == f]) for f in FIELDS},
        mismatches=[
            r for r in rows if r["response"] != r["receiptResponse"] or r["fullReceipt"] != r["local"]
        ],
    )


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    args = parser.parse_args()
    games = [json.loads(line) for line in (ROOT / "fresh.jsonl").read_text().splitlines()]
    saved = ROOT / "assignments.jsonl"
    scores = ROOT / "effects.json"
    if args.collect:
        rows = list(collect(args.collect))
        summary = report(games, rows)
        saved.write_text("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in rows))
        scores.write_text(json.dumps(summary, indent=2) + "\n")
    result = report(games, [json.loads(line) for line in saved.read_text().splitlines()])
    require(result == json.loads(scores.read_bytes()), "Effect drift")
    print(result["overall"])
