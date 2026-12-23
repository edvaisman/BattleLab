"""Hold the time fixed. Change only which formation is asked to go."""
from argparse import ArgumentParser
from pathlib import Path
import json
import re
from statistics import median
from qualify import ROOT, check, compare, load, summary
from standby_report import TARGET, verify
from relief_report import FRESH

SOURCE = ROOT / "helper-choices.jsonl.gz"
MOBILE = ROOT / "mounted-help.jsonl.gz"
POSITIONS = ROOT / "dispatch-presence.jsonl.gz"
SURVIVORS = ROOT / "survivors.jsonl.gz"
CASES = [(68940002, 0), (68940003, 0), (68970002, 0), (68970003, 1)]


def key(row):
    return row["seed"], row["seat"]


def mounted(rows, positions):
    controls = load(TARGET)
    verify(controls)
    original = [r for r in controls[56:] if r["arm"] == "standing"]
    check(len(rows) == len(original) == len(positions) == 16, "Incomplete roster comparison")
    delays, paired, changed = [], [], []
    counts = {}
    already, moved = 0, []
    for current, old, p in zip(rows, original, positions):
        pair = key(old)
        check(current["arm"] == "cavalry" and key(current) == pair, pair)
        check(old["root"] == current["root"] and old["opponent"] == current["opponent"], pair)
        group = f"side{current['seat']}_10"
        check(current["tape"] == [dict(tick=521, group=group, order="reinforce-center")], pair)
        events = current["events"]
        check(3 <= len(events) <= 4 and all(e["source"] == 0 and e["unit"] == pair[1]*10+9 and e["post"] == 1
                             for e in events), pair)
        labels = [e["status"] for e in events]
        check(events[0]["at"] == 521 and labels[0] == "waiting", pair)
        check(labels[1] == "called" and events[1]["signal"] == old["events"][1]["signal"], pair)
        witness = events[1]["signal"]
        check(witness["tick"] == events[1]["at"] == events[2]["at"]-1, pair)
        check(all(e.get("signal") == witness for e in events[1:]), pair)
        end = events[-1]
        counts[end["status"]] = counts.get(end["status"], 0)+1
        check(current["relief"] in range(101) and 0 <= current["army"] <= 1500, pair)
        check(key(p) == pair and p["root"] == old["root"] and p["call"] == events[1], pair)
        before, after = p["before"], p["after"]
        check(p["reaction"] == events[2] and before["locked"] is None, pair)
        for x in (before, after, p["other"]):
            check(0 <= x["inside"] <= x["people"] and 0 <= x["atPost"] <= x["people"], pair)
        check(before["post"] in (0,2) and p["other"]["post"] in (0,2), pair)
        check(p["other"]["inside"] == 0 and p["other"]["locked"] is None, pair)
        check(current["tick"] <= 3600 and 0 <= current["main"] <= witness["left"], pair)
        check(len(current["control"]) == 5 and all(0 <= n <= current["tick"] - 520
                                                    for n in current["control"]), pair)
        if "sent" in events[2]:
            check(before["people"] == events[2]["sent"] and after["post"] == 1, pair)
            check(after["inside"] == after["atPost"] and after["locked"] == "join", pair)
            if labels[2] == "arrived":
                check(len(labels) == 3 and after["inside"] == end["inside"], pair)
            else:
                check(labels[2] == "sent" and current["from"] == before["post"], pair)
                check(len(labels) == 4 and end["status"] in ("arrived","interrupted","expired"), pair)
            check(events[2]["sent"] == end["sent"] and 0 < end["sent"] <= 100, pair)
            check(events[2]["at"] <= end["at"] <= current["tick"], pair)
            check(end["at"] - witness["tick"] <= current["elapsed"] <= current["tick"] - witness["tick"], pair)
            if end["status"] == "arrived":
                check(end["sent"] <= 2*end["inside"] <= 2*end["sent"], pair)
                delays.append((end["at"]-witness["tick"])/20)
                paired.append((old["events"][-1]["at"]-end["at"])/20)
                if 2*before["inside"] >= before["people"]:
                    already += 1
                else:
                    moved.append(delays[-1])
        else:
            check(end["status"] in ("refused", "covered") and len(labels) == 3, pair)
        if current["winner"] != old["winner"]:
            changed.append([*pair, old["points"], current["points"]])
    return {"outcomes": counts, "games":summary(rows), "control":summary(original),
            "vsSpears":compare(rows, original), "changed":changed,
            "arrivalMedian":median(delays) if delays else None, "faster":sum(v>0 for v in paired),
            "medianSecondsSaved":median(paired) if paired else None,
            "alreadyInside":already,"outsideMedian":median(moved) if moved else None,
            "mountedLeft":[sum(r["relief"] for r in rows),sum(p["before"]["people"] for p in positions)],
            "centerLeft":[sum(r["main"] for r in arm) for arm in (original, rows)],
            "armyLeft":[sum(r["army"] for r in arm) for arm in (original, rows)]}


def report(rows, cavalry=None):
    mobile = {key(r): r for r in (load(MOBILE) if cavalry is None else cavalry)}
    helpers = load(TARGET)
    earlier = load(FRESH)
    check(set(map(key, rows)) == set(CASES), "Missing starts")
    out = []
    for pair in CASES:
        seed, seat = pair
        lookup = {r["arm"]: r for r in helpers if key(r) == pair}
        previous = lookup if "delegate" in lookup else {r["arm"]: r for r in earlier if key(r) == pair}
        delegate = previous["delegate"]
        transfer = lookup["standing"]
        call = transfer["events"][1]
        batch = [r for r in rows if key(r) == pair]
        names = [r.get("group") for r in batch]
        expected = {1:"block", 3:"block", 4:"relay", 6:"outrider", 7:"outrider", 8:"warden", 9:"block", 10:"warden"}
        check(names == [None] + [f"side{seat}_{i}" for i in expected], pair)
        check(len({r["root"] for r in batch}) == 1, pair)
        check(len({r["digest"] for r in batch}) == len(batch), pair)
        reference = f"side{seat}_9"
        check(reference in names, pair)
        results = []
        for r, name in zip(batch, names):
            check(r["defender"] == f"side{seat}_2" and r["at"] == call["at"], pair)
            check(re.fullmatch("[0-9a-f]{16}", r["root"]) and re.fullmatch("[0-9a-f]{16}", r["digest"]), pair)
            points = r["points"]
            check(len(points) == 2 and all(0 <= n <= 460 for n in points) and 0 <= r["left"] <= 1500, pair)
            check(r["tick"] <= 3600 and r["tick"] > call["at"] and
                  r["winner"] == (2 if points[0] == points[1] else int(points[1] > points[0])), pair)
            check(len(r["heldTicks"]) == 5 and all(0 <= n <= r["tick"]-r["at"] for n in r["heldTicks"]), pair)
            if name:
                check(r["role"] == expected[int(name.split("_")[1])] and r["post"] in (0,2,3,4), pair)
                check(0 <= r["inside"] <= r["people"] and not r["heldBack"] and not r["locked"], pair)
                check(r["ok"] and r["dispatch"] == r["at"]+1, pair)
                check(r["firstMotion"] is not None and
                      r["dispatch"] <= r["firstMotion"] <= min(r["tick"],delegate["tick"]), pair)
                check(r["ok"] == (r["error"] is None), pair)
                check(r["tape"] == ([dict(tick=r["at"]+1, group=name, order="supply-center")] if r["ok"] else []), name)
                if r["arrival"] is not None:
                    check(r["dispatch"] is not None and r["dispatch"] <= r["arrival"] <= r["tick"], pair)
            else:
                check(not r["tape"] and r["dispatch"] is r["firstMotion"] is r["arrival"] is None, pair)
            mounted_choice = name == f"side{seat}_10" and pair in mobile
            if name in (None, reference) or mounted_choice:
                old = mobile[pair] if mounted_choice else (transfer if name else delegate)
                check(all(r[f] == old[f] for f in ("points","winner","tick")), pair)
                check(r["left"] == old["army"], pair)
                if name:
                    check(r["arrival"] == old["events"][-1]["at"], pair)
                else:
                    check(r["digest"] == old["digest"], pair)
            results.append([name, r.get("role"), r.get("post"), r.get("leftAtPost"), r["arrival"],
                            points[seat],points[1-seat],r["left"]])
        out.append(dict(seed=seed,seat=seat,call=call["at"],branches=results))
    return out


def survivors(replays, cavalry):
    """Validate the three replays before crediting a change in survival."""
    baseline = [g for g in load(TARGET)[56:] if g["arm"] != "early"]
    check(len(baseline) == 32 and len(cavalry) == 16 and len(replays) == 48, "Incomplete comparison")
    result = {}
    measures = ("spears", "riders", "center", "army")
    for i, horse in enumerate(cavalry):
        runs = baseline[2*i:2*i+2]+[horse]
        group = replays[3*i:3*i+3]
        pair = key(horse)
        arms = ["delegate", "standing", "cavalry"]
        check([g["arm"] for g in runs] == [g["arm"] for g in group] == arms, pair)
        first = min(r["tick"] for r in runs)
        signal = horse["events"][1]["signal"]
        for replay, game in zip(group, runs):
            arm = game["arm"]
            check(key(replay) == key(game) == pair and replay["root"] == game["root"] == horse["root"], pair)
            check(replay["digest"] == game["digest"] and replay["call"] == group[0]["call"], pair)
            call, matched, finish = (replay[k] for k in ("call","matched","finish"))
            check(call["tick"] == signal["tick"] and matched["tick"] == first and finish["tick"] == game["tick"], pair)
            check(call["center"] == signal["left"] and call["riders"] == horse["events"][2]["sent"], pair)
            check(call["spears"] == runs[1]["events"][2]["sent"], pair)
            check(finish["center"] == game["main"] and finish["army"] == game["army"], pair)
            check(finish["riders" if arm == "cavalry" else "spears"] == game["relief"], pair)
            check(first < finish["tick"] or matched == finish, pair)
            for field, maximum in zip(measures, (200, 100, 200, 1500)):
                check(0 <= finish[field] <= matched[field] <= call[field] <= maximum, pair)
            totals = result.setdefault(arm, {})
            for moment, counts in (("call", call), ("matched", matched), ("finish", finish)):
                check(counts["army"] >= sum(counts[f] for f in measures[:-1]), pair)
                entry = totals.setdefault(moment, {k: 0 for k in measures})
                for field in measures:
                    entry[field] += counts[field]
        check(runs[1]["events"][1]["signal"] == signal, pair)
    return result


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path, nargs="?", default=SOURCE)
    parser.add_argument("--mounted", type=Path, default=MOBILE)
    parser.add_argument("--positions", type=Path, default=POSITIONS)
    parser.add_argument("--survivors", type=Path, default=SURVIVORS)
    opt = parser.parse_args()
    games = load(opt.mounted)
    study = mounted(games, load(opt.positions))
    counts = survivors(load(opt.survivors), games)
    print(json.dumps({"starts": report(load(opt.file), games), "mobile": study, "survivors": counts}, indent=2))
