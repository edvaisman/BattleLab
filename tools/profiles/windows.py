"""Read matched snapshots without conditioning on a successful response.

Report shortened games separately. A troop can enrol more than once.
Totals within windows describe exposure and must not be counted as distinct
casualties. Both armies use the designated field in the diagnostic copy.
"""
import argparse
import csv
import json
import math
from pathlib import Path
from statistics import mean
from qualify import table


METRICS = ("losses", "kills", "taken", "dealt", "metres", "pressure", "recovery",
           "inside", "routed", "changes")
ARMS = ("before", "after")


def read(folder, field, baseline, reference=None, control="field"):
    with (baseline / "verified.csv").open(newline="") as f:
        originals = [g for g in csv.DictReader(f) if int(g["game"].split("_")[0]) < 18120000]
    assert len(originals) == 8
    seen, checks = set(), []
    for g in originals:
        key = g["game"]
        d = json.loads((folder / (key + ".json")).read_text())
        assert d.get("closeControl", False) is (control in ("close", "brief"))
        assert d.get("singleLeg", False) is (control == "brief")
        if reference is not None:
            paired = json.loads((reference / (key + ".json")).read_text())
            assert d["singleFormation"] is True and "singleFormation" not in paired
            assert d["sha256"] != paired["sha256"]
            for attr in ["id", "reference", "field", "old", "nulls", "review", "horizon"]:
                assert d[attr] == paired[attr], (key, attr)
            assert len(d["cases"]) == len(paired["cases"])
            for a, b in zip(d["cases"], paired["cases"]):
                assert a["source"] == b["source"] and a["before"] == b["before"]
                assert not a["after"]["end"]["other"]
        else:
            assert not d.get("singleFormation")
        assert (d["id"], d["reference"]) == (key, g["digest"])
        assert (d["field"], d["sha256"]) == (field["field"], field["sha256"])
        assert d["old"] == "profiles-v4" and (d["review"], d["horizon"]) == (240, 480)
        assert len(d["nulls"]) == int(bool(d["cases"]))
        if d["cases"]:
            assert d["nulls"][0]["tick"] <= int(g["tick"])
        checks.append(dict(game=key, digest=d["reference"], starts=len(d["cases"]),
                           nulls=d["nulls"], restarts=d["restarts"]))
        for case in d["cases"]:
            s = case["source"]
            identity = (key, s["unit"], s["tick"])
            assert identity not in seen
            seen.add(identity)
            assert s["pressure"] and s["living"] and not s["routed"]
            assert s["lastImpact"] >= s["tick"] - 45
            assert s["intent"] == "recover" and s["since"] == s["tick"] - 119
            for horizon, instant in [(240, "half"), (480, "end")]:
                row = dict(game=key, unit=s["unit"], tick=s["tick"], horizon=horizon,
                           living=s["living"], energy=s["energy"], stress=s["stress"],
                           distance=s.get("range"), responded=False, also_active=False, complete=True)
                for name in ARMS:
                    arm = case[name]
                    z = arm.get(instant, arm["end"])
                    assert 0 < z["ticks"] <= horizon
                    assert 0 <= z["losses"] <= s["living"]
                    assert all(0 <= z[k] <= z["ticks"] for k in ("pressure", "inside", "recovery"))
                    if z["ticks"] < horizon:
                        row["complete"] = False
                    changes = [c for c in arm["commands"] if c["tick"] <= s["tick"] + horizon]
                    assert all(s["tick"] < c["tick"] <= s["tick"] + z["ticks"] for c in changes)
                    if name == "after":
                        row["also_active"] = z["other"]
                        row["responded"] = any(c["why"].startswith("Withdrawal exposed") for c in changes)
                        if instant == "end":
                            assert row["responded"] == case["changed"]
                    else:
                        assert not z["other"]
                    row[name + "_ticks"] = z["ticks"]
                    for k in METRICS:
                        value = len(changes) if k == "changes" else z[k]
                        assert math.isfinite(value) and value >= 0
                        row[name + "_" + k] = value
                yield row
    yield checks


def summarize(rows):
    sample = [x for x in rows if x["complete"]]
    result = dict(attempts=len(rows), matched=len(sample), shortened=len(rows) - len(sample),
                  responded=sum(x["responded"] for x in sample),
                  also_active=sum(x["also_active"] for x in sample),
                  fewer_lost=sum(x["after_losses"] < x["before_losses"] for x in sample),
                  more_lost=sum(x["after_losses"] > x["before_losses"] for x in sample))
    for k in METRICS:
        for a in ARMS:
            values = [x[a + "_" + k] for x in sample]
            result[a + "_" + k] = round(mean(values), 3) if values else None
    return result


def analyze(folder, root, reference=None, control="field"):
    assert control in ("field", "close", "brief") and (control == "field" or reference is not None)
    field = json.loads((root / "field.json").read_text())
    implementation = field
    prefix = "withdrawals" if reference is None else "withdrawals-single"
    if control != "field":
        prefix = "withdrawals-" + control
    if reference is not None:
        first = json.loads((folder / "18100000_daring-v1_disciplined-v1.json").read_text())
        assert first["singleFormation"] and first["sha256"] != field["sha256"]
        implementation = dict(field, sha256=first["sha256"])
        ordinary = json.loads((root / "results/withdrawals.json").read_text())
        assert ordinary["field"] == field
        assert all(json.loads((reference / (c["game"] + ".json")).read_bytes())["sha256"] == field["sha256"]
                   for c in ordinary["controls"])
    moments = list(read(folder, implementation, Path("benchmarks/v3/profiles/v4"), reference, control))
    checks = moments.pop()
    assert len(moments) == 2 * sum(c["starts"] for c in checks)
    summary = {"field": field, "controls": checks, "by_game": [], "at": {}, "by_distance": {}, "cases": [],
               "scope": "single" if reference else "both", "probe_sha256": implementation["sha256"]}
    if control != "field":
        summary["control"] = control
    for t in (240, 480):
        block = [x for x in moments if x["horizon"] == t]
        summary["at"][str(t)] = summarize(block)
        # Exploratory split by the group's own contact distance at enrolment.
        # This describes starting geometry, not the action taken afterwards.
        assert all(x["distance"] is not None and math.isfinite(x["distance"]) for x in block)
        summary["by_distance"][str(t)] = {
            "near": summarize([x for x in block if x["distance"] < 12]),
            "far": summarize([x for x in block if x["distance"] >= 12]),
        }
        for metric in ("attempts", "matched", "shortened"):
            assert sum(v[metric] for v in summary["by_distance"][str(t)].values()) == summary["at"][str(t)][metric]
        for c in checks:
            key = c["game"]
            rows = [x for x in block if key == x["game"]]
            assert len(rows) == c["starts"]
            summary["by_game"].append(dict(game=key, horizon=t, **summarize(rows)))
        for unit, tick in [("side0_2", 1211), ("side0_3", 2822)]:
            example, = (x for x in block if x["game"] == "18100000_daring-v1_disciplined-v1"
                        and x["unit"] == unit and x["tick"] == tick)
            assert example["complete"]
            summary["cases"].append(example)
    out = root / "results"
    out.mkdir(exist_ok=True)
    table(out / (prefix + ".csv"), moments)
    (out / (prefix + ".json")).write_text(json.dumps(summary, indent=2) + "\n")
    print(len(checks), "original games", sum(bool(c['nulls']) for c in checks), "same-state controls",
          sum(c["restarts"] for c in checks), "active response restarts")
    for t, d in summary["at"].items():
        print(t, d["attempts"], d["matched"], d["fewer_lost"], d["more_lost"],
              [(k, d["before_" + k], d["after_" + k]) for k in ("losses", "kills", "metres", "changes")])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("root", type=Path)
    p.add_argument("--reference", type=Path, help="Ordinary two-army results when testing a single unit")
    p.add_argument("--control", choices=["field", "close", "brief"], default="field")
    a = p.parse_args()
    analyze(a.folder, a.root, a.reference, a.control)
