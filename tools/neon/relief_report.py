"""Replay comparisons on the same formation controls, plus fresh transfers.

No filtering on the result or on whether an attempted handback succeeded.
The trigger and arrival tests use own-army information only.
"""
import argparse
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
from statistics import median

from handback_report import TARGET as PRIOR, check_rows
from orders_report import WEST
from qualify import ROOT, check, compare, load, stats, summary

RELIEF = ROOT / "relief-runs.jsonl.gz"
FRESH = ROOT / "reinforcement-runs.jsonl.gz"
CALLS = ("unassisted", "early", "atLoss")
DELETIONS = ("only9", "onLoss")
PLAN = ("delegate", "only2", *DELETIONS, "standTogether", "release2")
RIVALS = ("daring-v1", "disciplined-v1", "maneuvering-v1", "economical-v1")


def receipt(row, seat, group, when, action="supply-center"):
    check(row["id"] == f"side{seat}_{group}" and row["when"] == when and row["order"] == action, row)
    check(type(row["ok"]) is bool and row["ok"] == (row["error"] is None), row)
    if not row["ok"]:
        return []
    return [dict(group=row["id"], order=action, tick=when+1)]


def verify_relief(data):
    original = load(WEST)
    prior = load(PRIOR)
    check_rows(prior, original)
    expected = [r for r in prior if r["arm"] == "lossRelease"]
    controls = [r for r in original[12:] if r["arm"] == "spears"]
    check(len(data) == len(expected)*3 == 36, "Missing relief arms")
    for i, old in enumerate(expected):
        seed, seat = old["seed"], old["seat"]
        for j, mode in enumerate(CALLS):
            r = data[i*3+j]
            key = (seed, seat, mode)
            check((r["seed"], r["seat"], r["call"]) == key, "Relief schedule")
            check(r["opponent"] == old["opponent"] and r["root"] == controls[i]["root"], key)
            base = controls[i]["sent"]
            hit = r["atLoss"]
            check(520 < hit["tick"] < r["held"]["tick"] and 0 <= hit["main"] <= 160, key)
            check(re.fullmatch("[0-9a-f]{16}", r["triggerDigest"]), key)
            if mode == "unassisted":
                check(r["request"] is None and hit["tick"] == old["when"] and r["triggerDigest"] == old["prefix"], key)
                check(r["held"]["digest"] == old["original"]["digest"] and
                      r["now"]["result"]["digest"] == old["final"]["digest"], "Cannot replay original")
            else:
                when = 520 if mode == "early" else hit["tick"]
                base = base + receipt(r["request"], seat, 9, when)
            ready = r["arrival"]
            if ready:
                check(hit["tick"] <= ready["tick"] < r["held"]["tick"] and ready["ready"] is True, key)
                check(100 <= ready["inside"] <= ready["replacement"] <= 200 and ready["post"] == 1, key)
                check(ready["main"] <= hit["main"] and ready["inside"] <= r["peakBeforeHandover"] <= 200, key)
                check(re.fullmatch("[0-9a-f]{16}", r["readyDigest"]), key)
            else:
                check(r["readyDigest"] is None and r["wait"]["handover"] is None, key)
            for case in ("held", "now", "wait"):
                t = hit if case == "now" else ready if case == "wait" else None
                end = r[case]["result"] if case != "held" else r["held"]
                stats(dict(end, seat=seat))
                check(0 <= end["relief"] <= 200 and 0 <= end["spears"] <= 160 and
                      end["spears"]+end["relief"] <= end["army"] <= 1500, key)
                extra = []
                if t:
                    ack = r[case]["handover"]
                    extra = receipt(ack, seat, 2, t["tick"], "release")
                    back = ack["rejoined"]
                    check(back is None or t["tick"] < back <= end["tick"] and back % 100 == 20, key)
                    check(end["spears"] <= t["main"], key)
                if not extra:
                    check(end == r["held"], "Failed call changed battle")
                check(end["orders"] == base+extra, (key, "Wrong tape"))


def panel(rows, ref):
    return {**summary(rows), "vsControl": compare(rows, ref),
            "centerLeft": sum(r["spears"] for r in rows), "replacementLeft": sum(r["relief"] for r in rows),
            "armyLeft": sum(r["army"] for r in rows),
            "lostGroup": sum(not r["spears"] for r in rows)}


def summarize(data):
    verify_relief(data)
    by = defaultdict(list)
    observations = {}
    for r in data:
        for k in ("held", "now", "wait"):
            outcome = r[k] if k == "held" else r[k]["result"]
            by[r["call"], k].append(dict(outcome, seed=r["seed"], seat=r["seat"]))
    for call in CALLS:
        games = [r for r in data if r["call"] == call]
        arrived = [r for r in games if r["arrival"]]
        elapsed = [r["arrival"]["tick"] - r["atLoss"]["tick"] for r in arrived]
        values = {k: panel(by[call, k], by["unassisted", "held"]) for k in ("held", "now", "wait")}
        observations[call] = {"arrivals": len(arrived), "medianDelayTicks": median(elapsed) if elapsed else None,
                              "tooLate": sum(not r["arrival"]["main"] for r in arrived),
                              "refused": sum(not r["wait"]["handover"]["ok"] for r in arrived),
                              "vsWait": compare(by[call, "now"], by[call, "wait"]), **values}
    return observations


def independent(rows, previous):
    verify_relief(previous)
    check(len(rows) == 24+96, "Incomplete reinforcement study")
    jobs = iter(rows)
    by, old = defaultdict(list), defaultdict(list)
    controls = {(r["seed"], r["seat"]): r for r in previous if r["call"] == "unassisted"}
    for i in range(14):
        before = i < 6
        seed = 68930000+i if before else 68940000+i-6
        opponent = RIVALS[i//3 if before else (i-6)//2]
        for seat in range(2):
            common = set()
            for arm in DELETIONS if before else PLAN:
                r = next(jobs)
                name = seed, seat, opponent, arm
                check((r["seed"], r["seat"], r["opponent"], r["arm"]) == name, "Schedule changed")
                common.add((r["root"], r["initialPost"]))
                check(re.fullmatch(r"[a-f0-9]{16}", r["root"]), name)
                if before:
                    check(r["root"] == controls[seed, seat]["root"], "Old prefix mismatch")
                tape = []
                t = r["atLoss"]
                check(t is None or 520 < t < r["tick"], name)
                if arm in ("only2", "standTogether", "release2"):
                    tape.append((520, 2, "supply-center"))
                if arm == "only9":
                    tape.append((520, 9, "supply-center"))
                if t and arm in ("onLoss", "standTogether", "release2"):
                    tape.append((t, 9, "supply-center"))
                if t and arm == "release2":
                    tape.append((t, 2, "release"))
                sent = []
                for order, spec in zip(r["orders"], tape, strict=True):
                    sent.extend(receipt(dict(order, id=order["group"], when=order["tick"]), seat, spec[1], spec[0], spec[2]))
                    check(0 <= order["n"] <= 200 and type(order["assigned"]) is bool, name)
                check(sent == r["tape"], "Missing control")
                check(r["firstHalf"] is None or r["entered"] is not None and
                      520 < r["entered"] <= r["firstHalf"] <= r["tick"], name)
                check(len(r["control"]) == 5 and all(0 <= v <= r["tick"]-520 for v in r["control"]), name)
                check(0 <= r["main"] <= 200 and 0 <= r["relief"] <= 200 and
                      r["main"]+r["relief"] <= r["army"] <= 1500, name)
                stats(r)
                (old if before else by)[arm].append(dict(r, spears=r["main"]))
            check(len(common) == 1, "Diverged before the first order")
    for arm in ("standTogether", "release2"):
        for r, b in zip(by[arm], by["only2"], strict=True):
            check(b["atLoss"] == r["atLoss"] and (b["atLoss"] or r["digest"] == b["digest"]), arm)
    for r, b in zip(by["onLoss"], by["delegate"], strict=True):
        check(b["atLoss"] == r["atLoss"] and (b["atLoss"] or r["digest"] == b["digest"]), "Changed trigger")
    result = {}
    for name, block in by.items():
        calls = [o for g in block for o in g["orders"] if o["group"].endswith("_9")]
        result[name] = {**panel(block, by["delegate"]), "vsOneOrder": compare(block, by["only9"]),
                        "ordered": len(calls), "alreadyDeployed": sum(o["assigned"] for o in calls),
                        "arrivals": sum(g["firstHalf"] is not None for g in block),
                        "winsByOpponent": [sum(r["winner"] == r["seat"] for r in block
                                                if r["opponent"] == enemy) for enemy in RIVALS],
                        "deltaControlTicks": [sum(a["control"][j]-b["control"][j]
                                                  for a, b in zip(block, by["delegate"])) for j in range(5)]}
    reference = [dict(r["held"], seed=r["seed"], seat=r["seat"]) for r in controls.values()]
    return {"old": {k: panel(v, reference) for k, v in old.items()}, "fresh": result}


def save(path, rows):
    with path.open("xb") as f:
        content = "".join(json.dumps(row, separators=(",", ":"))+"\n" for row in rows)
        f.write(gzip.compress(content.encode(), mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--relief", type=Path)
    parser.add_argument("--extra", type=Path)
    args = parser.parse_args()
    data = load(args.relief or RELIEF)
    result = {"relief": summarize(data)}
    if args.extra or FRESH.is_file():
        extra = load(args.extra or FRESH)
        result["deletions"] = independent(extra, data)
        if args.extra:
            save(FRESH, extra)
    if args.relief:
        save(RELIEF, data)
    print(json.dumps(result, indent=2))
