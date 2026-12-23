"""Read the registered 64 starts, verify receipts and reconstruct the paired score."""

import argparse
import json
import math
import random
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3] / "benchmarks/v3/standing-orders"
FIELDS = ["v3_contested_ridge", "v4_wooded_valley", "v4_open_steppe", "v3_mixed_crossing"]
RIVALS = ["daring-v1", "balanced-v1"]
RULE = dict(sector=-1, trigger="pressure", reply="reinforce", seconds=60)


def require(value, msg):
    if not value:
        raise ValueError(msg)


def start(i):
    field, j = divmod(i, 16)
    rival, k = divmod(j, 8)
    offset, side = divmod(k, 2)
    return dict(
        field=FIELDS[field],
        rival=RIVALS[rival],
        seed=56000000 + 10000 * field + 1000 * rival + offset,
        start=920,
        side=side,
    )


def outcome(v, seat):
    if v["winner"] == 2:
        return 0.5
    return float(v["winner"] == seat)


def validate(r, i):
    s = start(i)
    require(
        r["setup"] == s and r["index"] == i and r["plan"] == RULE and r["control"] == (i % 8 == 0),
        "schedule",
    )
    for arm in ["with", "without"]:
        v = r[arm]
        require(v["winner"] in [0, 1, 2] and 0 < v["tick"] <= 12000 and v["reason"], "ending")
        for a, b in [("losses", "withdrawn"), ("otherLosses", "otherWithdrawn")]:
            require(min(v[a], v[b]) >= 0 and v[a] + v[b] <= 1500, "headcount")
        require(0 <= min(v["own"], v["other"]) and max(v["own"], v["other"]) <= 2400, "control clock")
        if v["reason"] == "control-target":
            own_won = v["winner"] == s["side"]
            require(v["winner"] != 2 and (v["own"] if own_won else v["other"]) == 2400, "winning score")
    if r.get("noReview"):
        require(
            set(r) == {"setup", "index", "control", "plan", "noReview", "with", "without"}
            and r["with"] == r["without"],
            "no review",
        )
        return
    final = r["final"]
    require(
        set(final) == ({"with", "without", "check"} if r["control"] else {"with", "without"}), "endings"
    )
    for digest in final.values():
        require(re.fullmatch("[a-f0-9]{64}", digest), "digest")
    require(
        ("check" in final) == r["control"] and final.get("check", final["without"]) == final["without"],
        "control replay",
    )
    q = r["receipt"]
    require(
        q["rule"] == RULE
        and q["start"] >= 920
        and q["start"] % 100 == 20
        and q["expires"] == q["start"] + 1200,
        "order",
    )
    a = q.get("order")
    first = q.get("first")
    require(
        0 <= q["blocked"] <= q["reviews"] <= 12 and bool(first) == bool(a or q["blocked"]), "windows"
    )
    f = r["effect"]
    require(f["until"] == min(r["with"]["tick"], r["without"]["tick"]), "joint ending")
    for item in (first, a):
        if not item:
            continue
        d = item["signal"]
        require(
            d["cause"] == "pressure" and d["sector"] in [0, 1, 2] and d["source"] // 10 == s["side"],
            "authorized report",
        )
        require(
            q["start"] < d["observed"] <= d["received"] <= item["tick"] <= min(q["expires"], f["until"])
            and item["tick"] % 100 == 20
            and item["tick"] - d["observed"] <= 180,
            "delivery",
        )
    if first:
        require(first["tick"] <= f["until"], "first opportunity after game")
    require(q["reviews"] >= q["blocked"] + int(a is not None), "reviews")
    require(
        q["reviews"] <= (min(q["expires"], a["tick"] if a else f["until"]) - q["start"]) // 100,
        "review count",
    )
    if not a or not a["changed"]:
        require(
            r["with"] == r["without"] and set(f) == {"until"} and final["with"] == final["without"],
            "inactive instruction",
        )
    if not a:
        require(
            not r["execution"] and not r["ordinary"] and not any(r["accepted"].values()),
            "missing trigger",
        )
        return
    t = a["tick"]
    require(first["tick"] <= t and bool(q["blocked"]) == (first["tick"] < t), "first opportunity")
    require(all(t <= tick <= f["until"] for tick in f.values()), "early effects")
    if "rival" in f:
        require(f["rival"] > t, "simultaneous rival")
    if "subsequent" in f:
        require(f["subsequent"] > f.get("rival", f["until"]), "second response")
    if not a["changed"]:
        require(a["original"] == {"id": "reinforce", "focus": a["signal"]["sector"]}, "original choice")
    inputs = []
    for arm, row, result in [("assigned", "execution", "with"), ("without", "ordinary", "without")]:
        entries = r["accepted"][arm]
        tasks = {x["unit"]: x for x in entries}
        tracks = r[row]
        require(
            len(tasks) == len(entries) == len(tracks)
            and sorted(tasks) == sorted(x["unit"] for x in tracks),
            "match orders",
        )
        for x in tracks:
            unit = x["unit"]
            require(unit // 10 == s["side"] and x["slot"] == tasks[unit]["slot"], "issuer")
            require(
                t <= x["through"] <= r[result]["tick"]
                and 0 <= x["nearest"] <= x["start"]
                and math.isfinite(x["start"]),
                "execution",
            )
            work = tasks[unit]
            require(work.get("method", work["task"]) == x["method"] and 0 <= x["slot"] < 3, "method")
            require(x["initial"] > 0 and 0 <= x["present"] <= 200, "formation")
            require(("arrived" in x) == (x["nearest"] <= 12), "distance")
            if x["start"] <= 12:
                require(x.get("arrived") == t, "already in reach")
            stop = min(x.get("lost", r[result]["tick"]), x.get("replaced", r[result]["tick"]))
            require(x["through"] == stop, "assignment interval")
            for key in ("arrived", "replaced", "lost"):
                if key in x:
                    require(t <= x[key] <= x["through"], "execution time")
        inputs.append(tasks)
    on, off = inputs
    active = set()
    for transfer in a["transfers"]:
        unit = transfer["unit"]
        require(
            unit not in active
            and unit in on
            and transfer["from"] in [-2, -1, 0, 1, 2]
            and transfer["from"] != transfer["to"]
            and transfer["to"] == on[unit]["slot"] == a["signal"]["sector"],
            "transfer",
        )
        active.add(unit)
    require(active, "no reinforcement")
    changed = {i for i in set(on) | set(off) if on.get(i) != off.get(i)}
    require(
        sorted(changed) == r["accepted"]["changed"]
        and sorted(changed - active) == r["accepted"]["other"],
        "accepted tasks",
    )
    require(bool(changed) == (f.get("own") == t), "first change")


def differences(r):
    a, b = r["with"], r["without"]
    return dict(
        score=outcome(a, r["setup"]["side"]) - outcome(b, r["setup"]["side"]),
        casualties=a["losses"] - b["losses"],
        withdrawn=a["withdrawn"] - b["withdrawn"],
        marginSeconds=(a["own"] - a["other"] - b["own"] + b["other"]) / 20,
    )


def describe(rows):
    n = len(rows)
    if not n:
        return {"n": 0}

    def wins(arm):
        scores = [outcome(q[arm], q["setup"]["side"]) for q in rows]
        return [scores.count(t) for t in (1, 0.5, 0)]

    delta = [differences(x) for x in rows]
    improved = [x["index"] for x, d in zip(rows, delta, strict=True) if d["score"] > 0]
    harmed = [x["index"] for x, d in zip(rows, delta, strict=True) if d["score"] < 0]
    acted = [x for x in rows if x.get("receipt", {}).get("order", {}).get("changed")]
    transfers = [
        m
        for x in acted
        for m in x["execution"]
        if m["unit"] in {t["unit"] for t in x["receipt"]["order"]["transfers"]}
    ]
    other = [m for m in transfers if m["start"] > 12]
    active = [x["receipt"] for x in rows if "order" in x.get("receipt", {})]
    waits = [q["order"]["tick"] - q["first"]["tick"] for q in active]
    return dict(
        n=n,
        before=wins("without"),
        after=wins("with"),
        better=improved,
        worse=harmed,
        same=n - len(improved) - len(harmed),
        mean={k: round(sum(d[k] for d in delta) / n, 6) for k in delta[0]},
        total={k: round(sum(d[k] for d in delta), 5) for k in delta[0]},
        signaled=sum("first" in x.get("receipt", {}) for x in rows),
        issued=sum("order" in x.get("receipt", {}) for x in rows),
        blocked=sum(bool(x.get("receipt", {}).get("blocked")) for x in rows),
        waitedForAction=sum(v > 0 for v in waits),
        maxWaitSeconds=max(waits, default=0) / 20,
        originalComplied=len(active) - len(acted),
        changed=len(acted),
        others=sum(bool(x["accepted"]["other"]) for x in acted),
        transferred=len(transfers),
        alreadyNear=len(transfers) - len(other),
        arrivals=sum("arrived" in m for m in transfers),
        newArrivals=sum("arrived" in m for m in other),
        missed=dict(
            Counter(
                "lost" if "lost" in m else "replaced" if "replaced" in m else "ending"
                for m in other
                if "arrived" not in m
            )
        ),
        effects=dict(Counter(k for x in acted for k in x["effect"] if k != "until")),
    )


def interval(rows):
    require(len(rows) == 64 and [r["index"] for r in rows] == list(range(64)), "seed order")
    changes = [differences(r)["score"] for r in rows]
    pairs = [changes[i] + changes[i + 1] for i in range(0, 64, 2)]
    rng = random.Random(56000)
    vals = sorted(
        sum(pairs[j + rng.randrange(4)] for j in range(0, 32, 4) for _ in range(4)) / 64
        for _ in range(10000)
    )
    return [vals[249], vals[9749]]


def run(folder=None):
    archive = ROOT / "outcomes.jsonl"
    report = ROOT / "result.json"
    if folder:
        rows = [json.loads((folder / f"{i:02d}.json").read_bytes()) for i in range(64)]
    else:
        rows = [json.loads(line) for line in archive.read_text().splitlines()]
    for i, r in enumerate(rows):
        validate(r, i)
    res = {
        "all": describe(rows),
        "interval": interval(rows),
        "repeats": sum(bool(x.get("final", {}).get("check")) for x in rows),
    }
    for key, groups in [("field", FIELDS), ("rival", RIVALS), ("side", [0, 1])]:
        res[key] = {str(g): describe([r for r in rows if r["setup"][key] == g]) for g in groups}
    for f, b in [
        (archive, "".join(json.dumps(r, separators=(",", ":"), sort_keys=True) + "\n" for r in rows)),
        (report, json.dumps(res, indent=2, sort_keys=True) + "\n"),
    ]:
        if folder and not f.exists():
            f.write_text(b)
        require(f.read_text() == b, "published results")
    return res


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--archive", type=Path)
    summary = run(parser.parse_args().archive)
    print(summary["all"], summary["interval"], summary["repeats"])
