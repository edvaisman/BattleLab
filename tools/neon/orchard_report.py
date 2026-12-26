"""Check the six original runs and the registered two-seat extension.
Retain unattended, declined and blocked requests in the denominator.
"""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re

from qualify import ROOT, check, load

FILE = ROOT / "orchard-runs.jsonl.gz"
ARMS = (None, "ask-near", "ask-spread")
OUTCOME = ("physical", "alive", "winner", "reason", "tick", "control")


def same(a, b):
    return all(a[k] == b[k] for k in OUTCOME)


def audit(rows):
    check(len(rows) == 6 + 16 * 2 * 4, "Wrong number of games")
    it = iter(rows)
    results = {}
    for seed in [102960200, *range(68960040, 68960056)]:
        example = seed == 102960200
        for seat in [0] if example else [0, 1]:
            for team in ("orchard", "grove"):
                ref = None
                for request in ARMS if team == "orchard" or example else [None]:
                    row = next(it)
                    k = seed, seat, team, request
                    check(tuple(row[x] for x in ("seed", "seat", "key", "request")) == k, k)
                    for key in ("prefix", "physical"):
                        check(re.fullmatch(r"[0-9a-f]{16}", row[key]), k)
                    check(row["tick"] > 420 and row["winner"] in (0, 1, 2) and row["reason"], k)
                    check(len(row["alive"]) == 4 and all(type(n) is int and 0 <= n <= 10 for n in row["alive"]), k)
                    check(len(row["control"]) == 2 and all(type(p) is int and 0 <= p <= row["tick"] // 20
                                                           for p in row["control"]), k)
                    check(all(re.fullmatch(("m" if seat else "v") + "_[1-4]", unit)
                              for unit, _ in row["orders"]), k)
                    t = row["firstMotion"]
                    check((t is None and row["farthest"] <= .01) or
                          (t is not None and 420 <= t < row["tick"] and row["farthest"] >= .01), k)
                    if not request:
                        ref = row
                        check(row["status"] == "delegated" and row["normal"] is None and t is None, k)
                    else:
                        check(ref["prefix"] == row["prefix"] and row["normal"] == ref["tactic"], k)
                        status = row["status"]
                        check(status in ("blocked", "refused", "accepted"), k)
                        if status == "accepted":
                            check(row["tactic"] == request.removeprefix("ask-"), k)
                        elif status == "refused":
                            check(row["normal"] == "continue" and row["tactic"] == "continue", k)
                        else:
                            check(row["tactic"] is None, k)
                        if status != "accepted" or ref["tactic"] == row["tactic"]:
                            check(same(ref, row) and ref["orders"] == row["orders"] and t is None, k)
                    results[k] = row
    # Full reciprocity, including positions and velocities. A physical equality
    # here does not require the two armies' hidden memories to be identical.
    for s, when in [(102960200, 690), (68960051, 455)]:
        hold, spread = (results[s, 0, "orchard", a] for a in (None, "ask-spread"))
        other = results[s, 0, "grove", None]
        check(hold["orders"] == [["v_3", "anchor"]] and spread["orders"] == [["v_3", "sweep"]], s)
        check(same(other, spread) and spread["firstMotion"] == when, s)
        check(hold["winner"] == int(s == 102960200) and spread["winner"] == 1-hold["winner"], s)
        if s == 102960200:
            check(same(hold, results[s, 0, "grove", "ask-near"]), "Reverse the original decision")
    fresh = [(s, a) for s in range(68960040, 68960056) for a in (0, 1)]
    base = [results[s, a, "orchard", None] for s, a in fresh]
    report = {}
    for label, team, action in [("original", "grove", None), ("delegate", "orchard", None),
                                ("near", "orchard", "ask-near"), ("spread", "orchard", "ask-spread")]:
        games = [results[s, a, team, action] for s, a in fresh]
        flips = [[g["seed"], g["seat"], b["winner"], g["winner"]] for g, b in zip(games, base)
                 if g["winner"] != b["winner"]]
        report[label] = dict(games=len(games), status=Counter(g["status"] for g in games),
                             wins=sum(g["winner"] == g["seat"] for g in games),
                             draws=sum(g["winner"] == 2 for g in games),
                             left=sum(sum(g["alive"]) for g in games),
                             ordersChanged=sum(g["orders"] != b["orders"] for g, b in zip(games, base)),
                             physicallyChanged=sum(not same(g, b) for g, b in zip(games, base)),
                             flips=flips)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path)
    args = parser.parse_args()
    runs = load(args.input or FILE)
    report = audit(runs)
    if args.input:
        if FILE.exists():
            check(load(FILE) == runs, "Runs changed")
        else:
            with FILE.open("xb") as f:
                f.write(gzip.compress(args.input.read_bytes(), mtime=0))
    print(json.dumps(report, indent=2))
