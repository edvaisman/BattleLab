"""Join browser samples and per-game recovery counts to checked fixtures."""
import argparse
import csv
from hashlib import sha256
import itertools
import json
from pathlib import Path
import statistics
from qualify import table


def browser(file, artifact):
    digest = sha256(artifact.read_bytes()).hexdigest()
    seen = set()
    for line in file.read_text().splitlines():
        sample = json.loads(line)
        assert sample["sha256"] == digest
        assert not sample["errors"] and not sample["external"]
        engine, view = sample["id"].split("-")
        assert (engine, view) not in seen
        seen.add((engine, view))
        rows = sample["rows"]
        assert len(rows) >= 12
        for a, b in zip(rows, rows[1:]):
            assert a["time"] < b["time"] and a["tick"] < b["tick"]
        # HUD frame and simulation times are already smoothed by the app.
        # Elapsed playback comes from actual ticks against performance.now.
        def readings(k):
            return [float(x[k].split()[0].replace(",", "")) for x in rows]
        def mid(k):
            return round(statistics.median(readings(k)), 3)
        assert set(readings("acc-indiv")) == set(readings("acc-total")) == {3000}
        assert set(readings("acc-agg")) == {0}
        driver = rows[0]["perf-backend"]
        assert all(row["perf-backend"] == driver for row in rows)
        elapsed = rows[-1]["time"] - rows[0]["time"]
        w = sample["viewport"]
        yield dict(artifact=digest, engine=engine, version=sample["version"], viewport=view,
                   width=w["width"], height=w["height"], driver=driver, renderer=sample["screen"],
                   n=len(rows), first=rows[0]["tick"], last=rows[-1]["tick"], elapsed_ms=elapsed,
                   represented=3000, individual=3000, aggregate=0,
                   alive_min=int(min(readings("acc-alive"))), alive_max=int(max(readings("acc-alive"))),
                   rendered_min=int(min(readings("acc-rendered"))), rendered_med=mid("acc-rendered"),
                   rendered_max=int(max(readings("acc-rendered"))), sim_ms_med=mid("perf-sim-ms"),
                   frame_ms_med=mid("perf-frame-ms"),
                   playback=round(50 * (rows[-1]["tick"] - rows[0]["tick"]) / elapsed, 3))
    assert seen == set(itertools.product(("chromium", "webkit"), ("desktop", "mobile")))


def field(arrays, checked, version):
    with checked.open() as f:
        games = {r["game"]: r for r in csv.DictReader(f)}
    assert len(games) in (12, 86)
    earlier = None
    for v in range(1, version+1):
        tag = f"profiles-v{v}"
        items = sorted(arrays.glob(f"*-{tag}.json"))
        assert len(items) == 12, tag
        keys = set()
        for path in items:
            d = json.loads(path.read_bytes())
            troops = d.pop("troops")
            assert d["version"] == tag and d["id"] in games and d["id"] not in keys
            assert all(sum(t[k] for t in troops) == d[k] for k in
                       ["guardRecover", "guardContest", "stale", "opening", "handovers"])
            keys.add(d["id"])
            if v == version:
                expected = games[d["id"]]
                assert (expected["digest"], int(expected["tick"]), int(expected["winner"])) == (
                    d["digest"], d["tick"], d["winner"])
            yield d
        if earlier is not None:
            assert keys == earlier
        earlier = keys


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("root", type=Path)
    args.add_argument("comparisons", type=Path)
    args.add_argument("browser_log", type=Path)
    args.add_argument("artifact", type=Path)
    opt = args.parse_args()
    results = opt.root / "results"
    source = json.loads((opt.root / "field.json").read_text())
    current = int(source["field"].split("-v")[1])
    counts = list(field(opt.comparisons, results / "verified.csv", current))
    readings = list(browser(opt.browser_log, opt.artifact))
    table(results / "browser.csv", readings)
    table(results / "fields.csv", counts)
    print(len(readings), "browser conditions and", len(counts), "field records")
