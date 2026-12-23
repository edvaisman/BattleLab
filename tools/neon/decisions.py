"""Verify the field decisions without loading either the browser or the game engine."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re

from qualify import ROOT, check, load, stats

# Lab case, review tick, relative formation, requested legal tactic
CASES = {"edge": ("sup-04-heldout-control", 520, 3, "near"),
         "link": ("sup-03-sector-drive", 1120, 2, "combine"),
         "wing": ("rdg-03-wing-sweep", 620, 3, "combine")}
REPEATS = ROOT / "repeated-calls.jsonl.gz"


def digest(value):
    check(re.fullmatch("[0-9a-f]{16}", value), value)


def audit_lab():
    inputs = json.loads((ROOT / "lab-calls.json").read_text())
    rows = load(ROOT / "counterplay.jsonl")
    check(len(rows) == len(inputs) == len({r["id"] for r in rows}) == 13, "Wrong case list")
    for r, spec in zip(rows, inputs):
        key = spec["id"]
        decision = spec["decision"]
        check(all(r[k] == spec[k] for k in ("id", "objectiveId", "seed")), key)
        check((r["decision"], r["side"], r["slot"]) ==
              (decision["tick"], decision["side"], decision["slot"]), key)
        check(r["seen"] == 1 and r["prefix"] == spec["preDecisionDigest"], key)
        for field in ("observed", "memory", "prefix"):
            digest(r[field])
        for i, arm in enumerate(("baseline", "alternate")):
            check(r[arm] == spec[arm+"Option"]["id"], key)
            mid, end = r["midpoint"][i], r["results"][i]
            old = spec[arm+"Outcome"]
            check(mid["digest"] == old["finalDigest"] and mid["controlMargin"] == old["controlMargin"], key)
            check(mid["tick"] == old["endTick"] == 2400 and mid["winner"] == -1, key)
            check(mid["alive"] == [old["aliveOwn"], old["aliveOther"]] and r["side"] == 0, key)
            check(end["tick"] > mid["tick"], key)
            check(stats(dict(end, seat=0))[1] == end["margin"], key)
        check(r["midpointDelta"] == spec["deltaControlMargin"], key)
        for name, when in (("midpointDelta", "midpoint"), ("endDelta", "results")):
            a, b = r[when]
            check(r[name] == b["controlMargin"] - a["controlMargin"], key)
        check(r["flipped"] is (r["results"][0]["winner"] != r["results"][1]["winner"]), key)
    return {r["id"]: r for r in rows}


def audit_pair(row, seed, seat, key):
    _, tick, unit, tactic = CASES[key]
    check((row["key"], row["seed"], row["seat"], row["group"], row["review"], row["order"]) ==
          (key, seed, seat, f"side{seat}_{unit}", tick, "ask-"+tactic), seed)
    digest(row["prefix"])
    a, b = row["outcomes"]
    for end in (a, b):
        check(tick < end["tick"] <= (8400 if key == "wing" else 3600), seed)
        check(len(end["remaining"]) == 2 and all(0 <= n <= 1500 for n in end["remaining"]), seed)
        stats(dict(end, seat=seat))
    check(row["changed"] is (a["choice"] != b["choice"]), seed)
    receipt = row.get("receipt")
    check(row["eligible"] is bool(receipt), seed)
    if receipt:
        check(receipt["source"] == 0 and receipt["tick"] == tick and
              receipt["unit"] == unit - 1 + 10*seat and receipt["request"] == row["order"], seed)
        check(receipt["status"] in ("accepted", "unavailable", "changed", "refused"), seed)
        if receipt["status"] == "accepted":
            check(receipt["normal"] == a["choice"] and b["choice"] == tactic, seed)
    if row["changed"]:
        check(receipt and receipt["status"] == "accepted", seed)
    else:
        check(all(a[k] == b[k] for k in ("points", "winner", "reason", "tick", "remaining")), seed)


def audit_live(lab):
    traces = load(ROOT / "call-traces.jsonl.gz")
    rows = load(ROOT / "live-calls.jsonl")
    check(len(rows) == len(traces) == len(CASES), "Missing live decision")
    results = {}
    for key, live, trace in zip(CASES, rows, traces):
        old = lab[CASES[key][0]]
        audit_pair(trace, old["seed"], 0, key)
        check(trace["changed"] and live["before"]["tick"] == trace["review"] - 1, key)
        check(all(live[k] == trace[k] for k in ("key", "prefix", "receipt", "review", "group", "seed")), key)
        check(live["replay"] == live["results"][1]["digest"], key)
        for i, end in enumerate(trace["outcomes"]):
            check(live["choice"][i]["tactic"] == end["choice"], key)
            check(all(end[k] == v for k, v in live["results"][i].items() if k != "controlMargin"), key)
            last = end["changes"][-1]
            check((last["t"], last["points"], last["present"]) == (end["tick"], end["points"], end["remaining"]), key)
            for item in end["reviews"]:
                check(item["t"] % 100 == 20 and trace["review"] <= item["t"] <= end["tick"], key)
                if item.get("report"):
                    seen, arrives = item["report"][2:4]
                    check(seen <= arrives <= item["t"], key)
            # The Ridge example changed rule versions. Compare only the two v8 cases.
            if key != "wing":
                for period in ("midpoint", "results"):
                    check(all(old[period][i][k] == v for k, v in live[period][i].items() if k != "digest"), key)
        results[key] = [[end["points"], end["changes"][-1]["guard"]] for end in trace["outcomes"]]
    return results


def audit_repeat(rows):
    check(len(rows) == 48, "Expected 24 starts with both sides")
    counts = {k: Counter() for k in CASES}
    for i, r in enumerate(rows):
        seat = i % 2
        key = list(CASES)[i//2 % 3]
        check(i == r["i"], i)
        audit_pair(r, 68900000+i//2, seat, key)
        c = counts[key]
        c["pairs"] += 1
        c[r.get("receipt", {}).get("status", "notEligible")] += 1
        c["changed"] += int(r["changed"])
        a, b = (stats(dict(x, seat=seat)) for x in r["outcomes"])
        c["betterResult"] += int(b[0] > a[0])
        c["worseResult"] += int(b[0] < a[0])
        c["betterMargin"] += int(b[1] > a[1])
        c["worseMargin"] += int(b[1] < a[1])
        c["netMargin"] += b[1] - a[1]
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path, help="Archive fresh repeat logs, once")
    args = parser.parse_args()
    lab = audit_lab()
    out = dict(cases=len(lab), flipped=[k for k, r in lab.items() if r["flipped"]],
               reversed=[k for k, r in lab.items() if r["midpointDelta"] * r["endDelta"] < 0],
               live=audit_live(lab))
    if args.files:
        rows = sorted((r for f in args.files for r in load(f)), key=lambda r: r["i"])
        out["repeat"] = audit_repeat(rows)
        raw = "".join(json.dumps(r, separators=(",", ":"))+"\n" for r in rows)
        with REPEATS.open("xb") as f:
            f.write(gzip.compress(raw.encode(), mtime=0))
    elif REPEATS.exists():
        out["repeat"] = audit_repeat(load(REPEATS))
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
