"""Verify that one conditional player order can replace a human watching every tick.
Check the predeclared fresh schedule including both directions and every failure."""
from collections import Counter
import argparse
import json
from pathlib import Path
import re
from statistics import median

from qualify import ROOT, check, compare, load, stats, summary
from relief_report import RIVALS, FRESH as ARCHIVE

TARGET = ROOT / "standing-runs.jsonl.gz"
PAIRED = ("manual", "standing")
ARMS = ("delegate", "early", "standing")


def signal(r):
    events = r["events"]
    seat = r["seat"]
    tag = (r["seed"], seat)
    check(len(events) > 0 and events[0]["at"] == 521, tag)
    sequence = [e["status"] for e in events]
    check(sequence in (
        ["waiting", "called", "sent", "arrived"],
        ["waiting", "called", "sent", "interrupted"],
        ["waiting", "called", "sent", "expired"],
        ["waiting", "called", "covered"],
        ["waiting", "called", "refused"],
        ["waiting", "expired"],
        ["refused"],
    ), tag)
    time = 520
    for e in events:
        check(e["source"] == 0 and e["unit"] == seat*10+8 and e["post"] == 1, tag)
        check(time < e["at"] <= r["tick"], tag)
        time = e["at"]
    if "called" not in sequence:
        check(r["elapsed"] == 0 and "from" not in r, tag)
        return
    witness = events[1]["signal"]
    size = [200, 200, 200, 150, 150, 100, 100, 100, 200, 100]
    index = witness["unit"]-seat*10
    check(0 <= index < 10 and index != 8, tag)
    left, inside = witness["left"], witness["inside"]
    check(0 < left <= size[index]*4//5 and left >= inside >= (left+1)//2, tag)
    check(events[1]["at"] == witness["tick"] == events[2]["at"]-1, tag)
    check(all(e.get("signal") == witness for e in events[1:]), tag)
    if "sent" not in sequence:
        check(r["elapsed"] == 0 and "from" not in r, tag)
        return
    n = events[2]["sent"]
    check(0 < n <= 200 and events[3]["sent"] == n and r["from"] in range(5), tag)
    if sequence[-1] == "arrived":
        check(n >= events[3]["inside"] >= (n+1)//2, tag)
        check(r["elapsed"] >= events[3]["at"] - witness["tick"], tag)


def verify(data):
    # The earlier loss signal selected the center spears by name. This time
    # the game itself selects a defender using only friendly field reports.
    old = [r for r in load(ARCHIVE) if r["arm"] == "onLoss"]
    check(len(old) == 28 and len(data) == 104, "Expected 56 controls and 48 fresh games")
    for index in range(44):
        prior = index < 28
        if prior:
            ref = old[index]
            seed, seat, opponent = (ref[k] for k in ("seed", "seat", "opponent"))
            rows, arms = data[2*index:2*index+2], PAIRED
        else:
            i = index-28
            seed, seat, opponent = 68970000+i//2, i%2, RIVALS[i//4]
            rows, arms = data[56+3*i:59+3*i], ARMS
        for arm, r in zip(arms, rows, strict=True):
            key = (seed, seat, opponent, arm)
            check(tuple(r[k] for k in ("seed","seat","opponent","arm")) == key, key)
            stats(r)
            check(all(re.fullmatch("[0-9a-f]{16}", r[k]) for k in ("root","final")), key)
            check(r["root"] == rows[0]["root"], key)
            check(r["initialPost"] == rows[0]["initialPost"], key)
            check(len(r["control"]) == 5 and all(0 <= n <= r["tick"]-520 for n in r["control"]), key)
            check(0 <= r["main"] <= 200 and 0 <= r["relief"] <= 200 and
                  r["main"] + r["relief"] <= r["army"] <= 1500, key)
            if arm == "standing":
                signal(r)
            else:
                check(not r["events"], key)
            expected = [] if arm == "delegate" else [{
                "tick": ref["atLoss"]+1 if arm == "manual" else 521,
                "group": f"side{seat}_9",
                "order": "reinforce-center" if arm == "standing" else "supply-center",
            }]
            check(r["tape"] == expected, key)
            if prior:
                check(all(r[k] == ref[k] for k in ("root","initialPost","tick","control","winner","points",
                                                         "main","relief","army","reason")), key)
                check(re.fullmatch("[0-9a-f]{16}", r["prefix"]), key)
                if arm == "manual":
                    check(r["digest"] == ref["digest"], key)
                else:
                    check(all(r[k] == rows[0][k] for k in ("prefix","final","elapsed")), key)
                    check([e["at"] for e in r["events"]] ==
                          [521,ref["atLoss"],ref["atLoss"]+1,ref["firstHalf"]], key)
                    check(r["events"][-1]["status"] == "arrived", key)


def report(data):
    verify(data)
    fresh = data[56:]
    groups = {a: [r for r in fresh if r["arm"] == a] for a in ARMS}
    reference = groups["delegate"]
    out = {"reproduced": len(data[:56])//2}
    for arm, rows in groups.items():
        out[arm] = {
            **summary(rows), "vsDelegating": compare(rows, reference),
            "centerSpears": sum(r["main"] for r in rows),
            "helpers": sum(r["relief"] for r in rows),
            "army": sum(r["army"] for r in rows),
            "heldTicks": [sum(r["control"][i] for r in rows) for i in range(5)],
            "changed": [[r["seed"],r["seat"],a["points"],r["points"]] for a,r in zip(reference,rows)
                        if r["winner"] != a["winner"]],
            "winsByOpponent": {foe: sum(stats(r)[0] == 1 for r in rows if r["opponent"] == foe)
                               for foe in RIVALS},
        }
    results = groups["standing"]
    out["vsEarly"] = compare(results, groups["early"])
    out["events"] = Counter(r["events"][-1]["status"] for r in results)
    delay = [(e["at"]-e["signal"]["tick"])/20 for r in results
             for e in r["events"] if e["status"] == "arrived"]
    out["medianDelay"] = median(delay) if delay else None
    out["origin"] = Counter(r.get("from") for r in results)
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("runs", nargs="*", type=Path)
    print(json.dumps(report([r for path in p.parse_args().runs or [TARGET] for r in load(path)]), indent=2))
