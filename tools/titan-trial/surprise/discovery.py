"""Verify Team 5 discovery receipts separately from the 53M registration."""

from collections import Counter
import json
from math import isclose
from score import ROOT, FIELDS, OPPONENTS, pin, require


def load(name):
    return json.loads((ROOT / name).read_bytes())


def key(row):
    if row["doSearch"]:
        return "oracle"
    if row["source"].startswith("base_"):
        return "baseline"
    if row["source"].startswith("twin_"):
        return "twin"
    for arm, tail in [("center", "pressC.json"), ("right", "pressR.json")]:
        if row["source"].endswith(tail):
            return arm
    raise ValueError("Unknown branch")


def verify(i, legacy, records, reported):
    arms = {r["job"]["arm"]: r for r in records}
    expected = {"baseline", "right"}
    if i == 0:
        expected.add("center")
    if legacy:
        expected.add("oracle")
    if i == 2 or not legacy:
        expected.add("twin")
    require(len(arms) == len(records) and arms.keys() == expected, "Missing arm")
    a = arms["baseline"]
    seat = i % 2
    rival = OPPONENTS[[0, 1, 2, 3, 1, 0][i]]
    base = dict(mapId=FIELDS[i // 2], seed=51300000 + i, seat=seat, opponent=rival)
    require(a["chosen"] == a["greedy"] and a["changed"] == 0, "Natural action")
    for arm, r in arms.items():
        job = r["job"]
        final = r["final"]
        require(job == dict(**base, arm=arm, legacy=legacy), "Identity")
        require(
            pin(r["orders"])
            and pin(r["prefix"])
            and pin(final["digest"])
            and final["ticks"] >= 920
            and isclose(final["margin"] * 20, r["points"][seat] - r["points"][1 - seat], abs_tol=1e-8),
            "Ending receipt",
        )
        m = r["menu"]
        require(
            sorted(o["rank"] for o in m) == list(range(1, len(m) + 1))
            and m[r["greedy"]]["rank"] == 1
            and isclose(sum(o["p"] for o in m), 1)
            and 0 <= r["chosen"] < len(m),
            "Legal options",
        )
        if legacy:
            q = reported[base["seed"], arm]
            require(
                all(q[k] == v for k, v in {**base, **final}.items())
                and q["menu"] == [o["goal"] for o in m]
                and q["choices"] == r["choices"]
                and [p["tick"] for p in r["forecasts"]] == q["searched"]
                and (
                    q["forceIndex"] is None or (q["forceTick"] == 920 and q["forceIndex"] == r["chosen"])
                ),
                "Different submitted result",
            )
        if arm == "oracle":
            require(legacy and r["forecasts"], "Search belongs to the offline reproduction")
            continue
        require(
            not r["forecasts"]
            and r["prefix"] == a["prefix"]
            and r["menu"] == a["menu"]
            and r["greedy"] == a["greedy"],
            "Different starting state",
        )
        op = r["opening"]
        require(
            op["tick"] == 920
            and all(op[k] == a["opening"][k] for k in ("sight", "enemy"))
            and op["own"]["memory"] == a["opening"]["own"]["memory"],
            "Simultaneous input or choice",
        )
        for side, sight in enumerate(op["sight"]):
            d = sight["received"]
            if d:
                require(
                    d["source"] // 10 == side
                    and d["observed"] <= d["received"] <= 920
                    and 0 <= 920 - d["observed"] < 120
                    and len(sight["seen"]) == 1,
                    "Wrong report",
                )
        if arm == "twin":
            require(r == {**a, "job": job}, "Repeated natural choice changed")
        if arm in ("right", "center"):
            goal = 2 if arm == "right" else 1
            choice = m[r["chosen"]]
            own = op["own"]
            require(
                (choice["id"], choice["focus"]) == (own["plan"], own["focus"]) == ("press", goal)
                and r["changed"] == 1
                and r["chosen"] != r["greedy"],
                "Substitution",
            )
            effect = r["delta"]
            require(
                effect["changedWork"] == (a["opening"]["own"]["orders"] != own["orders"])
                and effect["sameRoster"] == (a["opening"]["own"]["roster"] == own["roster"])
                and effect["marginDeltaTicks"] == round(20 * (final["margin"] - a["final"]["margin"])),
                "Work or margin changed",
            )
            for field in ("transfer", "reply"):
                change = effect[field]
                require(change is None or 920 < change["tick"] <= 1720, "Reply window")
    return arms


def study():
    rows = load("reported.json")
    reported = {(r["seed"], key(r)): r for r in rows}
    require(len(reported) == len(rows) == 20, "Supplied evidence")
    counts = Counter()
    for i in range(6):
        for legacy, version in [(True, "original"), (False, "current")]:
            arms = verify(i, legacy, load(f"{version}-{i}.json"), reported)
            counts[version] += len(arms)
            ref, new = arms["baseline"], arms["right"]
            print(
                version,
                i,
                "rank",
                new["menu"][new["chosen"]]["rank"],
                ref["final"]["margin"],
                new["final"]["margin"],
            )
    require(counts == {"original": 20, "current": 19}, "Schedule")
    return counts


if __name__ == "__main__":
    print("Checked", dict(study()))
