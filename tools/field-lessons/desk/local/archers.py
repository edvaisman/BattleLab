"""Independent checks for the two-by-two field exercise."""

from hashlib import sha256
import json
import re

from review import ROOT, endpoint, require, validate

NAMES = ("protect_drive", "protect_spread", "press_drive", "press_spread")
PAIRS = ((0, 1), (2, 3), (0, 2), (1, 3), (0, 3))
TICK = 1220


def read(path):
    raw = path.read_bytes().strip()
    d = json.loads(raw)
    suffix = b',"duplicate":"' + d["duplicate"].encode("ascii") + b'"}'
    require(
        raw.endswith(suffix) and sha256(raw[: -len(suffix)] + b"}").hexdigest() == d["duplicate"],
        "Duplicate",
    )
    return d


def check(d, example):
    validate(example, 8, True)
    require(d["setup"] == example["setup"] and d["issue"] == TICK, "Start")
    rows, outcomes = d["initial"], d["outcomes"]
    require(tuple(r["arm"] for r in rows) == tuple(o["arm"] for o in outcomes) == NAMES, "Arms")
    source = example["local"]
    require(len(source["without"]) == 2 and len(source["assigned"]) == 1, "Original assignment counts")
    left, near = source["without"]
    far = source["assigned"][0]
    require(
        left["unit"] == 3
        and far["unit"] == near["unit"] == 4
        and {**near, "z": far["z"]} == far
        and abs(far["z"] - near["z"] - 28.8) < 1e-9,
        "Two posts",
    )
    for i, (r, o) in enumerate(zip(rows, outcomes)):
        endpoint(o["ending"], 0)
        require(
            re.fullmatch("[0-9a-f]{16}", o["state"]) and re.fullmatch("[0-9a-f]{16}", r["prefix"]),
            "Missing state",
        )
        require(
            r["prefix"] == rows[0]["prefix"]
            and r["before"] == rows[0]["before"]
            and r["order"] == source["record"]["order"],
            "History",
        )
        p = r["proof"]
        for key in ["hq", "hqMemory", "local", "localMemory"]:
            require(re.fullmatch("[0-9a-f]{64}", p[key]), "Missing voter evidence")
        require(
            p["hq"] == rows[0]["proof"]["hq"] and p["hqMemory"] == rows[0]["proof"]["hqMemory"],
            "Changed command inputs",
        )
        require(
            p == rows[i // 2 * 2]["proof"]
            and p["duty"] == ("press" if i >= 2 else "continue")
            and p["choices"] == (["continue"] if i < 2 else []) + ["drive", "spread"]
            and p["normal"] == ("drive" if i < 2 else "spread"),
            "Commander's menu",
        )
        expect = ([left] if i < 2 else []) + [far if i % 2 else near]
        require(r["orders"] == [expect, rows[0]["orders"][1]], "Joint orders")
        for assignment in expect:
            x = r["after"][assignment["unit"] - 3]
            require(
                x["unit"] == assignment["unit"]
                and x["assigned"] == TICK
                and x["post"] == [assignment["x"], assignment["z"]]
                and x["method"] == assignment["method"]
                and x["partner"] == assignment["partner"],
                "Order not applied",
            )
        if i >= 2:
            require(r["after"][0]["assigned"] == r["before"][0]["assigned"] < TICK, "Extra left order")
    require(
        outcomes[0]["ending"] == example["released"]["ending"]
        and outcomes[-1]["ending"] == source["ending"],
        "Endpoint",
    )
    require(
        [(v["before"], v["after"]) for v in d["compare"]] == [(NAMES[i], NAMES[j]) for i, j in PAIRS],
        "Missing comparison",
    )
    for v, (i, j) in zip(d["compare"], PAIRS):
        change = v["changes"]
        end = min(outcomes[k]["ending"]["tick"] for k in [i, j])
        require(
            v["through"] == end and all(TICK <= q["tick"] <= end for q in change.values()), "Interval"
        )
        require(
            change["army"]
            == {"tick": TICK, "before": rows[i]["orders"][0], "after": rows[j]["orders"][0]},
            "Army at issue",
        )
        for k in ["opponent", "laterArmy", "answer"]:
            if k in change:
                require(
                    change[k]["tick"] > TICK
                    and change[k]["tick"] % 100 == 20
                    and change[k]["before"] != change[k]["after"],
                    "Later order",
                )
        if "answer" in change:
            require(
                "opponent" in change and change["answer"]["tick"] > change["opponent"]["tick"],
                "Reaction",
            )
        require(
            [s["tick"] for s in v["samples"]]
            == [t for t in [TICK, TICK + 5, TICK + 99, TICK + 399] if t <= end],
            "Field snapshots",
        )
        for k, side in enumerate(["left", "right"]):
            require(v["samples"][0][side] == [rows[a]["after"][k] for a in (i, j)], "Snapshot at issue")
        if set(change) <= {"army", "left_assigned", "left_post", "right_post", "right_assigned"}:
            require(outcomes[i]["ending"] == outcomes[j]["ending"], "Unexplained outcome")
    actual = d["compare"][-1]["changes"]
    for field, key in [
        ("opponent", "rival"),
        ("answer", "counter"),
        ("deaths", "losses"),
        ("score", "points"),
    ]:
        require(actual.get(field, {}).get("tick") == source["effect"].get(key), "Earlier study")
    return outcomes


if __name__ == "__main__":
    data = read(ROOT / "archers.json")
    example = json.loads((ROOT / "examples/08.json").read_bytes())
    for outcome in check(data, example):
        print(outcome["arm"], outcome["ending"])
    for row in data["compare"]:
        print(row["before"], row["after"], {k: v["tick"] for k, v in row["changes"].items()})
