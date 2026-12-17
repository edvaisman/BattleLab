"""Compare the same complete starts across fixed, isolated withdrawal probes."""
import argparse
import csv
import json
from pathlib import Path
from statistics import mean


def compare(directory):
    probes = ("single", "close", "brief")
    experiments = {}
    worlds = set()
    originals = {}
    for name in probes:
        stem = directory / ("withdrawals-" + name)
        summary = json.loads(stem.with_suffix(".json").read_bytes())
        assert summary["scope"] == "single"
        assert summary.get("control", "single") == name
        assert summary["field"]["field"] == "profiles-v5"
        worlds.add(summary["field"]["sha256"])
        rows = {}
        with stem.with_suffix(".csv").open(newline="") as f:
            for row in csv.DictReader(f):
                key = (row["game"], row["unit"], int(row["tick"]), int(row["horizon"]))
                assert key not in rows and row["also_active"] == "False"
                common = {k: v for k, v in row.items() if k.startswith("before_") or k in
                          ("distance", "stress", "energy", "living")}
                assert common == originals.setdefault(key, common)
                rows[key] = row
        assert len(rows) == 288
        experiments[name] = rows
    assert len(worlds) == 1 and len(originals) == 288
    result = {"field_sha256": worlds.pop(), "horizons": {}}
    for horizon in (240, 480):
        complete = [k for k in originals if k[3] == horizon and all(
                    rows[k]["complete"] == "True" for rows in experiments.values())]
        far = [k for k in complete if float(originals[k]["distance"]) >= 12]
        near = [k for k in complete if float(originals[k]["distance"]) < 12]
        assert len(near) + len(far) == len(complete)
        counts = {"incomplete": 144 - len(complete)}
        result["horizons"][horizon] = counts
        for category, subjects in (("near", near), ("far", far), ("all", complete)):
            metrics = ["losses", "kills", "metres", "pressure", "changes", "taken", "dealt"]
            by_probe = {"matched": len(subjects)}
            counts[category] = by_probe
            for mode in ("v4", *probes):
                data = experiments["single" if mode == "v4" else mode]
                prefix = "before_" if mode == "v4" else "after_"
                means = {m: round(mean(float(data[k][prefix + m]) for k in subjects), 3) for m in metrics}
                change = [int(data[k][prefix+"losses"]) - int(data[k]["before_losses"]) for k in subjects]
                by_probe[mode] = dict(means, more=sum(v > 0 for v in change), fewer=sum(v < 0 for v in change))
        print(horizon, "complete", len(complete), "near", len(near), "far", len(far))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory
    (directory / "withdrawals-common.json").write_text(json.dumps(compare(directory), indent=2) + "\n")
