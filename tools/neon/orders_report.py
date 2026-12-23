"""Check BattleLab's order experiments against the complete player order tapes."""
import argparse
import gzip
import json
from pathlib import Path
import re

from qualify import ROOT, check, compare, load, stats, summary

WEST = ROOT / "west-orders.jsonl.gz"
TIMING = ROOT / "timed-orders.jsonl"
BRANCHES = ("delegate", "west", "spears", "both", "center", "stack")
DEV = "t9-div-west-cav-02"
TIMED = {"reserve": (101000003, 10, 401, "hold", 1301, "supply-east", "t9-res-delayed-cav-02"),
         "depot": (101000001, 2, 701, "supply-south", 1501, "supply-center", "t9-ret-depot-pull-01")}


def hunt():
    source = json.loads((ROOT / "hunt.json").read_text())
    matched = {}
    for kind in ("devEvaluations", "sealedFresh", "sealedRoleSwaps", "sealedAdaptive"):
        jobs = source[kind]
        check(len(jobs) == (6 if kind == "devEvaluations" else 3), kind)
        for r in jobs:
            name = r["recipeId"], r["seed"]
            check(name not in matched and r["reachedTerminal"] and all(r["leakageAudit"].values()), name)
            ref, pick, alternative = (r[k] for k in ("baseline", "candidate", "cheaperExplanation"))
            for b in (ref, pick, alternative):
                check(b["reachedTerminal"] and not b["refusedCount"], name)
                check(b["acceptedCount"] == len(b["orders"]) and all(o["accepted"] for o in b["orders"]), name)
                stats(dict(b["terminal"], seat=r["side"]))
            for k, left, right, phase in [
                ("midpointMarginDelta", pick, ref, "midpoint"), ("terminalMarginDelta", pick, ref, "terminal"),
                ("vsCheaperTerminalDelta", pick, alternative, "terminal")]:
                check(r[k] == left[phase]["controlMargin"] - right[phase]["controlMargin"], name)
            check(r["midpointToTerminalReversed"] == (r["midpointMarginDelta"]*r["terminalMarginDelta"] < 0), name)
            matched[name] = r
    return matched


def check_time(rows, data):
    arms = ["candidate", "cheaperExplanation", "baseline", "held", "released"]
    check(len(rows) == 2*len(arms), "Missing timed trials")
    for r, (k, role) in zip(rows, ((k, a) for k in TIMED for a in arms)):
        seed, unit, tick, first, next_tick, direct, name = TIMED[k]
        check((r["seed"], r["key"], r["arm"]) == (seed, k, role), k)
        tape = []
        if role != "baseline":
            tape.append(dict(tick=tick, group=f"side0_{unit}", order=direct if role == "cheaperExplanation" else first))
        if role in ("candidate", "released"):
            tape.append(dict(tick=next_tick, group=f"side0_{unit}", order=direct if role == "candidate" else "release"))
        check(r["orders"] == tape, k)
        stats(dict(r, seat=0))
        if role in arms[:3]:
            ref = data[name, seed][role]["terminal"]
            check(all(r[f] == ref[f] for f in ("points", "tick", "reason", "digest", "winner")), (name, role))


def check_west(rows, data):
    check(len(rows) == 14 * len(BRANCHES), "Expected all 84 orders trials")
    for i in range(14):
        seed = [101000002, 101850001][i] if i < 2 else 68930000+(i-2)//2
        seat = 0 if i < 2 else i % 2
        rival = "daring-v1" if i < 8 else "disciplined-v1"
        games = rows[i*6:i*6+6]
        check(len(set(g["root"] for g in games)) == 1 and re.fullmatch(r"[0-9a-f]{16}", games[0]["root"]), i)
        for r, arm in zip(games, BRANCHES):
            key = (seed, seat, rival, arm)
            check((r["seed"], r["seat"], r["opponent"], r["arm"]) == key, key)
            tape = []
            if arm in ("both", "west", "stack", "center"):
                place = "west" if arm in ("both", "west") else "center"
                tape.append(dict(tick=521, group=f"side{seat}_8", order=f"supply-{place}"))
            if arm in ("both", "spears", "stack"):
                tape.append(dict(tick=521, group=f"side{seat}_2", order="supply-center"))
            check(r["sent"] == tape and 1800 < r["tick"] <= 3600, key)
            stats(r)
            check(0 <= r["alive"][0] <= 100 and 0 <= r["alive"][1] <= 200, key)
            check([c["tick"] for c in r["checks"]] == [t for t in [525,620,920,1200,1800,2400] if t <= r["tick"]], key)
            check([v[0] for v in r["replies"]] == list(range(620, r["tick"]+1, 100)), key)
            for tick, seen, _, _, recipients, _ in r["replies"]:
                for signal in seen:
                    tag, sender, observed = signal.split("-")
                    check(tag == "report" and int(sender)//10 == 1-seat and 0 <= tick-int(observed) < 120, key)
                check(all(a[0].startswith(f"side{1-seat}_") for a in recipients), key)
            if i < 2 and arm in ("both", "delegate", "center"):
                role = {"delegate":"baseline", "both":"candidate", "center":"cheaperExplanation"}[arm]
                fixture = data[DEV, seed]
                check(fixture["preDecisionDigest"] == r["root"], key)
                check(fixture[role]["midpoint"]["controlMargin"] == r["checks"][4]["margin"], key)
                end = fixture[role]["terminal"]
                check(all(r[k] == end[k] for k in ("points", "tick", "reason", "digest", "winner")), key)


def report(rows):
    runs = {a: [x for x in rows[12:] if x["arm"] == a] for a in BRANCHES}
    return {a: {**summary(rs),
                "vsWest": compare(rs, runs["west"]), "vsDelegate": compare(rs, runs["delegate"]),
                "vsBoth": compare(rs, runs["both"]),
                "survivors": [sum(r["alive"][i] for r in rs) for i in range(2)]}
            for a, rs in runs.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", type=Path, nargs=2, metavar=("WEST", "TIMING"))
    options = parser.parse_args()
    rows, timing = (load(p) for p in (options.write or (WEST, TIMING)))
    data = hunt()
    check_west(rows, data)
    check_time(timing, data)
    if options.write:
        check(not WEST.exists() and not TIMING.exists(), "Archive already exists")
        raw = lambda rs: "".join(json.dumps(r, separators=(",", ":"), ensure_ascii=False)+"\n" for r in rs).encode()
        with WEST.open("xb") as f:
            f.write(gzip.compress(raw(rows), mtime=0))
        with TIMING.open("xb") as f:
            f.write(raw(timing))
    print(json.dumps(report(rows), indent=2))


if __name__ == "__main__":
    main()
