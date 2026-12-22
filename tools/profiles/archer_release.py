"""Validate Neon's independent samples and prepare the playable push comparison."""
from itertools import permutations

import archer_controls as controls
import archer_report as report

ROOT = report.PROOF / "neon"


def verify_end(row, end):
    report.check_arm({"map": row["scenarioId"]}, dict(
        tick=end["finishTick"], reason=end["finishReason"], control=end["controlTicks"],
        winner=end["winner"], digest=end["finalDigest"]))
    assert (end["winner"] == 2) == end["draw"]
    for n, bow in zip(end["armySurvivors"], end["footBowSurvivors"], strict=True):
        assert 0 <= bow <= min(300, n) <= n <= 1500


def holdout():
    rows = []
    for m, (board, name) in enumerate(report.MAPS.items()):
        group = report.lines(ROOT / ("holdout-" + name.lower() + ".jsonl"))
        expected = {(18200000 + m * 10000 + seed, a, b) for seed in range(8)
                    for a, b in permutations(report.GENERALS, 2)}
        for r in group:
            assert r["commit"] == "db46c034a302789571fb5d578d6a41ea703573b8"
            assert r["scenarioId"] == board and r["map"] == name.lower()
            expected.remove((r["seed"], *r["generals"]))
            a, b, joint = r["ordinary"], r["experimental"], r["atEarlierFinish"]
            assert joint["tick"] == min(a["finishTick"], b["finishTick"])
            assert r["winnerFlipped"] == (a["winner"] != b["winner"])
            assert r["noOp"] == (a["finalDigest"] == b["finalDigest"])
            if r["firstChangedTick"] is None:
                assert r["noOp"] and r["firstChangedUnit"] is None
            else:
                assert 0 < r["firstChangedTick"] <= joint["tick"] and r["firstChangedUnit"]
            for k in ("ordinary", "experimental"):
                end = r[k]
                verify_end(r, end)
                if joint["tick"] == end["finishTick"]:
                    assert all(end[f] == v for f, v in joint[k].items())
                for metric in ("armySurvivors", "footBowSurvivors"):
                    assert all(0 <= y <= x <= 1500 for x, y in zip(joint[k][metric], end[metric], strict=True))
        assert not expected
        rows.extend(group)
    def alive(k):
        return sum(sum(r["atEarlierFinish"][k]["armySurvivors"]) for r in rows)
    result = dict(starts=len(rows), flipped=sum(r["winnerFlipped"] for r in rows),
                  changed=sum(not r["noOp"] for r in rows),
                  target=sum(r["firstChangedTick"] is not None for r in rows),
                  alive=alive("experimental") - alive("ordinary"),
                  limits=[sum(r[k]["finishReason"] in report.LIMIT for r in rows)
                          for k in ("ordinary", "experimental")])
    assert result == dict(starts=640, flipped=90, changed=499, target=502, alive=56194, limits=[61, 65])
    return result


def calibration():
    rows = report.lines(ROOT / "calibration.jsonl")
    assert len(rows) == 32
    pairs = [(0, 1), (2, 0), (1, 2), (4, 3)]
    for i, row in enumerate(rows):
        board = list(report.MAPS)[i // 8]
        assert row["idx"] == i and row["scenarioId"] == board
        assert row["map"] == report.MAPS[board].lower()
        assert row["seed"] == 18300000 + (i // 8) * 10000 + i % 8 // 4
        assert row["generals"] == [report.GENERALS[j] for j in pairs[i % 4]]
        assert set(row["endpoints"]) == {*report.MODES, "firstEntryStudy"}
        for end in row["endpoints"].values():
            verify_end(row, end)
    outside = [sum(r["endpoints"][mode]["outsideSecurePushStrandedClearTicks"] for r in rows)
               for mode in ("hold", "press-entry", "firstEntryStudy")]
    assert outside == [32447, 9818, 10053]
    return dict(starts=len(rows), outside=outside)


def comparison(extra):
    rows = report.lines(ROOT / "renewal.jsonl")
    indexed = report.index(rows)
    assert list(indexed) == [*range(80), *range(240, 320)]
    for v in extra:
        controls.check_renewal(v, indexed[v["i"]])
    examples = []
    for row in rows:
        assert row["set"] == ("A" if row["i"] < 80 else "B")
        controls.check_window(row)
        d = row["first"]
        arms = ("repeat", "once")
        event = None
        if d:
            assert d["unit"] in {f"side{d['side']}_{k}" for k in (4, 5)}
            assert d["side"] in (0, 1) and d["last"] <= row["common"]["tick"]
            event = dict(start=d["t"], last=d["last"], side=d["side"], unit=d["unit"],
                         issued=d["issued"], met=d["at"], inside=d["initial"]["inside"], needed=d["need"],
                         alive=d["initial"]["alive"], survivors=[d[k]["last"]["alive"] for k in arms],
                         present=[d[k]["last"]["inside"] for k in arms])
        examples.append(dict(i=row["i"], m=report.MAPS[row["map"]], board=row["map"], s=row["seed"],
                             generals=row["generals"], event=event,
                             score=[report.points(row["final"][k]) for k in arms],
                             wins=[row["final"][k]["winner"] for k in arms]))
    totals = controls.renewal_report(rows)
    assert (totals["changed"], totals["changed_results"], totals["limits"]) == (27, 1, [21, 22])
    assert totals["equal_time"]["total"] == 336 and totals["multiple"] == 0
    blocks = [controls.renewal_report(block) for block in (rows[:80], rows[80:])]
    assert [(b["changed"], b["repeat"]["lost"], b["once"]["lost"]) for b in blocks] == [
        (10, 39, 10), (17, 80, 17)]
    assert [x["i"] for x in examples if x["wins"][0] != x["wins"][1]] == [254]
    return dict(examples=examples, totals=totals, blocks=blocks, held=holdout(), calibration=calibration())
