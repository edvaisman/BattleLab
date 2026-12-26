"""Replay and compare complete schedules. Python 3.11+, standard library only.

Run with no arguments on archived rows. To produce an archive from actual
rollouts first use: python3 tools/neon/qualify.py <set> file1 [file2 ...]
Each pair compares the same map, seed, opponent and side. Wins on two sides
of one start are dependent. No independent-game significance claims.
"""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re
from statistics import fmean

ROOT = Path(__file__).resolve().parents[2] / "benchmarks/v3/neon"
MAPS = ["v3_contested_ridge", "v3_mixed_crossing", "v4_wooded_valley", "v4_open_steppe"]
PAIRED = ["v4_paired_" + k for k in ("ridge", "crossing", "valley", "steppe")]
RIVALS = ["command-rules", "neural-v2", "balanced-v1"]
SMALL, STOCK, ES = "distilled_from_233k_46k", "baseline_neural_v2", "distilled_46k_es_best"
ARMS = ["arm_a_unfiltered", "arm_b_no_banner", "arm_c_no_banner_win_wt"]
SEEDS = range(67000000, 67000032)
LEVELS = ["neon-113-v2", "neural-v2"]
STUDENTS = ["distilled_v3_unweighted_46k", "distilled_v3_winwt_46k"]
CAPACITY = ["neural-v2", "neon-45-v1", "clean48_both", "clean118_both", "clean360_both", "specialist_pair"]
EIGHT = ["v4_supply_lines", "v4_river_valley", "v4_wooded_ridge_hidden", "v4_compact_town",
         "v4_paired_ridge", "v4_paired_crossing", "v4_paired_steppe", "v4_paired_valley"]
PINS = {SMALL: "star-v1-b530ba9af2bdd31d", STOCK: "9b78151d1ad89335", ES: "star-v1-b39ace603b3bb55f",
        "distilled_45k_v2": "star-v1-aca5f531cbb7f16c", "distilled_110k_v2": "star-v1-a210c18bc298ebb5",
        ARMS[0]: "star-v1-c0f87ca91fbfd604", ARMS[1]: "star-v1-ef9e8e4f6ea828f4",
        ARMS[2]: "star-v1-596fb37494a1b4d1", STUDENTS[0]: "star-v1-0edede4c7d260a14",
        STUDENTS[1]: "star-v1-73b395d9c239899f", CAPACITY[2]: "star-v1-575574c9edfe6f17",
        CAPACITY[3]: "star-v1-1e08dba712799df7", CAPACITY[4]: "star-v1-eb5a9b1ab2e4e92b",
        CAPACITY[5]: "pair-2531841a476e5640-0213bbdcb63e1301"}
PINS.update({"neural-v2": PINS[STOCK], "neon-45-v1": PINS[SMALL]})



def archive(name):
    return ROOT / (name + "-runs.jsonl.gz")


def check(condition, msg):
    if not condition:
        raise ValueError(msg)


def load(path):
    with (gzip.open(path, "rt", encoding="utf8") if path.suffix == ".gz" else path.open()) as f:
        return [json.loads(line) for line in f]


def stats(row):
    side = row["seat"] if "seat" in row else row["side"]
    points = row["points"]
    winner = row["winner"]
    check(type(side) is int and side in (0, 1), row)
    check(len(points) == 2 and all(type(p) is int and p >= 0 for p in points), row)
    check((2 if points[0] == points[1] else int(points[1] > points[0])) == winner, row)
    check(re.fullmatch("[0-9a-f]{16}", row["digest"]) and row["tick"] > 0, row)
    check(row.get("reason", row.get("end")) in ("control-target", "control-time", "level-time", "empty"), row)
    return (0.5 if winner == 2 else int(winner == side), points[side] - points[1-side])


def mean(values):
    return round(fmean(values), 3)


def summary(rows):
    scores, margins = zip(*(stats(r) for r in rows))
    return dict(starts=len({r["seed"] for r in rows}), games=len(rows), wins=scores.count(1),
                draws=scores.count(0.5), losses=scores.count(0), meanMargin=mean(margins))


def split(rows, name):
    return {str(k): summary([r for r in rows if r[name] == k]) for k in sorted({r[name] for r in rows})}


def compare(rows, baseline):
    def keyed(rs):
        d = {(r["seed"], r.get("rival"), r["seat"]): stats(r) for r in rs}
        check(len(d) == len(rs), "Duplicate match")
        return d
    left, right = keyed(rows), keyed(baseline)
    check(left.keys() == right.keys(), "Mismatched jobs")
    gains = [left[k][0] - right[k][0] for k in left]
    differences = [left[k][1] - right[k][1] for k in left]
    starts = Counter()
    for k, delta in zip(left, gains):
        starts[k[0]] += delta
    def signs(values):
        return [sum(v > 0 for v in values), sum(v == 0 for v in values), sum(v < 0 for v in values)]
    return dict(betterEqualWorse=signs(gains), startsBetterEqualWorse=signs(starts.values()),
                meanChangeInMargin=mean(differences))


def check_reference(rows, source):
    expected = json.loads((ROOT / (source + ".json")).read_text())
    check(len(expected) == len(rows), source)
    def key(item):
        return (item["board"], item["seed"], item["candidate"], item["rival"], item["seat"])
    indexed = {key(item): item for item in expected}
    check(len(indexed) == len(expected) == len({key(r) for r in rows}), source)
    for row in rows:
        wanted = indexed[key(row)]
        if "expected" in wanted:
            wanted.update(wanted.pop("expected"))
            check(row["exact"] is True, row)
        else:
            check(wanted.pop("candDecisions") == row["candGeneralDecisions"] + row["candCommanderDecisions"], row)
        check(all(row[k] == v for k, v in wanted.items()), row)
        check(row["model"] == PINS[row["candidate"]], row)
        stats(row)


def check_models(rows, labels):
    check(len(rows) == len(labels), (len(rows), len(labels)))
    for i, (r, identity) in enumerate(zip(rows, labels)):
        check((r["i"], r["series"], r["board"], r["seed"], r["candidate"], r["rival"], r["seat"]) ==
              (i, *identity), r)
        check(r["model"] == PINS[r["candidate"]], r)
        check(r["reviews"] == (r["tick"] + 80) // 100 and r["accepted"] >= 0, r)
        check(r["candGeneralDecisions"] >= 0 and r["candCommanderDecisions"] >= 0, r)
        stats(r)


def league():
    base = load(archive("fresh"))
    check_models(base, [
        ("fresh", MAPS[seed % 4], seed, name, rival, seat)
        for seed in SEEDS for name in (SMALL, "distilled_45k_v2", "distilled_110k_v2", STOCK)
        for rival in RIVALS for seat in (0, 1)
    ])
    return base


def filtered(rows, write):
    check_models(rows, [
        (series, MAPS[seed % 4], seed, name, RIVALS[0], seat)
        for series, seeds, names in [("r5t3", range(57300000, 57300004), [SMALL, STOCK, ARMS[1]]),
                                     ("filtered", SEEDS, ARMS)]
        for seed in seeds for name in names for seat in (0, 1)
    ])
    check_reference(rows[:24], "r5t3")
    if write:
        return
    matched = [r for r in league() if r["rival"] == RIVALS[0] and r["candidate"] in (SMALL, STOCK)]
    by_name = {name: [r for r in rows[24:] + matched if r["candidate"] == name] for name in [*ARMS, SMALL, STOCK]}
    return {name: {**summary(data), "byMap": split(data, "board"), "bySeat": split(data, "seat"),
                   "vsUnfiltered": compare(data, by_name[ARMS[0]]), "vsOriginal": compare(data, by_name[SMALL])}
            for name, data in by_name.items()}


def finetune(rows, write):
    check_reference(rows, "r5t6")
    check(all(r["i"] == i for i, r in enumerate(rows)), "Incorrect episode indices")
    return compare_model(rows)


def continuation(rows, write):
    check_models(rows, [("continuation", MAPS[seed % 4], seed, ES, rival, seat)
                        for seed in SEEDS for rival in RIVALS for seat in (0, 1)])
    if write:
        return
    return compare_model(rows + [r for r in league() if r["candidate"] in (SMALL, STOCK)])


def compare_model(rows):
    by_name = {name: [r for r in rows if r["candidate"] == name] for name in (SMALL, ES, STOCK)}
    return {name: {**summary(data), "byMap": split(data, "board"), "byRival": split(data, "rival"),
                   "bySeat": split(data, "seat"), "vsOriginal": compare(data, by_name[SMALL])}
            for name, data in by_name.items()}


def paired(rows, write):
    check(len(rows) == 128, "Expected 4 matches per seed")
    for i, row in enumerate(rows):
        seed = 67000000 + i // 4
        j = i % 4
        modes = [["balanced-v1"] * 2] * 2 + [["neon-45-v1", "neural-v2"], ["neural-v2", "neon-45-v1"]]
        check([row["seed"], row["board"], row["generals"]] ==
              [seed, (PAIRED if j else MAPS)[seed % 4], modes[j]], row)
        row["seat"] = int(j == 3)
        row["rival"] = "neural-v2" if j >= 2 else "balanced-v1"
        stats(row)
    if write:
        return
    old, new = rows[::4], rows[1::4]
    contestants = rows[2::4] + rows[3::4]
    original = [r for r in league() if r["candidate"] == SMALL and r["rival"] == "neural-v2"]
    def describe(data):
        return {**summary(data), "byMap": split(data, "board"), "bySeat": split(data, "seat")}
    return dict(originalBalancedFirst=describe(old), pairedBalancedFirst=describe(new),
                balancedChange=compare(new, old), originalNeon45=describe(original),
                pairedNeon45=describe(contestants), studentChange=compare(contestants, original))


def levels(rows, write):
    initial = json.loads((ROOT / "supply-models.json").read_text())
    expected = [(seed, seat, general, commander)
                for seed in range(67110001, 67110017)
                for seat in (0, 1) for general in LEVELS for commander in LEVELS]
    check(len(rows) == len(expected), "4 teams x 16 seeds x 2 sides")
    for row, (seed, seat, general, commander) in zip(rows, expected):
        check([row[k] for k in ("seed", "side", "general", "commander")] ==
              [seed, seat, general, commander], row)
        if seed <= 67110004 and general == commander:
            check([r["digest"] for r in initial if (r["mode"], r["seed"], r["side"]) ==
                   (general, seed, seat)] == [row["digest"]], row)
        check(len(row["pointsByPhase"]) == 3 and row["tick"] <= 3600, row)
        for side in [0, 1]:
            check(row["points"][side] == sum(p[side] for p in row["pointsByPhase"]) // 400, row)
        check(sum(row["methods"].values()) == row["accepted"] == sum(row["roles"].values()), row)
        stats(row)
    if write:
        return
    teams = {(g, c): [dict(r, seat=r["side"]) for r in rows if (r["general"], r["commander"]) == (g, c)]
             for g in LEVELS for c in LEVELS}
    output = {}
    for (general, commander), games in teams.items():
        def advantage(a, side):
            return a[side] - a[1-side]
        def methods(name):
            return {k: mean(g[name].get(k, 0) for g in games) for k in sorted({k for g in games for k in g[name]})}
        output[general + "/" + commander] = dict(
            **summary(games), bySeat=split(games, "seat"),
            vsOldPair=compare(games, teams[LEVELS[1], LEVELS[1]]),
            vs113=compare(games, teams[LEVELS[0], LEVELS[0]]),
            changeToNewGeneral=compare(teams[LEVELS[0], commander], teams[LEVELS[1], commander]),
            changeToNewCommanders=compare(teams[general, LEVELS[0]], teams[general, LEVELS[1]]),
            phaseMargins=[mean(advantage(g["pointsByPhase"][i], g["seat"]) / 400 for g in games)
                          for i in range(3)],
            meanHeldSeconds=[mean(g["owned"][i] / 20 for g in games) for i in range(5)],
            meanMembersInside=[mean(g["inside"][i] / g["tick"] for g in games) for i in range(5)],
            meanConnectedAdvantageSeconds=mean(advantage(g["connected"], g["seat"]) / 20 for g in games),
            meanAccepted=mean(g["accepted"] for g in games),
            meanReassignments=mean(g["changedPost"] for g in games),
            gamesWithOpeningDoubleRelease=sum(sum(t[0] == 20 for t in g["released"]) == 2 for g in games),
            meanOrdersByMethod=methods("methods"), meanOrdersByRole=methods("roles"))
    return output


def openings(rows, write, later=False):
    seeds = EXTRA if later else range(67110001, 67110017)
    jobs = [(seed, seat, team) for seed in seeds for seat in (0, 1) for team in LEVELS]
    check(len(rows) == len(jobs), "Expected %d opening pairs" % len(jobs))
    for (seed, seat, name), r in zip(jobs, rows):
        a, b = r["ordinary"], r["exchanged"]
        for g in (a, b):
            stats(g)
            check((g["seed"], g["seat"], g["team"]) == (seed, seat, name), g)
            check(g["reviews"] == (g["tick"] + 80) // 100, g)
        check(a["before"] == a["after"] == b["before"], a)
        check(re.fullmatch("[0-9a-f]{16}", r["prefix"]), r)
        if a["after"] == b["after"]:
            check(a == b and not r["first"], r)
        for effect in r["first"].values():
            check((effect[0] if isinstance(effect, list) else effect) >= 20, r)
    for a, b in zip(rows[::2], rows[1::2]):
        check(a["plan"] == b["plan"][::-1], "Opening mismatch")
    if write:
        return
    if not later:
        original = {(g["seed"], g["side"], g["general"]): g for g in load(archive("levels"))
                    if g["general"] == g["commander"]}
        for row in rows:
            a = row["ordinary"]
            other = original[(a["seed"], a["seat"], a["team"])]
            # These replays share a labelled council. Digests change with the
            # controller label. Validate the observed physical outcomes instead.
            for field in ("winner", "tick", "points", "remaining", "connected", "owned", "accepted"):
                check(a[field] == other[field], (a, field))
    def describe(games):
        return {**summary(games), "bySeat": split(games, "seat"),
                "meanCenterHeldSeconds": mean(g["owned"][1] / 20 for g in games),
                "meanReservePersonSecondsCenter": mean(sum(g["center"]) / 20 for g in games),
                "meanReservePersonSecondsFarDepot": mean(sum(g["depot"]) / 20 for g in games),
                "gamesWithReservesAtFarDepot": sum(sum(g["depot"]) > 0 for g in games)}
    output = {}
    for name in LEVELS:
        pairs = [r for r in rows if r["ordinary"]["team"] == name]
        baseline = [r["ordinary"] for r in pairs]
        changed = [r["exchanged"] for r in pairs]
        output[name] = dict(ordinary=describe(baseline), exchanged=describe(changed),
                            change=compare(changed, baseline),
                            changedPlans=sum(a["after"] != b["after"] for a, b in zip(baseline, changed)),
                            firstToMove=dict(Counter(r["first"]["motion"][1] for r in pairs if "motion" in r["first"])))
    return output


def clean(rows, write):
    check(len(rows) == 448, "Incomplete distillation comparison")
    check_reference(rows[:64], "r5t7")
    check(all(r["i"] == i and r["series"] == "r5t7" for i, r in enumerate(rows[:64])), "R5-T7 indices")
    check_models([{**r, "i": r["i"] - 64} for r in rows[64:]],
                 [("clean", MAPS[s % 4], s, name, rival, seat)
                  for s in SEEDS for rival in RIVALS for seat in (0, 1) for name in STUDENTS])
    if write:
        return
    field = rows[64:] + [r for r in league() if r["candidate"] in (SMALL, STOCK)]
    matched = {name: [r for r in field if r["candidate"] == name] for name in [SMALL, STOCK, *STUDENTS]}
    return {"reference": split(rows[:64], "candidate"),
            "new": {name: {**summary(panel), "byRival": split(panel, "rival"),
                           "byMap": split(panel, "board"), "bySeat": split(panel, "seat"),
                           "vsOriginal": compare(panel, matched[SMALL])} for name, panel in matched.items()}}


def capacity(rows, write):
    check_models(rows, [("capacity", board, 68300000 + 8*repeat + i, name, "balanced-v1", side)
                        for repeat in range(2) for i, board in enumerate(EIGHT)
                        for name in CAPACITY for side in (0, 1)])
    # The Supply Lines target differs from the other seven. Separate margins.
    out = {}
    for kind in ["supply", "single"]:
        field = [r for r in rows if (r["board"] == EIGHT[0]) == (kind == "supply")]
        matched = {name: [r for r in field if r["candidate"] == name] for name in CAPACITY}
        out[kind] = {name: {**summary(panel), "byMap": split(panel, "board"), "bySeat": split(panel, "seat"),
                            "vsPair": compare(panel, matched["neural-v2"]),
                            "vsSmall": compare(panel, matched["clean48_both"])}
                     for name, panel in matched.items()}
    return out


EXTRA = range(68640000, 68640008)
RATES = ["balanced", "uniform", "clock", "link", "both"]
RESETS = ["reset-hq", "reset-field", "reset-all"]
PINS.update({name: PINS["clean360_both"] + "-" + name for name in RESETS})


def staff(rows, write):
    # The player presets run without a custom council. Check the four archived
    # diagnostics except for the digest, which includes the mode and model ID.
    jobs = [(s, side, g, LEVELS[1-i]) for s in [67110001, *EXTRA]
            for side in (0, 1) for i, g in enumerate(LEVELS)]
    check(len(rows) == len(jobs), "Expected 36 player preset games")
    old = load(archive("levels"))
    levels(old, True)
    live = {n: [] for n in LEVELS}
    ids = {LEVELS[0]: PINS["distilled_110k_v2"], LEVELS[1]: PINS[STOCK]}
    for i, (row, job) in enumerate(zip(rows, jobs)):
        seed, side, general, commander = job
        check(row["i"] == i and tuple(row[k] for k in ("seed", "side", "general", "commander")) == job, row)
        check(row["restored"] is (i < 4), row)
        check(row["mode"] == ("mix-113-pair-v1" if general == LEVELS[0] else "mix-pair-113-v1"), row)
        check(row["fingerprint"] == "staff-v1/" + ids[general] + "/" + ids[commander], row)
        stats(row)
        check(len(row["pointsByPhase"]) == 3 and row["tick"] <= 3600, row)
        check(row["points"] == [sum(p[s] for p in row["pointsByPhase"]) // 400 for s in [0, 1]], row)
        check(sum(row["methods"].values()) == sum(row["roles"].values()) == row["accepted"], row)
        if i < 4:
            prior = next(r for r in old if tuple(r[k] for k in ("seed", "side", "general", "commander")) == job)
            check(all(row[k] == v for k, v in prior.items() if k != "digest"), row)
        else:
            live[general].append(dict(row, seat=side))
    return {name: {**summary(rs), "bySeat": split(rs, "seat"),
                   "vsOtherStaff": compare(rs, live[LEVELS[1-i]])}
            for i, (name, rs) in enumerate(live.items())}


def check_forecast(r):
    stats(r)
    check(r["commander"] == LEVELS[0] and r["opponent"] == "balanced-v1", r)
    check(250 <= r["tick"] <= 3600 and 0 <= r["connected"] <= r["tick"], r)
    check(0 <= r["changes"] <= r["armyDecisions"] <= (r["tick"] + 80)//100, r)
    check(r["first"][0] == 20 and r["accepted"] > 0 and r["rejected"] >= 0, r)
    check(r["treatment"] != "balanced" or not r["changes"], r)
    check(len(r["phases"]) == 3 and all(type(x) is int and x >= 0 for x in r["phases"]), r)
    check(sum(r["phases"]) // 400 == r["points"][r["side"]], r)
    for field in ("prefix", "physical", "decisions", "orders"):
        check(re.fullmatch("[0-9a-f]{16}", r[field]), r)


def forecast(rows, write, later=False):
    targets = RATES + LEVELS[::-1] if later else RATES
    seeds = EXTRA if later else range(67110001, 67110017)
    jobs = [(n, seat, t) for n in seeds for seat in (0, 1) for t in targets]
    check(len(jobs) == len(rows), "Expected %d profile games" % len(jobs))
    prefix = {}
    groups = {k: [] for k in targets}
    for r, (n, seat, t) in zip(rows, jobs):
        check((r["seed"], r["side"], r["treatment"]) == (n, seat, t), r)
        check_forecast(r)
        check(r["prefix"] == prefix.setdefault((n, seat), r["prefix"]), "Unequal start")
        groups[t].append(dict(r, seat=seat))
    if write:
        return
    # Reuse the completed crossed-role matches on the original 16 starts.
    # Full neural teams and our forecasts all use the same field network.
    if not later:
        base = load(archive("levels"))
        levels(base, True)
        for name in LEVELS:
            groups[name] = [dict(g, seat=g["side"]) for g in base
                            if g["general"] == name and g["commander"] == LEVELS[0]]
    else:
        # Independently verify the recorded ordinary 113K games.
        old = [r["ordinary"] for r in load(archive("replication")) if r["ordinary"]["team"] == LEVELS[0]]
        check(len(old) == len(groups[LEVELS[0]]), "Missing opening games")
        for a, b in zip(groups[LEVELS[0]], old):
            for field in ("seed", "seat", "winner", "points", "tick", "accepted", "remaining"):
                check(a[field] == b[field], (a, field))
            check(a["connected"] == b["connected"][a["side"]], a)
    def impact(a, b):
        def changed(k):
            return sum(r[k] != s[k] for r, s in zip(groups[a], groups[b]))
        return {**compare(groups[a], groups[b]), "changedFirstOrders": changed("first"),
                "changedPlans": changed("decisions"), "changedOrders": changed("orders"),
                "changedAt250": changed("physical"), "differentFinalScores": changed("points")}
    return dict(sides={k: {**summary(g), "bySeat": split(g, "seat"),
                           "vs113": compare(g, groups[LEVELS[0]]), "vsOldHQ": compare(g, groups[LEVELS[1]])}
                       for k, g in groups.items()},
                switches={a + " compared with " + b: impact(a, b) for a, b in [
                    ("uniform", "balanced"), ("clock", "uniform"), ("link", "uniform"),
                    ("both", "clock"), ("both", "link"), ("both", "uniform")]})


def memory(rows, write):
    check_models(rows, [("capacity", board, 68300000 + 8*repeat + i, name, "balanced-v1", side)
                        for repeat in range(2) for i, board in enumerate(EIGHT)
                        for side in (0, 1) for name in RESETS])
    for r in rows:
        for i, key in enumerate(("candGeneralDecisions", "candCommanderDecisions")):
            check(0 <= r["changes"][i] <= r["counts"][i] <= r[key], r)
            if r["candidate"] == RESETS[1-i]:
                check(not r["counts"][i], r)
    if write:
        return
    base = load(archive("capacity"))
    capacity(base, True)
    matched = [r for r in base if r["candidate"] == "clean360_both"]
    out = {}
    for name in RESETS:
        data = [r for r in rows if r["candidate"] == name]
        changed = {k: [sum(r[k][i] for r in data) for i in (0, 1)] for k in ("changes", "counts")}
        result = {"roleCounts": changed, "byMap": split(data, "board")}
        for kind in ["supply", "single"]:
            def section(games):
                return [r for r in games if (r["board"] == EIGHT[0]) == (kind == "supply")]
            result[kind] = dict(full=summary(section(matched)), reset=summary(section(data)),
                                change=compare(section(data), section(matched)))
        out[name] = result
    return out


NEW_PAIR = ("teacher-19", "student-19")
PINS.update({NEW_PAIR[0]: "neon-l11-1c10ad3d30ab1a4a", NEW_PAIR[1]: "748695c5df80157d"})


def teachers(rows, write):
    check_models(rows, [("capacity", board, 68300000 + 8*repeat + i, name, "balanced-v1", seat)
                        for repeat in range(2) for i, board in enumerate(EIGHT)
                        for seat in (0, 1) for name in NEW_PAIR])
    if write:
        return
    base = load(archive("capacity"))
    capacity(base, True)
    out = {}
    for kind in ["supply", "single"]:
        field = [r for r in base + rows if (r["board"] == EIGHT[0]) == (kind == "supply")]
        matched = {name: [r for r in field if r["candidate"] == name] for name in (*NEW_PAIR, *CAPACITY)}
        out[kind] = {name: {**summary(matched[name]), "byMap": split(matched[name], "board"),
                            "bySeat": split(matched[name], "seat"),
                            "vsOriginal": compare(matched[name], matched["neural-v2"]),
                            "vsSmall": compare(matched[name], matched["neon-45-v1"]),
                            "vsOur2M": compare(matched[name], matched["clean360_both"]),
                            "vsTeacher": compare(matched[name], matched["teacher-19"])}
                     for name in NEW_PAIR}
    return out


CROSS = ("original-school19", "school19-original")
PINS.update({CROSS[0]: "staff-v1/9b78151d1ad89335/748695c5df80157d",
             CROSS[1]: "staff-v1/748695c5df80157d/9b78151d1ad89335"})


def teacher_staff(rows, write):
    names = (*NEW_PAIR, *CROSS)
    check_models(rows, [("teacherSupply", EIGHT[0], seed, name, "balanced-v1", seat)
                        for seed in EXTRA for seat in (0, 1) for name in names])
    other = load(archive("replication"))
    openings(other, True, True)
    ref = [r for r in other if r["ordinary"]["team"] == "neural-v2"]
    original = [dict(r["ordinary"], rival="balanced-v1") for r in ref]
    matched = {name: [r for r in rows if r["candidate"] == name] for name in names}
    def plan(r):
        first = r["first"]
        return [first["id"], first["focus"], first["transfers"]]
    for j, pair in enumerate(ref):
        check(plan(matched[CROSS[0]][j]) == pair["plan"][0], "Original opening mismatch")
        check(plan(matched[CROSS[1]][j]) == plan(matched[NEW_PAIR[1]][j]), "Student opening mismatch")
    if write:
        return
    return {name: {**summary(games), "bySeat": split(games, "seat"),
                   "openings": dict(Counter(r["first"]["id"] for r in games)),
                   "vsOriginal": compare(games, original),
                   "vsStudent": compare(games, matched[NEW_PAIR[1]]),
                   "vsTeacher": compare(games, matched[NEW_PAIR[0]])}
            for name, games in matched.items()}


SETS = dict(filtered=filtered, finetune=finetune, continuation=continuation, paired=paired,
            levels=levels, staff=staff, openings=openings, clean=clean, capacity=capacity, memory=memory, teachers=teachers,
            replication=lambda r, w: openings(r, w, True), forecast=forecast, teacher_staff=teacher_staff,
            followup=lambda r, w: forecast(r, w, True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("group", nargs="?", choices=SETS)
    parser.add_argument("files", nargs="*", type=Path)
    args = parser.parse_args()
    report = {}
    for name in [args.group] if args.group else SETS:
        if args.files:
            rows = [r for f in args.files for r in load(f)]
            check(bool(rows), "Empty input")
            if "i" in rows[0]:
                rows.sort(key=lambda r: r["i"])
            for row in rows:
                row.pop("p95ms", None)
            SETS[name]([r.copy() for r in rows], True)
            frozen = "".join(json.dumps(r, separators=(",", ":")) + "\n" for r in rows)
            with archive(name).open("xb") as f:
                f.write(gzip.compress(frozen.encode(), mtime=0))
            print("wrote", name, len(rows))
        else:
            report[name] = SETS[name](load(archive(name)), False)
    if report:
        print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
