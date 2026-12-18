"""Verify the old controls, the separate recovery field and the one-order replay.

Generate the compact archive from a fresh experiment directory, or check
the committed results offline. Each row has two listings but one outcome.
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
from collections import Counter
from pathlib import Path

from field_order import SIZES, WEIGHTS, records, verify as verify_original

OLD, NEW = "profiles-v4", "profiles-v6"
ROOT = Path(__file__).resolve().parents[2] / "benchmarks/v3/profiles"
REFERENCE = ROOT / "v4/trained/holds.json"
HASH = "94caaccf33d6f1fc2eef97e750137ab0601f56b46c5874ed9fd726fc5b5c2150"
ROLES = ("pair", "general", "commanders", "rules")
ENDPOINTS = ("pair", "rules")
ARMS = ("normal", "first", "all")
RUNS = {OLD: "field-current", NEW: "field-sync"}
SOURCE = "276bc76da8cec45e40dca16747d41389a1137699"


def sha(content):
    return hashlib.sha256(content).hexdigest()


def stable(obj):
    return json.dumps(obj, sort_keys=True, allow_nan=False, separators=(",", ":")).encode() + b"\n"


def capture(folder):
    # Explicit allow-list. No logs, credentials, browser profiles or local saves.
    raw = {}
    for version, sub in RUNS.items():
        data = raw[version] = {}
        for b in [*SIZES, "shift"]:
            for role in ENDPOINTS if b == "shift" else ROLES:
                key = f"{b}-{role}"
                data[key] = records(folder / sub / (key + ".jsonl"))
    for k in ("first-choice", "player", "replays"):
        raw[k] = records(folder / RUNS[NEW] / (k + ".jsonl"))
    raw["race"] = json.loads((folder / RUNS[NEW] / "race.json").read_bytes())
    return raw


def digest(x):
    assert isinstance(x, str) and re.fullmatch("[0-9a-f]{16}", x)


def finish(result, failed=False):
    a, b = result
    for entry in a, b:
        assert entry["winner"] in (0, 1, 2) and entry["tick"] >= 20
        digest(entry["digest"])
    if not failed:
        assert (a["tick"], a["winner"]) == (b["tick"], b["winner"])
    return a["winner"]


def games(board, base=31000000):
    return [(base + i, side) for i in range(SIZES[board][0]) for side in range(2)]


def validate(row, field, board, role, seed, side, condition=None):
    assert (row["field"], row["board"], row["role"], row["seed"], row["seat"]) == (
        field, board, role, seed, side)
    if "failed" in row:
        assert field == OLD and (role != "pair" or condition)
        failed = row["failed"]
        assert row.get("condition") == condition and failed["version"] == field and failed["seed"] == seed
        assert "motion" in failed["first"] and failed["first"]["motion"]["tick"] >= 0
        finish(failed["result"], True)
        return False
    assert row["weights"] == WEIGHTS and row["people"] == SIZES[board][1]
    assert row["mode"] == ("neural-v2" if role == "pair" else "balanced-v1")
    finish(row["result"])
    assert row["counts"] == (row["result"][0]["tick"] + 80) // 100
    assert len(row["accepted"]) == len(row["reviews"]) == len(row["updates"]) == len(row["history"]) == 2
    for s in (0, 1):
        assert 0 <= row["reviews"][s] <= min(row["counts"], row["accepted"][s])
        digest(row["history"][s])
    digest(row["choices"])
    assert 0 <= row["updates"][0] <= row["counts"] and row["updates"][1] >= 0
    ticks = row["handoffs"]
    assert ticks == sorted(set(ticks)) and all(t % 100 == 20 and t <= row["result"][0]["tick"] for t in ticks)
    assert bool(ticks) == bool(row["transfers"]) and len(ticks) <= row["transfers"] <= row["accepted"][side]
    return True


def summarize(rows, side):
    outcomes = [finish(r["result"]) for r in rows]
    return dict(wdl=[outcomes.count(i) for i in (side, 2, 1-side)],
                accepted=sum(r["accepted"][side] for r in rows),
                fair=sum(r["accepted"][1-side] for r in rows),
                noFairOrder=sum(r["accepted"][1-side] == 0 for r in rows),
                handoffs=sum(r["transfers"] for r in rows))


def teams(records_by_version, field, reference):
    games_by_id, errors, totals = {}, [], {}
    expected = {f"{b}-{role}" for b in SIZES for role in ROLES} | {"shift-pair", "shift-rules"}
    assert set(records_by_version) == expected
    for b in SIZES:
        totals[b] = {}
        for role in ROLES:
            passed = [[], []]
            for row, (seed, side) in zip(records_by_version[b+"-"+role], games(b), strict=True):
                if not validate(row, field, b, role, seed, side):
                    errors.append(row)
                    continue
                if field == OLD and role == "pair":
                    prior = reference[b, seed, side]
                    assert prior["result"] == row["result"] and prior["orders"] == row["accepted"]
                    assert prior["reviews"] == row["counts"]
                passed[side].append(row)
                games_by_id[b, role, seed, side] = row
            # Never score a truncated control. Publish the failure instead.
            totals[b][role] = [summarize(r, side) if len(r) == SIZES[b][0] else None
                               for side, r in enumerate(passed)]
    assert len(games_by_id) + len(errors) == 768
    return games_by_id, dict(complete=len(games_by_id), invalid=errors, seats=totals)


def attempt(arm, variant):
    sequences = []
    for proof in variant["proof"]:
        items = proof["attempts"]
        skipped = {"normal": 0, "first": int(bool(items)), "all": len(items)}[arm]
        assert proof["suppressed"] == skipped
        last = 0
        for i, t in enumerate(items):
            assert t["tick"] % 100 == 20 and last < t["tick"] <= variant["base"]["result"][0]["tick"]
            assert t["count"] >= 1 and t["rank"] >= 2
            if not i:
                digest(t["before"])
            else:
                assert not t["before"]
            for k in "input", "transition":
                digest(t[k])
            last = t["tick"]
        assert variant["base"]["handoffs"] == [t["tick"] for t in items[skipped:]]
        assert variant["base"]["transfers"] == sum(t["count"] for t in items[skipped:])
        sequences.append([{k:v for k,v in t.items() if k not in ("input", "before")} for t in items])
    assert len(sequences) == 2 and sequences[0] == sequences[1]


def shifts(rows, field, role):
    invalid, picked, nulls = [], [], []
    summary = {k:[] for k in ARMS}
    for paths, (seed, side) in zip(rows, games("peer", 32000000), strict=True):
        assert set(paths) == set(ARMS)
        failed = []
        for name, path in paths.items():
            if validate(path.get("base", path), field, "peer", role, seed, side, name):
                attempt(name, path)
            else:
                failed.append(path)
        if failed:
            invalid.extend(failed)
            continue
        normal = paths["normal"]
        for other in ("first", "all"):
            for a, b in zip(normal["proof"], paths[other]["proof"], strict=True):
                assert a["attempts"][:1] == b["attempts"][:1]
        if normal["base"]["transfers"]:
            picked.append(dict(seed=seed, seat=side, winners=[finish(paths[k]["base"]["result"]) for k in ARMS],
                               transfers=[paths[k]["base"]["transfers"] for k in ARMS]))
        else:
            assert paths["first"] == paths["all"] == normal
            nulls.append((seed, side))
        for name in ARMS:
            summary[name].append(paths[name]["base"])
    totals = None if invalid else {name:[summarize([r for r in q if r["seat"] == i], i) for i in (0, 1)]
                                   for name, q in summary.items()}
    return dict(arms=totals, eligible=picked, unchanged=len(nulls), invalid=invalid)


def change(rows, games_by_id):
    outcomes, order, gains, harms, motion, nulls = Counter(), Counter(), [], [], Counter(), 0
    for seed, row in enumerate(rows, 31000000):
        assert row["seed"] == seed and row["field"] == NEW and row["seat"] == 1
        main, alt = row["normal"], row["changed"]
        assert main["result"] == games_by_id["peer", "commanders", seed, 1]["result"]
        w, v = finish(main["result"]), finish(alt["result"])
        outcomes[w, v] += 1
        if w != v:
            (gains if [0, 2, 1].index(v) > [0, 2, 1].index(w) else harms).append(seed)
        left, right = row["choices"]
        if not left:
            assert left == right and main == alt
            nulls += 1
            continue
        for x in (left, right):
            for key in ("before", "input", "memory"):
                digest(x[key])
            assert x["trained"] != x["alternative"]
            for score, role in (("learned", "trained"), ("rule", "alternative")):
                assert max(x["menu"], key=lambda a:a[score])["id"] == x[role]
        stripped = lambda x: {k:v for k,v in x.items() if k not in ("before", "input")}
        assert stripped(left) == stripped(right)
        assert main["receipt"]["general"] == alt["receipt"]["general"]
        assert main["receipt"]["focus"] == alt["receipt"]["focus"]
        order[left["tick"], left["slot"], left["trained"], left["alternative"]] += 1
        for path, role in ((main, "trained"), (alt, "alternative")):
            receipt = path["receipt"]
            assert receipt["tactic"] == left[role]
            assert [f["id"] for f in receipt["members"]] == left["ids"]
            assert all(f["accepted"] and f["since"] == left["tick"] for f in receipt["members"])
            assert path["effect"]["targetTicks"] == 600
            assert path["effect"]["reason"] and path["effect"]["longestAttack"] <= 600
            assert path["frames"][0]["tick"] == left["tick"]
        frames = {f["tick"]:f for f in main["frames"]}
        motion[row["firstMotion"]] += 1
        if row["firstMotion"] is not None:
            t = row["firstMotion"]
            before = frames[t]["members"]
            after = next(f["members"] for f in alt["frames"] if f["tick"] == t)
            assert any((a["x"], a["z"]) != (b["x"], b["z"]) for a,b in zip(before, after, strict=True))
    assert len(rows) == 40
    return dict(flips=[[a,b,n] for (a,b),n in sorted(outcomes.items())], improved=gains, worse=harms,
                choices=[[*k,n] for k,n in order.items()], firstMotion=list(motion.items()), unchanged=nulls)


def recovery(pair, old_failures, new):
    old, repaired = pair
    broken = next(row for row in old_failures if (row["seed"], row["board"], row["seat"], row["role"])
                  == (31000000, "peer", 1, "commanders"))
    assert {k:v for k,v in broken["failed"]["first"].items() if k != "team"} == old["check"]["first"]
    assert broken["failed"]["result"] == old["check"]["result"]
    assert repaired["check"]["result"] == new["peer","commanders",31000000,1]["result"]
    assert not repaired["check"]["first"]
    assert [a["tick"] for a in old["check"]["result"]] == [4492, 4795]
    assert [a["tick"] for a in repaired["check"]["result"]] == [4492, 4492]
    a, b = [r["frames"] for r in old["steps"]]
    x, y = [r["frames"] for r in repaired["steps"]]
    assert a[0] == b[0] == x[0] and x == y
    assert a[1]["tick"] == 1224 and a[1]["side1"]["phase"] == b[1]["side1"]["phase"] == "reforming"
    assert a[1]["side0"]["interrupts"] == 0 and b[1]["side0"]["interrupts"] == 1
    assert x[1]["side0"]["interrupts"] == 0 and x[2]["side0"]["interrupts"] == 1


def map_checks(records, samples):
    """Reconcile the visible positions to the scoring counters and full decisions."""
    by_seed = {r["seed"]: r for r in records}
    loss = next(r["seed"] for r in records if finish(r["normal"]["result"]) == 0)
    harm = next(r["seed"] for r in records if finish(r["normal"]["result"]) == 1
                and finish(r["changed"]["result"]) == 0)
    assert [r["seed"] for r in samples] == [loss, harm] == [31000003,31000002]
    for s in samples:
        row = by_seed[s["seed"]]
        normal, changed = s["normal"], s["changed"]
        assert normal[0] == changed[0]
        assert s["start"] == 20 and s["end"] - s["takeover"] + 1 == 600
        assert s["end"] == min(row[k]["result"][0]["tick"] for k in ("normal", "changed"))
        ticks = sorted(set(range(20, s["end"], 20)) | {45, s["takeover"]-1, s["takeover"], s["end"]})
        for key in ("normal","changed"):
            path = row[key]
            assert [f["tick"] for f in s[key]] == ticks
            assert path["receipt"]["general"] == "press"
            assert path["receipt"]["focus"] == 0
            assert [o["id"] for o in path["receipt"]["members"]] == ["side1_1", "side1_2"]
            prev = set(range(80))
            for frame in s[key]:
                pts = frame["points"]
                ids = {p[0] for p in pts}
                assert ids <= prev and len(ids) == len(pts)
                prev = ids
                for i,x,z,k in pts:
                    assert k in (0,1,2) and all(type(n) is int for n in (x,z,i))
                    # Coordinates are rounded to decimetres after the true test.
                    dist2 = x*x + z*z
                    if k == 2:
                        assert dist2 < 351**2
                    elif k == 1:
                        assert dist2 > 349**2
                assert frame["present"] == [sum(i // 40 == a for i in ids) for a in (0,1)]
                assert frame["inside"] == [sum(i // 40 == a and state == 2 for i,x,z,state in pts)
                                           for a in (0,1)]
                a,b = frame["inside"]
                quorum = max(1,(min(frame["present"]) + 4)//5)
                expected = (-1 if max(a,b) < quorum else
                            0 if a*10>b*11 else 1 if b*10>a*11 else -1)
                assert frame["leader"] == expected
            if finish(path["result"]) == 0:
                assert s[key][-1]["held"] == 600 and s[key][-1]["leader"] == 0
                assert path["effect"]["reason"] == "capture"
                assert next(f for f in s[key] if f["tick"] == s["takeover"])["held"] == 1
            else:
                assert path["effect"]["longestAttack"] == 0 and path["effect"]["reason"] == "alone"
            line = {f["tick"]: f for f in path["effect"]["timeline"]}
            for f in s[key]:
                if f["tick"] in line:
                    assert all(line[f["tick"]][k] == f[k] for k in ("leader","inside","held","present"))
    return [s["seed"] for s in samples]


def changes(x, y):
    # A raw digest includes the rules ID. Compare actual control decisions,
    # accepted order histories and physical finishes across the two fields.
    keys = ("accepted", "reviews", "history", "counts", "choices", "updates", "handoffs", "transfers")
    fields = [k for k in keys if x[k] != y[k]]
    if any(x["result"][0][k] != y["result"][0][k] for k in ("tick", "winner")):
        fields.append("outcome")
    return fields


def verify(raw):
    assert set(raw) == {OLD, NEW, "player", "first-choice", "race", "replays"}
    assert sha(REFERENCE.read_bytes()) == HASH
    base = json.loads(REFERENCE.read_bytes())
    assert verify_original(base["matches"], base["links"]) == base
    reference = {(r["board"],r["seed"],r["seat"]):r for r in base["matches"]}
    old, a = teams(raw[OLD], OLD, reference)
    new, b = teams(raw[NEW], NEW, reference)
    assert not b["invalid"] and len(new) == 768
    recovery(raw["race"], a["invalid"], new)
    links = {(r["board"],r["seat"]): r for r in base["links"]}
    for row in raw["player"]:
        tag = row["board"], row["seat"]
        orig = links.pop(tag)
        assert row["field"] == NEW and row["seed"] == orig["seed"] == 31000000
        assert row["suffix"] == orig["suffix"].replace(OLD, NEW)
        assert row["starts"] == orig["starts"] and re.fullmatch("[a-f0-9]{64}",row["sha256"])
        assert row["result"] == new[tag[0],"pair",31000000,tag[1]]["result"][row["starts"]]
    assert not links
    differences = []
    for key, v in old.items():
        fields = changes(v, new[key])
        if fields:
            differences.append([*key, fields])
    for field, part in ((OLD, a), (NEW, b)):
        part["directPlans"] = {r:shifts(raw[field]["shift-"+r], field, r) for r in ENDPOINTS}
        if field == NEW:
            assert not any(x["invalid"] for x in part["directPlans"].values())
    arms, changed = 0, []
    for role in ENDPOINTS:
        label = "shift-"+role
        for previous, candidate in zip(raw[OLD][label], raw[NEW][label], strict=True):
            for k in ARMS:
                if "failed" in previous[k]:
                    continue
                x, y = previous[k]["base"], candidate[k]["base"]
                arms += 1
                fields = changes(x, y)
                if fields:
                    changed.append([role, k, x["seed"], x["seat"], fields])
    return dict(runtime=SOURCE, weights=WEIGHTS, reference=HASH, previous=a, recovery=b,
                planComparisons=arms, changesOnPlanComparisons=changed,
                maps=map_checks(raw["first-choice"],raw["replays"]),
                changesOnComparableStarts=differences, firstCommander=change(raw["first-choice"],new))


def defence_table(raw):
    """One line per starting defence. Exclude alternate orderings from the count."""
    rows = io.StringIO()
    w = csv.writer(rows, lineterminator="\n")
    labels = ("loss", "win", "draw")
    w.writerow(("start", "scripted", "trained_general_only", "both_trained",
                "order_seconds", "centres_diverge_seconds",
                "trained_commanders_only", "finish_seconds", "longest_attack_seconds", "end",
                "both_forward", "forward_finish_seconds", "forward_longest_attack_seconds",
                "forward_end", "change_for_defence"))
    for n, game in enumerate(raw["first-choice"]):
        base = [raw[NEW]["peer-"+role][2*n+1] for role in ("rules","general","pair")]
        assert all(g["seat"] == 1 and g["seed"] == game["seed"] for g in base)
        normal, changed = game["normal"], game["changed"]
        wdl = {1:2,2:1,0:0}
        delta = wdl[finish(changed["result"])] - wdl[finish(normal["result"])]
        def outcome(v):
            return [labels[finish(v["result"])], v["result"][0]["tick"]/20,
                    v["effect"]["longestAttack"]/20, v["effect"]["reason"]]
        w.writerow([game["seed"], *(labels[finish(g["result"])] for g in base),
                    game["choices"][0]["tick"]/20 if game["choices"][0] else "",
                    game["firstMotion"]/20 if game["firstMotion"] is not None else "",
                    *outcome(normal), *outcome(changed),
                    "same" if not delta else "better" if delta > 0 else "worse"])
    return rows.getvalue().encode()


def main():
    if not __debug__:
        raise RuntimeError("Keep verification assertions enabled")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect",type=Path)
    parser.add_argument("--out",type=Path,default=ROOT / "v6")
    args = parser.parse_args()
    data = args.out / "fields.json.gz"
    table = args.out / "fields.json"
    if args.collect:
        raw = capture(args.collect)
        out = io.BytesIO()
        with gzip.GzipFile(fileobj=out, mode="wb", mtime=0) as stream:
            stream.write(stable(raw))
        blob = out.getvalue()
    else:
        blob = data.read_bytes()
    raw = json.loads(gzip.decompress(blob))
    summary = dict(sha256=sha(blob), **verify(raw))
    ledger = args.out / "relay.csv"
    lines = defence_table(raw)
    if args.collect:
        args.out.mkdir(parents=True,exist_ok=True)
        assert not (table.exists() or data.exists() or ledger.exists())
        ledger.write_bytes(lines)
        data.write_bytes(blob)
        table.write_text(json.dumps(summary, indent=2, allow_nan=False)+"\n")
    else:
        assert json.loads(table.read_bytes()) == json.loads(stable(summary))
        assert ledger.read_bytes() == lines
    print(sha(blob), "old", summary["previous"]["complete"], "repaired", summary["recovery"]["complete"])
    print(summary["firstCommander"])


if __name__ == "__main__":
    main()
