"""Audit #14 and the paired player intervention. Run with fresh school.ts
rows to create the archive, or without arguments to recheck it."""
import argparse
from hashlib import sha256
import gzip
import json
from math import isfinite
from pathlib import Path
import re

from qualify import ROOT, check, load

ASSIGNMENTS = [
    ("scripted", "scripted"), ("scripted", "school"), ("school", "scripted"),
    ("school", "school"), ("original", "original"), ("original", "school"), ("school", "original"),
]
MAPS = ["neon_four_bells_standard", "v3_court", "neon_lantern_relay", "neon_salt_plain_standard"]
ARCHIVE = ROOT / "school-14-runs.jsonl.gz"


GROUPS = [("bell_s1", "bell_n1"), ("side0_1", "side1_1"), ("lum_sprint", "cob_runners"), ("sp_a1", "sp_b1")]
ARMS = ["baseline", "fixed_gen_trained_cmd", "trained_gen_fixed_cmd", "trained_gen_trained_cmd"]


def check_source():
    source = gzip.decompress((ROOT / "school-14.json.gz").read_bytes())
    check(sha256(source).hexdigest() == "1c00339d502e39854eef2ce3b32c01c60b22e563c256e6c6b03803e229a34572",
          "Changed school bundle")
    net = json.loads(source)
    check([sum(map(len, net[k].values())) for k in ("general", "commander")] == [32243, 13587], "Widths")
    cases = load(ROOT / "school-14-reference.jsonl")
    check(len(cases) == 24, "Incomplete interruption test")
    for i, row in enumerate(cases):
        check(row["seed"] == 89850000 + i % 6 and row["scenario"] == MAPS[i % 6 // 2], row)
        check(row["arm"] == ARMS[i//6] and row["interruptTick"] == [220, 280, 240, 300, 220, 260][i%6], row)
        check(re.fullmatch("[0-9a-f]{16}", row["digest"]) and row["ticks"] > row["interruptTick"], row)
        check(row["interruptionsTriggered"] == 1 and row["winner"] in (0, 1, 2), row)
    return [sum(r["winner"] == 0 for r in cases[i:i+6]) for i in range(0, 24, 6)]


def verify(row, i, held):
    seed, army, roles = 68910000 + i//14, i//7 % 2, ASSIGNMENTS[i % 7]
    check(row["seed"] == seed and row["seat"] == army and row["hold"] is held, row)
    check(row["group"] == GROUPS[i//14 % 4][army], row)
    check(row["scenario"] == MAPS[i//14 % 4] and (row["hq"], row["field"]) == roles, row)
    check(row["winner"] in (0, 1, 2) and row["reason"] and row["ticks"] >= 420, row)
    check(row["accepted"] is held and row["released"] is held and row["locked"] == 160 * held, row)
    for name in ("prefix", "digest"):
        check(re.fullmatch("[0-9a-f]{16}", row[name]), name)
    for name in ("activeAt", "orderedAt"):
        t = row[name]
        check(t == 0 or (420 <= t <= row["ticks"] and t % 100 == 20), name)
    check(not row["orderedAt"] or 0 < row["activeAt"] <= row["orderedAt"], row)
    e = row["effect"]
    check(e["zones"] == (4 if i//14 % 4 == 0 else 1) and isfinite(e["x"]) and isfinite(e["z"]), e)
    check(e["lost"] == 0 or 380 < e["lost"] <= row["ticks"], e)
    check(not e["atObjective"] or e["atObjective"] >= 400, e)
    check(not e["heldObjective"] or 0 < e["atObjective"] <= e["heldObjective"], e)
    for key in ("firstMove", "heldObjective", "atObjective"):
        t = e[key]
        check(t == 0 or (380 < t <= row["ticks"] and (not e["lost"] or t < e["lost"])), key)


def count(rows):
    return dict(games=len(rows), wins=sum(r["winner"] == r["seat"] for r in rows),
                draws=sum(r["winner"] == 2 for r in rows),
                onRoster=sum(r["activeAt"] == 420 for r in rows),
                newOrder=sum(r["orderedAt"] > 0 for r in rows),
                **{k: sum(r["effect"][k] > 0 for r in rows)
                   for k in ("firstMove", "atObjective", "heldObjective")})


def audit(rows):
    check(len(rows) == 112, "Expected 112 pairs")
    pairs = []
    for i, row in enumerate(rows):
        check(row["i"] == i, i)
        a, b = row["pair"]
        for held, r in enumerate((a, b)):
            verify(r, i, bool(held))
        check(a["group"] == b["group"] and a["prefix"] == b["prefix"] and a["digest"] != b["digest"], i)
        pairs.append((a, b))
    report = {}
    for j, roles in enumerate(ASSIGNMENTS):
        base, hold = zip(*pairs[j::7])
        report["/".join(roles)] = {"normal": count(base), "held": count(hold)}
    held = [b for a, b in pairs]
    return {"reference": check_source(), "arms": report, "normal": count([a for a, b in pairs]), "held": count(held),
            "lostLead": sum(bool(a["effect"]["heldObjective"]) and not b["effect"]["heldObjective"] for a,b in pairs),
            "gainedLead": sum(not a["effect"]["heldObjective"] and bool(b["effect"]["heldObjective"]) for a,b in pairs),
            "withoutNewOrder": count([b for b in held if not b["orderedAt"]])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path)
    args = parser.parse_args()
    rows = sorted((r for p in args.files for r in load(p)), key=lambda r: r["i"]) if args.files else load(ARCHIVE)
    report = audit(rows)
    if args.files:
        raw = "".join(json.dumps(r, separators=(",", ":"))+"\n" for r in rows)
        with ARCHIVE.open("xb") as f:
            f.write(gzip.compress(raw.encode(), mtime=0))
    print(json.dumps(report, indent=2))
