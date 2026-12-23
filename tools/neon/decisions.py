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


MENUS = ROOT / "center-menus.jsonl.gz"
LATER = ROOT / "center-orders.jsonl.gz"


def audit_center(trials, menus, later):
    primary = next(r for r in load(ROOT / "call-traces.jsonl.gz") if r["key"] == "link")
    prior = [primary] + [r for r in trials if r["key"] == "link"]
    check(len(later) == 16 and len(prior) == len(menus) == 17, "Incomplete center requests")
    counts = Counter()
    for i, (raw, case) in enumerate(zip(prior, menus)):
        seed, seat = raw["seed"], raw["seat"]
        label = (seed, seat)
        check((case["seed"], case["seat"]) == label and raw["receipt"] == case["receipt"], label)
        reviews = {v["t"]: v for v in case["reviews"]}
        check(len(reviews) == len(case["reviews"]) and 1120 in reviews, label)
        check(all(720 <= k <= 1520 and k % 100 == 20 for k in reviews), label)
        first = reviews[1120]
        check(first["slot"] == case["receipt"]["slot"] and case["receipt"]["normal"] in first["ids"], label)
        check(len(first["orders"]) == len(set(first["ids"])) == len(first["ids"]), label)
        check("combine" in first["both"] and ("combine" in first["ids"]) == (i == 0), label)
        if i == 0:
            continue
        can_move = [u for u in first["latest"] if u["free"]]
        check(len(can_move) == 1 and can_move[0]["id"] == f"side{seat}_5" and not can_move[0]["incoming"], label)
        if "combine" in first["aged"]:
            check(first["duty"] == "continue" and first["ids"] == ["continue"] and
                  "combine" not in first["reinforce"] and 0 <= can_move[0]["age"] < 400, label)
            counts["recent"] += 1
            counts[f'age{can_move[0]["age"]}'] += 1
        else:
            check(first["duty"] == "protect" and "combine" in first["reinforce"] and
                  all(len(a) == 1 and a[0][:2] == [4+10*seat, "cover"] for a in first["orders"]), label)
            counts["protect"] += 1
        # Through the first acceptance, declines leave the same world and legal choices as the single call.
        run = later[i-1]
        check((run["seed"], run["seat"]) == label and run["group"] == raw["group"], label)
        orders, receipts = run["orders"], run["receipts"]
        check(2 <= len(orders) == len(receipts) <= 5 and receipts[0] == raw["receipt"], label)
        for j, (order, reply) in enumerate(zip(orders, receipts)):
            t = 1120 + j * 100
            check(order == {"tick": t-99 if j else t, "group": raw["group"], "order": raw["order"]}, label)
            check((reply["source"], reply["tick"], reply["unit"], reply["slot"], reply["request"]) ==
                  (j, t, 1+10*seat, first["slot"], "ask-combine"), label)
            done = j == len(orders)-1
            if t not in reviews:
                check(done and reply["status"] == "unavailable" and not reply.get("normal"), label)
                continue
            menu = reviews[t]
            check(menu["slot"] == first["slot"] and reply.get("normal") in menu["ids"], label)
            possible = "combine" in menu["ids"]
            check(reply["status"] == ("accepted" if possible else "refused") and (done or not possible), label)
        stop = receipts[-1]["status"]
        if stop == "refused":
            check(len(orders) == 5, label)
            stop = "expired"
        check(run["stop"] == stop and receipts[-1]["tick"] < run["tick"] <= 3600, label)
        check(run["review"] == (receipts[-1]["tick"] if stop == "accepted" else 0), label)
        counts[stop] += 1
        base = raw["outcomes"][0]
        a, b = stats(dict(base, seat=seat)), stats(run)
        check(len(run["remaining"]) == 2 and all(0 <= n <= 1500 for n in run["remaining"]), label)
        if run["review"]:
            counts[f'at{run["review"]}'] += 1
            counts["rescued"] += int(b[0] > a[0])
            counts["cost"] += int(b[0] < a[0])
        else:
            check(all(run[k] == base[k] for k in ("tick", "winner", "points", "remaining", "reason")), label)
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
    if REPEATS.exists():
        out["center"] = audit_center(load(REPEATS), load(MENUS), load(LATER))
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
