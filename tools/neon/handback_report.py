"""Check a direct order followed by handback or retreat on 12 existing worlds.

These are interventions on the same starts as west-orders, not a new test set.
Each trial first replays the unmodified order through its archived digest.
"""
import argparse
import gzip
import json
from pathlib import Path
import re
from statistics import median

from orders_report import WEST, check_west, hunt
from qualify import ROOT, check, compare, load, mean, stats, summary

TARGET = ROOT / "handback-runs.jsonl.gz"
ARMS = ("lossRelease", "lossDepot", "clockRelease")


def check_rows(rows, controls):
    check_west(controls, hunt())
    originals = [r for r in controls[12:] if r["arm"] == "spears"]
    check(len(rows) == len(originals) * len(ARMS) == 36, "Incomplete schedule")
    for i, ref in enumerate(originals):
        seed, seat = ref["seed"], ref["seat"]
        group = f"side{seat}_2"
        triplet = rows[3*i:3*i+3]
        for a, b in zip(triplet, ARMS):
            key = seed, seat, b
            check((a["seed"], a["seat"], a["arm"]) == key and a["opponent"] == ref["opponent"], key)
            before, after = a["original"], a["final"]
            check(all(before[k] == ref[k] for k in ("winner", "digest", "tick", "points", "reason")), key)
            check(before["alive"] == ref["alive"][1] and before["all"] == ref["present"][seat], key)
            order = ("supply-south" if seat == 0 else "supply-north") if b == "lossDepot" else "release"
            check(a["order"] == order, key)
            stats(dict(after, seat=seat))
            check(0 <= after["alive"] <= min(200, after["all"]) <= after["all"] <= 1500, key)
            t = a["when"]
            if t is None:
                check(b != "clockRelease" and a["left"] is None and a["prefix"] is None, key)
                check(before["alive"] > 160 and not a["accepted"], key)
            else:
                check(520 < t < min(before["tick"], after["tick"]) <= 3600, key)
                check(0 <= after["alive"] <= a["left"] <= 200 and before["alive"] <= a["left"], key)
                check(t == 1200 if b == "clockRelease" else a["left"] <= 160, key)
                check(re.fullmatch("[0-9a-f]{16}", a["prefix"]), key)
            for field in ("moved", "rejoined", "arrived"):
                check(a[field] is None or t is not None and t < a[field] <= after["tick"], key)
            if a["rejoined"] is not None:
                check(a["rejoined"] % 100 == 20 and order == "release", key)
            if a["accepted"]:
                check(a["error"] is None and a["orders"] == ref["sent"] + [
                    dict(tick=t+1, group=group, order=order)], key)
            else:
                check(a["error"] and a["orders"] == ref["sent"] and after == before, key)
        check(all(triplet[0][k] == triplet[1][k] for k in ("prefix", "left", "when")),
              "Casualty interventions used different snapshots")


def report(rows, controls):
    check_rows(rows, controls)
    base = [r for r in controls[12:] if r["arm"] == "spears"]
    def anchor(arm):
        games = [r for r in controls[12:] if r["arm"] == arm]
        return {**summary(games), "spears": sum(g["alive"][1] for g in games),
                "army": sum(g["present"][g["seat"]] for g in games)}
    data = {arm: anchor(arm) for arm in ("delegate", "spears")}
    for arm in ARMS:
        trials = [a for a in rows if a["arm"] == arm]
        games = [dict(a["final"], seed=a["seed"], seat=a["seat"]) for a in trials]
        active = [a for a in trials if a["accepted"]]
        def latency(field):
            delays = [a[field] - a["when"] for a in active if a[field] is not None]
            return {"n": len(delays), "medianTicks": median(delays) if delays else None,
                    "maxTicks": max(delays, default=None)}
        lives = [a["final"]["alive"] - a["original"]["alive"] for a in trials]
        data[arm] = {**summary(games), "vsDirect": compare(games, base),
                     "accepted": len(active), "meanTick": mean(a["when"] for a in active) if active else None,
                     "spears": sum(g["alive"] for g in games), "army": sum(g["all"] for g in games),
                     "moreSpears": sum(d > 0 for d in lives), "fewerSpears": sum(d < 0 for d in lives),
                     "returnedToCommand": latency("rejoined"), "moved10m": latency("moved"),
                     "reachedDepot": latency("arrived")}
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", type=Path)
    args = parser.parse_args()
    trials = load(args.file or TARGET)
    results = report(trials, load(WEST))
    if args.file:
        with TARGET.open("xb") as stream:
            stream.write(gzip.compress(args.file.read_bytes(), mtime=0))
    print(json.dumps(results, indent=2))
