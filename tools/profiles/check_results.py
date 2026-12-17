"""Join original matches, roster permutations and checkpoint continuations."""
import argparse
from collections import Counter
from hashlib import sha256
import itertools
import json
from pathlib import Path
from qualify import load, save, scenario_paths, table


def check(root, complete=True):
    def read(p):
        return json.loads((root / p).read_text())
    source = read("field.json")
    rows, handovers, listing, repeated = [], [], [], Counter()
    intervals, strain = [], []
    checks = set(scenario_paths(root, "initial") + scenario_paths(root, "transfer"))
    phases = ("league" if complete else "initial", "transfer")
    for phase in phases:
        results = read(f"results/{phase}.json")
        assert results["field"] == source
        for path in scenario_paths(root, phase):
            key = path.name.removesuffix(".json.gz")
            g = load(path)
            s = g["summary"]
            assert s["field"] == source["field"]
            assert s["counts"]["changes"] == len(g["effects"]) == len(g["records"])
            if path in checks:
                both = read(key + ".order.json")
                assert not both["first"], (key, both["first"])
                assert (both["seed"], both["modes"], both["id"], both["version"]) == (
                    s["seed"], s["modes"], s["id"], s["field"])
                assert len(both["result"]) == 2
                for b in both["result"]:
                    assert b["tick"] == s["tick"] and b["winner"] == s["winner"]
                # The authored Banner has side B first. Raw hashes include storage slots.
                normal = both["result"][g["formations"][0]["side"]]
                assert normal["digest"] == s["digest"], key
                listing.append(both)
            replay = root / "replays" / (key + ".battlelab.json")
            inspection = read("replays/" + key + ".inspection.json")
            assert inspection["game"] == key and inspection["digest"] == s["digest"]
            assert inspection["checked"] == len(g["records"]) and len(inspection["restores"]) == 1
            assert not inspection["unchanged"] and not inspection["detached"], key
            assert len(inspection["repeated"]) == sum(
                r["changeKind"] == "noop-repeat" for r in g["records"])
            for record in inspection["repeated"]:
                changed = [k for k in record["prior"] if k != "tick" and
                           record["prior"][k] != record["after"].get(k)]
                assert changed, (key, record)
                repeated["+".join(sorted(changed))] += 1
            # Version 5 added long recovery intervals to the independent replay.
            # With earlier reports, an absent count is unknown rather than zero.
            if inspection["version"] >= 5:
                spans = inspection["spans"]
                probe = root / (key + ".pressure.json")
                if probe.exists():
                    observed = json.loads(probe.read_text())
                    assert observed["digest"] == s["digest"] and observed["spans"] == spans
                for x in spans:
                    assert 180 <= x["ticks"] == x["end"] - x["from"] + 1
                    assert 0 <= x["underPressure"] <= x["ticks"] and x["end"] <= s["tick"]
                    assert 0 <= x["living"] <= x["initial"] and x["exit"]
                    assert (x["id"], x["side"]) == (g["formations"][x["i"]]["id"],
                                                    g["formations"][x["i"]]["side"])
                    intervals.append(dict(game=key, **x))
                hot = [x for x in spans if x["underPressure"] >= 180 and x["received"] > 0]
                strain.append(dict(game=key, intervals=len(spans), pressured=len(hot),
                                   losses=sum(x["initial"] - x["living"] for x in hot),
                                   unreplied=sum(x["dealt"] == 0 for x in hot),
                                   longest=max((x["ticks"] for x in hot), default=0)))
            for h in inspection["handoffs"]:
                assert (h["stop"] == "handover") == ("completed" in h)
                handovers.append(dict(game=key, **h))
            rows.append(dict(game=key, phase=phase, tick=s["tick"], winner=s["winner"],
                             orders=inspection["checked"], restored=inspection["restores"][0],
                             repeat_labels=len(inspection["repeated"]),
                             handovers=sum("completed" in h for h in inspection["handoffs"]),
                             digest=s["digest"], setup=s["setup"],
                             replay_sha256=sha256(replay.read_bytes()).hexdigest()))
    assert len(listing) == len(checks) == 12
    assert len({r["game"] for r in rows}) == len(rows) == (86 if complete else 12)
    controls = [json.loads(line) for line in (root / "roles.jsonl").read_text().splitlines()]
    assert len(controls) == 6
    assert {(x["side"], x["variant"]) for x in controls} == set(
        itertools.product((0,1), ("label","protection","drill")))
    for x in controls:
        if x["variant"] == "label":
            assert x["outcomes"][0] == x["outcomes"][1] and not x["first"]
        else:
            assert {"motion", "combat", "orders"} <= x["first"].keys(), x
    result = dict(source=source, replays=len(rows), listings=len(listing), role_pairs=len(controls),
                  reviewed=sum(r["orders"] for r in rows), repeat_labels=repeated,
                  relief=Counter(h["stop"] for h in handovers),
                  ready_at_end_of_step=sum(h.get("readyAfterStep",False) for h in handovers))
    folder = root / "results"
    if strain:
        assert len(strain) == len(rows), "Recheck all games using the same replay auditor"
        table(folder / "exposure.csv", strain)
        save(folder / "intervals.json", intervals)
    table(folder / "verified.csv", rows)
    save(folder / "recovery.json", result)
    save(folder / "handover.json", handovers)
    save(folder / "listings.json", listing)
    print(json.dumps(result))


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("root", type=Path)
    args.add_argument("--initial", action="store_true")
    opt = args.parse_args()
    check(opt.root, not opt.initial)
