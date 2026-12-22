"""Reconcile the four rule assignments and the short command experiment.

Usage from the repository root
  python3 tools/profiles/archer_report.py --collect WORK_DIR
  python3 tools/profiles/archer_report.py --csv archer-battles.csv
Only --collect writes the evidence directory. No third-party packages.
"""
import argparse
import csv
import json
import statistics
from collections import Counter
from itertools import combinations
from pathlib import Path

BASE = Path("benchmarks/v3/profiles")
PROOF = BASE / "archer-study"
MAPS = dict(zip(("v3_contested_ridge", "v3_mixed_crossing", "v4_wooded_valley", "v4_open_steppe"),
                ("Ridge", "Crossing", "Valley", "Steppe")))
GENERALS = [x + "-v1" for x in ("balanced", "daring", "disciplined", "maneuvering", "economical")]
MODES = ("ordinary", "hold", "outside", "press-entry")
ENDS = ("ordinary", "revised", "only0", "only1")
LIMIT = {"control-time", "level-time"}


def key(i):
    stage, k = divmod(i, 80)
    pairing, k = divmod(k, 8)
    rev, slot = divmod(k, 4)
    a, b = list(combinations(GENERALS, 2))[pairing]
    m = (slot + pairing + rev) % 4
    return list(MAPS)[m], 18100000 + m * 10000 + stage, ([b, a] if rev else [a, b])


def lines(path):
    return [json.loads(x) for x in path.read_text().splitlines() if x.strip()]


def dump(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def read_json(path):
    return json.loads(path.read_text())


def index(rows):
    data = {}
    for row in rows:
        i = row["i"]
        assert i not in data and 0 <= i < 320, ("duplicate or bad row", i)
        assert (row["map"], row["seed"], row["generals"]) == key(i), ("wrong assignment", i)
        data[i] = row
    return data


def attach(full, sides, probe):
    assert full["i"] == sides["i"] == probe["i"]
    # In the independent entry probe the reference is the unrestricted correction.
    assert all(full["revised"][k] == v for k, v in probe["ordinary"].items()), ("entry control", full["i"])
    return {**full, "only0": sides["only0"], "only1": sides["only1"], "order": probe["trial"]}


def collect(folder):
    arms = [index(row for worker in range(4) for row in lines(folder / f"{task}{worker}.jsonl"))
            for task in ("run", "side", "entry")]
    assert all(len(data) == 320 for data in arms), [len(data) for data in arms]
    games = [attach(*(data[i] for data in arms)) for i in range(320)]
    refs = lines(folder / "ridge.jsonl")
    order = read_json(folder / "order.json")
    validate(games, refs, order)
    variants = collect_variants(folder, games)
    write_case(folder, refs, order)
    for board, name in MAPS.items():
        (PROOF / (name.lower() + ".jsonl")).write_text(
            "".join(dump(row) + "\n" for row in games if row["map"] == board))
    for name, block in (("examples", variants[:80]), ("repeat", variants[80:])):
        (PROOF / f"variants-{name}.jsonl").write_text("".join(dump(row) + "\n" for row in block))


def write_case(folder, refs, order):
    positions = verify_positions(folder / "positions.json", order)
    details = []
    for row in refs:
        if row["mask"] not in [0, 3, 7, 11, 12, 13, 14, 15]:
            continue
        raw = read_json(folder / f"exchange-{row['mask']}.json")
        assert raw["checksums"]["2919"] == row["checkpoint"]
        assert raw["checksums"][str(row["end"]["tick"])] == row["end"]["digest"]
        # The complete position series is regenerated for the interactive viewer.
        keep = {2920, 3662, 3720, 3920, 3935, 4400, 5000, 5920, 6149, 6400, 8400}
        raw["frames"] = [f for f in raw["frames"] if f["t"] in keep]
        raw["reviews"] = [v for v in raw["reviews"] if v["orders"] or v["tick"] in (3720, 3920)]
        details.append(raw)
    check_exchange(refs, details)
    PROOF.mkdir(parents=True, exist_ok=True)
    (PROOF / "subsets.jsonl").write_text("".join(dump(row) + "\n" for row in refs))
    (PROOF / "exchange.jsonl").write_text("".join(dump(row) + "\n" for row in details))
    (PROOF / "positions.json").write_text(dump(positions)+"\n")
    (PROOF / "order.json").write_text(json.dumps(order, indent=2) + "\n")


def check_exchange(refs, details):
    expected = {r["mask"]: r for r in refs}
    logs = {r["mask"]: r for r in details}
    assert len(details) == 8 and set(logs) == {0, 3, 7, 11, 12, 13, 14, 15}
    for m, raw in logs.items():
        row = expected[m]
        assert raw["checksums"]["2919"] == row["checkpoint"]
        assert raw["checksums"][str(row["end"]["tick"])] == row["end"]["digest"]
        assert len(set(raw["ids"])) == 20
        for frame in raw["frames"]:
            for j in (0, 1):
                assert sum(a[3] for n, a in enumerate(frame["units"])
                           if raw["ids"][n].startswith(f"side{j}_")) == frame["in"][j]
            active = max(frame["in"]) >= frame["min"]
            a, b = frame["in"]
            assert frame["lead"] == (0 if active and 10*a > 11*b else 1 if active and 10*b > 11*a else -1)

    def frame(mask, tick):
        return next(x for x in logs[mask]["frames"] if x["t"] == tick)

    def plan(mask, tick):
        return next(x for x in logs[mask]["reviews"] if x["tick"] == tick and x["side"] == 1)

    # Each observed change can be checked in the time series, not just the text.
    assert frame(0, 2920)["units"] == frame(15, 2920)["units"]
    assert frame(0, 2920)["bows"][1][2] == -4 and frame(15, 2920)["bows"][1][2] == 47.54
    assert frame(0, 3662)["in"] == [794, 721] and frame(15, 3662)["in"] == [791, 753]
    for mask, tick in [(0, 3720), (15, 3920)]:
        decision = plan(mask, tick)
        assert decision["plan"] == "press" and decision["focus"] == 1
        assert decision["contact"]["observed"] <= decision["contact"]["received"] <= tick
        assert any(o["id"] == "side1_5" for o in decision["orders"])
    assert plan(15, 3720)["plan"] == "continue"
    assert expected[15]["triggers"]["side1_5"] == 3935
    for mask, people in [(0, [23, 23]), (15, [130, 121])]:
        assert frame(mask, 6149)["units"][logs[mask]["ids"].index("side1_5")][2:] == people


def collect_variants(folder, games):
    # A second copy of the runner was executed against Gemini's unmodified
    # 24165c6 patch in a detached db46c03 checkout, before porting the selector.
    independent = index(row for j in range(2) for row in lines(folder / f"outside{j}.jsonl"))
    four = index(row for j in range(4) for row in lines(folder / f"variant{j}.jsonl"))
    assert set(independent) == set(range(80))
    assert set(four) == set(range(80)) | set(range(240, 320))
    for i, row in independent.items():
        assert row["ordinary"] == games[i]["ordinary"], ("outside baseline", i)
        assert row["revised"] == four[i]["final"]["outside"], ("outside patch", i)
        four[i]["patch"] = dict(ordinary=row["ordinary"]["digest"], outside=row["revised"]["digest"],
                                first=row["first"], firstClaim=row["firstClaim"])
    for i, row in four.items():
        check_variant(games[i], row)
    return [four[i] for i in sorted(four)]


def check_variant(game, row):
    i = game["i"]
    assert row["i"] == i and (row["map"], row["seed"], row["generals"]) == key(i)
    end, common = row["final"], row["common"]
    assert set(end) == set(common["arms"]) == set(MODES)
    assert end["ordinary"] == game["ordinary"] and end["hold"] == game["revised"], ("repeat", i)
    assert common["tick"] == min(a["tick"] for a in end.values())
    if i < 80:
        for mode in ("ordinary", "outside"):
            assert row["patch"][mode] == end[mode]["digest"]
        if row["patch"]["first"] is None:
            assert end["ordinary"] == end["outside"]
    else:
        assert i >= 240 and "patch" not in row
    for mode in MODES:
        finish = end[mode]
        check_arm(row, finish)
        arm = common["arms"][mode]
        assert sum(arm["control"]) <= common["tick"]
        assert sum(arm["without"]) <= common["tick"]
        if common["tick"] == finish["tick"]:
            assert all(finish[k] == arm[k] for k in arm if k != "inside")
        for j in (0, 1):
            assert 0 <= finish["alive"][j] <= arm["alive"][j] <= 1500
            assert 0 <= finish["archers"][j] <= arm["archers"][j] <= 300
            assert arm["inside"][j] <= arm["alive"][j]
            assert arm["control"][j] <= finish["control"][j]
    case = row["divergence"]
    if not case:
        assert end["hold"] == end["press-entry"]
        return
    assert case["changed"][0] == case["unit"] and case["changed"] == sorted(set(case["changed"]))
    assert case["issued"] <= case["t"] and 0 <= case["last"] - case["t"] + 1 <= 400
    for k in ("hold", "press"):
        a = case[k]
        assert bool(a["entry"]) == (a["peak"] >= case["need"])
        if a["entry"]:
            assert case["t"] <= a["entry"] <= case["last"]
        assert 0 <= a["last"]["inside"] <= a["last"]["alive"] <= case["initial"]["alive"]


def windows(cases, k):
    # Always measured while both arms are under this assignment.
    def lost(q):
        return q["initial"]["alive"] - q[k]["last"]["alive"]
    return dict(entered=sum(bool(q[k]["entry"]) for q in cases),
                headcount_ticks=sum(q[k]["peopleTicks"] for q in cases),
                lost=sum(lost(q) for q in cases),
                with_losses=sum(lost(q) > 0 for q in cases),
                margin_ticks=sum(q[k]["last"]["margin"] - q["initial"]["margin"] for q in cases))


def variant_report(data):
    cases = [g["divergence"] for g in data if g["divergence"]]

    def policy(k):
        def totals(where, item):
            return sum(sum(row[where][k][item] if where == "final" else
                           row[where]["arms"][k][item]) for row in data)

        ds = [sum(g["common"]["arms"][k]["alive"]) - sum(g["common"]["arms"]["ordinary"]["alive"])
              for g in data]
        return dict(alive=totals("common", "alive"), archers=totals("common", "archers"),
                    spent_presence=totals("common", "emptyPresence"),
                    gain_tie_loss=sign(ds), median_change=statistics.median(ds),
                    final_alive=totals("final", "alive"), final_archers=totals("final", "archers"),
                    changed_from_game=sum(r["final"][k]["winner"] != r["final"]["ordinary"]["winner"]
                                          for r in data),
                    changed_from_hold=sum(r["final"][k]["winner"] != r["final"]["hold"]["winner"]
                                          for r in data),
                    draws=sum(r["final"][k]["winner"] == 2 for r in data),
                    at_limit=sum(r["final"][k]["reason"] in LIMIT for r in data),
                    duration_ticks=sum(r["final"][k]["tick"] for r in data))

    return dict(starts=len(data), policies={k: policy(k) for k in MODES},
                presses=dict(affected=len(cases), multiple=sum(len(c["changed"]) > 1 for c in cases),
                             fresh=sum(c["t"] == c["issued"] for c in cases),
                             hold=windows(cases, "hold"), press=windows(cases, "press"),
                             survivor_gain_same_loss=sign(q["press"]["last"]["alive"]
                                                          - q["hold"]["last"]["alive"] for q in cases),
                             position_gain_same_loss=sign(q["press"]["last"]["margin"]
                                                          - q["hold"]["last"]["margin"] for q in cases)))


def variant_table(rows, path):
    with path.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["Map", "Seed", "Vermilion", "Indigo", "Movement rule", "Compared at (s)",
                         "Army survivors then", "Foot archers then", "Foot archers without arrows inside (person s)",
                         "Winner", "Finish (s)", "Vermilion points", "Indigo points", "Ending", "Army survivors",
                         "Foot archers", "Digest", "First different push vs Hold", "Formation", "Target number",
                         "Peak inside", "Reached target", "Formation losses in window"])
        for g in rows:
            names = [s.removesuffix("-v1").title() for s in g["generals"]] + ["Draw"]
            for k in MODES:
                a, b = g["common"]["arms"][k], g["final"][k]
                case = g["divergence"]
                probe = None if not case or k not in ("hold", "press-entry") else (
                    case["hold"] if k == "hold" else case["press"])
                writer.writerow([MAPS[g["map"]], g["seed"], *names[:2], k, g["common"]["tick"]/20,
                                 sum(a["alive"]), sum(a["archers"]), sum(a["emptyPresence"])/20,
                                 names[b["winner"]], b["tick"]/20, *points(b), b["reason"],
                                 sum(b["alive"]), sum(b["archers"]), b["digest"],
                                 *([case["t"]/20, case["unit"], case["need"], probe["peak"],
                                    bool(probe["entry"]), case["initial"]["alive"]-probe["last"]["alive"]]
                                   if probe else [""]*6)])


def points(arm):
    return [n // 20 for n in arm["control"]]


def ahead(ticks):
    a, b = (n // 20 for n in ticks)
    return 0 if a > b else 1 if a < b else 2


def check_arm(row, arm):
    assert arm["winner"] in (0, 1, 2)
    assert len(arm["control"]) == 2 and min(arm["control"]) >= 0
    assert sum(arm["control"]) <= arm["tick"]
    if "reason" in arm:
        cap = 9600 if row["map"] == "v3_mixed_crossing" else 8400
        assert arm["tick"] <= cap
        if arm["reason"] in LIMIT:
            assert arm["tick"] == cap and max(arm["control"]) < 2400
        if arm["reason"] == "control-target":
            assert max(arm["control"]) == 2400
        if arm["reason"] in LIMIT | {"control-target"}:
            assert ahead(arm["control"]) == arm["winner"]
    assert len(arm["digest"]) == 16


def check_game(r):
    a, b, same = r["ordinary"], r["revised"], r["common"]
    assert same["tick"] == min(a["tick"], b["tick"])
    if r["first"] is None:
        assert a == b and r["firstClaim"] is None
        assert all(r[k]["digest"] == a["digest"] for k in ENDS)
    else:
        first = r["first"]
        assert 0 < first["tick"] <= same["tick"] and first["advance"] > 0
        assert 0 < first["alive"] <= 150
        assert not r["firstClaim"] or r["firstClaim"] >= first["tick"]
    for k in ENDS:
        end = r[k]
        check_arm(r, end)
        for n, bow in zip(end["alive"], end["archers"], strict=True):
            assert 0 <= bow <= 300 and bow <= n <= 1500
    for k, end in [("base", a), ("trial", b)]:
        at = same[k]
        if same["tick"] == end["tick"]:
            assert all(end[field] == value for field, value in at.items())
        for j in (0, 1):
            assert end["alive"][j] <= at["alive"][j] <= 1500
            assert end["archers"][j] <= at["archers"][j] <= 300
            assert 0 <= at["control"][j] <= end["control"][j]
        assert sum(at["without"]) <= same["tick"]
    t = r["order"]
    if t:
        check_arm(r, t["result"])
        assert t["initial"]["inside"] < t["need"] and 0 <= t["last"] - t["t"] + 1 <= 400
        if t["firstTargetChange"]:
            assert t["t"] <= t["firstTargetChange"] <= t["last"]
        else:
            assert t["result"]["digest"] == b["digest"]
        for k in ("standard", "follow"):
            f = t[k]
            assert bool(f["entry"]) == (f["peak"] >= t["need"])
            if f["entry"]:
                assert t["t"] <= f["entry"] <= t["last"]


def validate(games, refs, order, *, starts=320):
    data = index(games)
    assert starts in (80, 320) and set(data) == set(range(starts))
    for row in games:
        check_game(row)
    # The published Ridge league predates the study helper.
    league = read_json(BASE / "field-release" / "league-v8.json")
    old = {tuple(game["generals"]): game["suite"]["digest"] for game in league}
    actual = {tuple(game["generals"]): game["ordinary"]["digest"]
              for game in games if game["seed"] == 18100000}
    assert len(old) == 20 and actual == old
    pilot = data[14]
    arms = {x["mask"]: x for x in refs}
    assert len(refs) == 16 and set(arms) == set(range(16))
    assert len({x["checkpoint"] for x in refs}) == 1
    for m, k in [(0, "ordinary"), (3, "only0"), (12, "only1"), (15, "revised")]:
        assert arms[m]["end"]["digest"] == pilot[k]["digest"]
    assert {m for m, arm in arms.items() if arm["end"]["winner"] == 1} == {11, 15}
    checks = {r["id"]: r for r in order["results"]}
    for name in ("unchanged", "reload-once", "reload-order"):
        assert checks[name]["digest"] == pilot["revised"]["digest"]
    assert order["order"]["task"] == "secure" and order["order"]["method"] == "push"
    assert order["order"]["tick"] == 5920 and order["before"]["inside"] == 9
    assert pilot["order"]["result"]["digest"] == checks["one-assignment"]["digest"]
    assert pilot["order"]["last"] == 6319
    assert pilot["order"]["need"] == 71 and pilot["order"]["follow"]["entry"] == 6001
    assert pilot["order"]["standard"]["peak"] == 31 and pilot["order"]["follow"]["peak"] == 113
    assert checks["one-review"]["winner"] == 1 and checks["one-assignment"]["winner"] == 0

def changed(g):
    return g["ordinary"]["winner"] != g["revised"]["winner"]


def delta(g, units="alive", common=True):
    a, b = ((g["common"]["base"], g["common"]["trial"]) if common else (g["ordinary"], g["revised"]))
    return sum(b[units]) - sum(a[units])


def sign(values):
    values = list(values)
    return [sum(v > 0 for v in values), values.count(0), sum(v < 0 for v in values)]


def wdl(pairs):
    return sign(0 if w == 2 else 1 if w == side else -1 for w, side in pairs)


def interaction(row):
    if not changed(row):
        return "same"
    old, new = (row[key]["winner"] for key in ("ordinary", "revised"))
    if 2 in (old, new):
        return "draw"
    winner_only = row[f"only{new}"]["winner"]
    loser_only = row[f"only{old}"]["winner"]
    if 2 in (winner_only, loser_only):
        return "one-sided draw"
    if winner_only == new:
        return "either" if loser_only == new else "eventual winner only"
    return "eventual loser only" if loser_only == new else "both required"


def report(games):
    cases = [r for r in games if r["first"]]
    swaps = [r for r in games if changed(r) and 2 not in (r["ordinary"]["winner"], r["revised"]["winner"])]
    leading = [r for r in swaps if ahead(r["common"]["trial"]["control"]) == r["revised"]["winner"]]
    solo = [(r["only0"]["winner"], r["only1"]["winner"]) for r in games]
    def clock(at):
        ds = [delta(g, common=at) for g in games]
        bows = sum(delta(g, "archers", at) for g in games)
        return dict(alive=sum(ds), archers=bows, other=sum(ds)-bows, median=statistics.median(ds),
                    gain_tie_loss=sign(ds), mean=round(statistics.mean(ds), 3),
                    totals=[sum(sum(row[name]["alive"]) for row in
                                 ([g["common"] for g in games] if at else games))
                             for name in (("base", "trial") if at else ("ordinary", "revised"))])
    return {
        "starts": len(games), "affected": len(cases),
        "swaps": len(swaps), "winner_changed": sum(changed(r) for r in games),
        "interaction": dict(Counter(interaction(r) for r in games)),
        "already_ahead": len(leading),
        "of_those_no_lead_if_recounted": sum(
            ahead(r["common"]["trial"]["without"]) != r["revised"]["winner"] for r in leading),
        "equal_time": clock(True), "own_finish": clock(False),
        "at_limit": [sum(g[k]["reason"] in LIMIT for g in games) for k in ENDS[:2]],
        "draws": [sum(g[k]["winner"] == 2 for g in games) for k in ENDS[:2]],
        "longer_equal_shorter": sign(g["revised"]["tick"] - g["ordinary"]["tick"] for g in games),
        "mean_duration_delta_seconds": round(statistics.mean(
            g["revised"]["tick"] - g["ordinary"]["tick"] for g in games) / 20, 3),
        "rule_wdl": wdl((w, seat) for pair in solo for seat, w in enumerate(pair)),
        "rule_sweeps": solo.count((0, 1)), "old_sweeps": solo.count((1, 0)),
        "same_winner_both_allocations": sum(a == b for a, b in solo),
        "order": orders(games),
    }


def orders(games):
    chosen = [g for g in games if g["order"]]
    arms = [g["order"] for g in chosen]
    return dict(eligible=len(arms), different_target=sum(bool(t["firstTargetChange"]) for t in arms),
                standard=windows(arms, "standard"), follow=windows(arms, "follow"),
                entered_follow_only=sum(bool(q["follow"]["entry"]) and not q["standard"]["entry"] for q in arms),
                entered_standard_only=sum(bool(q["standard"]["entry"]) and not q["follow"]["entry"] for q in arms),
                windows_under_20s=sum(t["last"]-t["t"]+1 < 400 for t in arms),
                changes=sign(int(q["result"]["winner"] == q["side"])-int(g["revised"]["winner"] == q["side"])
                             for g, q in zip(chosen, arms)),
                wins=[wdl((g[k]["winner"] if k == "revised" else q["result"]["winner"], q["side"])
                          for g, q in zip(chosen, arms)) for k in ("revised", "follow")])


def all_reports(games):
    replicated = [g for g in games if g["i"] in (*range(8, 12), *range(28, 36), *range(44, 48))]
    gemini = report(replicated)
    assert gemini["starts"] == 16 and gemini["affected"] == 13
    assert (gemini["own_finish"]["alive"], gemini["own_finish"]["archers"]) == (1233, 1080)
    return {
        "overall": report(games),
        "gemini": gemini,
        "fresh": report([r for r in games if r["i"] >= 80]),
        "by_map": {label: report([g for g in games if g["map"] == name]) for name, label in MAPS.items()},
        "by_seed_offset": {str(k): report([g for g in games if g["i"]//80 == k]) for k in range(4)},
        "profile_wdl": {profile: {
            arm: wdl((g[arm]["winner"], g["generals"].index(profile))
                     for g in games if profile in g["generals"]) for arm in ENDS[:2]
        } for profile in GENERALS},
    }


def table(games, path):
    with path.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["Map", "Seed", "Vermilion", "Indigo", "First changed unit", "Change at (s)",
                         "First different claim (s)", "Compared at (s)", "Extra survivors then",
                         "Extra archers then", "Extra survivors at own finish", "Extra archers at own finish",
                         "Result pattern", *[f"{label} {stat}" for label in
                          ("Original", "Revised", "Vermilion only", "Indigo only") for stat in
                          ("winner", "finish (s)", "Vermilion points", "Indigo points", "ending", "digest")],
                         "First eligible formation", "Order at (s)", "Initially inside", "Required for study",
                         "Peak under revised rule", "Peak when following order", "Winner with one order freed"])
        for g in games:
            names = [s.removesuffix("-v1").title() for s in g["generals"]] + ["Draw"]
            trial = g["order"]
            writer.writerow([MAPS[g["map"]], g["seed"], *names[:2],
                             g["first"]["unit"] if g["first"] else "", g["first"]["tick"]/20 if g["first"] else "",
                             g["firstClaim"]/20 if g["firstClaim"] else "", g["common"]["tick"]/20, delta(g),
                             delta(g, "archers"), delta(g, common=False), delta(g, "archers", False), interaction(g),
                             *[v for arm in ENDS for a in [g[arm]] for v in
                               (names[a["winner"]], a["tick"]/20, *points(a), a["reason"], a["digest"])],
                             *([trial["unit"], trial["t"]/20, trial["initial"]["inside"], trial["need"],
                                trial["standard"]["peak"], trial["follow"]["peak"], names[trial["result"]["winner"]]]
                               if trial else [""]*7)])



def verify_positions(path, order):
    # Test the same sample clocks, formation counts and field readouts used by the viewer.
    trail = read_json(path)
    i = trail["selected"]
    assert trail["ids"][i] == order["selected"] and len(trail["ids"]) == 20
    assert trail["radius"] == 64
    for mode, frames in trail["frames"].items():
        row = next(r for r in order["results"] if r["id"] == mode)
        ticks = [f["t"] for f in frames]
        assert ticks == sorted(set(ticks)) and ticks[0] == 5920 and ticks[-1] == 8400
        for f in frames:
            assert len(f["units"]) == 20
            for side in (0, 1):
                assert sum(a[3] for j, a in enumerate(f["units"])
                           if trail["ids"][j].startswith(f"side{side}_")) == f["inside"][side]
        for s in row["samples"]:
            f = frames[ticks.index(s["t"])]
            assert f["units"][i][2:] == [s["alive"], s["inside"]]
            assert f["score"] == s["control"] and f["inside"] == s["zone"]
    a, b = trail["frames"]["unchanged"], trail["frames"]["one-assignment"]
    assert [v["t"] for v in a] == [v["t"] for v in b]
    assert a[0]["units"] == b[0]["units"]
    assert a[0]["aim"] != b[0]["aim"]
    return trail


def make_html(games, refs, order, trail, path, variants=None, depth=None, release=None):
    def pack(g):
        return dict(i=g["i"], m=MAPS[g["map"]], board=g["map"], generals=g["generals"], s=g["seed"],
                    names=[x.removesuffix("-v1").title() for x in g["generals"]],
                    changed=g["first"] is not None,
                    wins=[g[k]["winner"] for k in ENDS],
                    score=[points(g[k]) for k in ENDS[:2]],
                    seconds=[g[k]["tick"]/20 for k in ENDS[:2]],
                    timed=[g[k]["reason"] in LIMIT for k in ENDS[:2]],
                    delta=[delta(g), delta(g, common=False)],
                    bows=[delta(g, "archers"), delta(g, "archers", False)],
                    loss=None if not g["order"] else [
                        g["order"]["initial"]["alive"]-g["order"][k]["last"]["alive"] for k in ("standard", "follow")],
                    entry=None if not g["order"] else [
                        bool(g["order"][k]["entry"]) for k in ("standard", "follow")])
    data = dict(trail=trail, variants=variants, release=release, games=[pack(g) for g in games],
                masks={r["mask"]: dict(score=points(r["end"]), winner=r["end"]["winner"],
                                      t=r["end"]["tick"]/20, bows=r["end"]["archers"]) for r in refs})
    if depth is not None:
        assert [f["t"] for f in depth["trail"]] == [f["t"] for f in trail["frames"]["unchanged"]]
        assert 6532 in [f["t"] for f in depth["trail"]]
        data["trail"] = {**trail, "frames": {**trail["frames"], "entry": depth["trail"]}}
        labels = {"first-71": "71 inside", "first-113": "113 inside",
                  **{f"review-{n}": f"{5*n} seconds" for n in range(1, 5)}}
        data["stops"] = [dict(label=labels[a["id"]], points=points(a["final"]), winner=a["winner"])
                         for a in sorted(depth["results"], key=lambda x: x["restored"]) if a["id"] in labels]
    template = Path(__file__).with_name("archer-view.html").read_text()
    assert template.count("__BATTLE_DATA__") == 1
    path.write_text(template.replace("__BATTLE_DATA__", dump(data).replace("<", "\\u003c")))


def load_depth(order, trail):
    # The initial Ridge-only evidence also works without the later trials.
    if not (PROOF/"depth.json").is_file():
        return None
    from archer_controls import check_depth
    depth = read_json(PROOF/"depth.json")
    check_depth(depth, order, trail)
    return depth


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path, help="Directory containing four shards per condition")
    parser.add_argument("--csv", type=Path)
    parser.add_argument("--variants-csv", type=Path)
    parser.add_argument("--html", type=Path)
    parser.add_argument("--case-html", type=Path, help="Build just the Ridge replay from four evidence files")
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Run without -O so all cross-checks are enabled")
    if args.case_html:
        if args.collect or args.csv or args.html or args.variants_csv:
            parser.error("Use --case-html by itself")
        refs, order = lines(PROOF / "subsets.jsonl"), read_json(PROOF / "order.json")
        check_exchange(refs, lines(PROOF / "exchange.jsonl"))
        assert len(refs) == 16 and {g["mask"] for g in refs if g["end"]["winner"] == 1} == {11, 15}
        trail = verify_positions(PROOF / "positions.json", order)
        make_html([], refs, order, trail, args.case_html, depth=load_depth(order, trail))
        print("Ridge replay verified")
        return
    if args.collect:
        collect(args.collect)
    games = sorted((g for m in MAPS.values() for g in lines(PROOF / (m.lower()+".jsonl"))), key=lambda r: r["i"])
    refs, order = lines(PROOF / "subsets.jsonl"), read_json(PROOF / "order.json")
    validate(games, refs, order)
    check_exchange(refs, lines(PROOF / "exchange.jsonl"))
    trail = verify_positions(PROOF / "positions.json", order)
    variants = [row for name in ("examples", "repeat") for row in lines(PROOF / f"variants-{name}.jsonl")]
    assert list(index(variants)) == list(range(80)) + list(range(240, 320))
    for row in variants:
        check_variant(games[row["i"]], row)
    stats = all_reports(games)
    stats["variants"] = {key: variant_report(rows) for key, rows in
                         (("all", variants), ("examples", variants[:80]), ("repeat", variants[80:]))}
    if args.collect:
        (PROOF / "summary.json").write_text(json.dumps(stats, indent=2)+"\n")
    assert read_json(PROOF / "summary.json") == stats
    if args.html:
        make_html(games, refs, order, trail, args.html, stats["variants"], load_depth(order, trail))
    if args.csv:
        table(games, args.csv)
    if args.variants_csv:
        variant_table(variants, args.variants_csv)
    print(json.dumps(stats["overall"], indent=2))


if __name__ == "__main__":
    main()
