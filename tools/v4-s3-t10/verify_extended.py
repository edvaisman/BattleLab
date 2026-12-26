"""Recount the live updates from the sampled action and game logs."""
import argparse
from collections import Counter
import gzip
import json
import math
from pathlib import Path
import re

import extended as e

ROOT = e.SMALL.parent.parent / "growth"


def read(root, name):
    with gzip.open(root / (name+".jsonl.gz"), "rt", encoding="utf8") as f:
        return [json.loads(line) for line in f]


def verify_games(runs, schedule):
    jobs = list(schedule)
    e.check(len(runs) == len(jobs), "Schedule length")
    for row, job in zip(runs, jobs):
        name = job["id"]
        e.check(all(job[k] == row[k] for k in ("id", "map", "seed", "split", "recordSide")), name)
        for i in (0, 1):
            expected = Path(job[f"side{i}"].get("modelPath", "original")).name
            e.check(row[f"model{i}"] == expected, name)
        e.check(row["winner"] in (0, 1, 2) and row["reason"] in
                ("alone", "control-target", "control-time", "level-time", "expired", "denied", "empty"), name)
        e.check(20 <= row["endTick"] <= 21600 and 0 <= row["maxTelescopeError"] < 1e-9, name)
        e.check(re.fullmatch(r"[0-9a-f]{16}", row["digest"]) and re.fullmatch(r"[0-9a-f]{64}", row["trace"]), name)
        e.check(set(row["roles"]) <= set(e.ROLES)
                and all(type(n) is int and n >= 0 for n in row["roles"].values())
                and sum(row["roles"].values()) == row["recordedDecisions"] <= row["totalMultiChoices"], name)
        e.check(all(math.isfinite(row[k]) for k in ("score0", "score1")), name)
        e.check(math.isclose(row["score0"]+row["score1"], float(row["winner"] != 2), abs_tol=1e-9), name)


def verify_actions(games, actions):
    matches = {g["seed"]: g for g in games}
    e.check(len(games) == len(matches), "Repeated training world")
    seen = {}
    counts = Counter()
    for seed, side, slot, tick, n, action, logp, reward in actions:
        e.check(seed in matches, "Unregistered training seed")
        m = matches[seed]
        e.check(side in (0, 1) and m["recordSide"] in (side, "both"), "Wrong seat")
        key = seed, side, slot
        e.check(all(type(v) is int for v in (slot, tick, n, action)), "Malformed action")
        e.check(-1 <= slot <= 4 and seen.get(key, 0) < tick <= m["endTick"] and tick % 100 == 20,
                "Decision clock")
        seen[key] = tick
        e.check(n > 1 and 0 <= action < n and math.isfinite(reward), "Action or return")
        e.check(math.isfinite(logp) and logp <= 0, "Action likelihood")
        p = math.exp(logp)
        e.check(.1/n - .000001 <= p <= .9 + .1/n + .000001, "Action probability")
        counts[seed, "general" if slot == -1 else "commander"] += 1
    for seed, game in matches.items():
        for role in e.ROLES:
            e.check(counts[seed, role] == game["roles"].get(role, 0), "Training log omitted a decision")
    return {k: sum(n for (_, role), n in counts.items() if role == k) for k in e.ROLES}


def development(root):
    root = root.resolve()
    info = json.loads((root/"selection.json").read_text())
    files = [e.WARM]
    rows = read(root, "development")
    e.check(len(rows) == 432 and len(info["rounds"]) == 4, "Incomplete development")
    e.check(e.sha(e.WARM) == e.WARM_SHA and e.sha(e.SMALL) == e.SMALL_SHA, "Starting weights")
    train, dev = [], set()
    cursor = best = 0
    score = -1
    for i, stage in enumerate(info["rounds"]):
        e.check(i == stage["round"], "Mismatched round")
        if i:
            games = rows[cursor:cursor+120]
            verify_games(games, e.training(i, files))
            e.check(stage["training"] == 120 and
                    sum(g["recordedDecisions"] for g in games) == stage["training_choices"], "Wrong training count")
            for role in e.ROLES:
                audit = stage["probabilities"][role]
                n = sum(g["roles"].get(role, 0) for g in games)
                e.check(n == stage["updates"][role]["steps"] == audit["choices"], "Actor steps")
                e.check(audit["max_abs_ratio_error"] < .01 and audit["outside_clip_band"] == 0, "Sampling drift")
            train += games
            cursor += 120
            path = root / f"round{i}-int8.json"
            if i == 1 and root == ROOT:
                path = e.TOOL_DIR.parents[1] / "packages/simulation-core/src/v3/chain/models" / path.name
            files.append(path)
        e.check(e.sha(files[-1]) == stage["sha256"], "Checkpoint changed")
        games = rows[cursor:cursor+18]
        verify_games(games, e.evaluation(f"dev{i}", e.frozen(files[-1]), False))
        dev.update(g["seed"] for g in games)
        cursor += 18
        if e.half_points(games) > score:
            best, score = i, e.half_points(games)
        e.check(e.tally(games) == stage["dev"] and stage["selected"] == best, "Selection rule")
    e.check(best == info["selected"] and len(dev) == 9 and not dev.intersection(t["seed"] for t in train),
            "Selection overlap")
    counts = verify_actions(train, read(root, "training"))
    return info, files, rows, counts


def summary(root):
    info, files, dev, counts = development(root)
    result = json.loads((root/"results.json").read_text())
    for k in ("selected", "rounds"):
        e.check(info[k] == result[k], "Selection changed during evaluation")
    for k in ("games", "training", "development"):
        e.check(result[k] == e.sha(root/(k+".jsonl.gz")), "Corrupted "+k)
    rows = read(root, "games")
    e.check(rows[:432] == dev and len(rows) == result["total_games"] == 656, "Incomplete schedule")
    e.check(sum(counts.values()) == result["training_decisions"], "Wrong totals")
    actual = {}
    details = {}
    for i, name in enumerate(e.ARMS):
        block = rows[432+28*i:432+28*(i+1)]
        verify_games(block, e.evaluation(name, e.test_policy(name, files, info["selected"]), True))
        e.check(len({r["seed"] for r in block}) == 14 and
                {r["seed"] for r in block}.isdisjoint(r["seed"] for r in dev), "Test overlap")
        actual[name] = block
    for a, b in zip(actual["baseline"][::2], actual["baseline"][1::2]):
        e.check(all(a[k] == b[k] for k in ("winner", "endTick", "reason", "score0", "score1")),
                "Frozen control diverged on reversing labels")
    for name, jobs in actual.items():
        arm = result["evaluation"][name]
        for key, val in e.tally(jobs).items():
            e.check(arm[key] == val, "Wrong outcome")
        for ref, field in (("baseline", "vsFrozen"), ("warm", "vsWarm"), ("smaller_run", "vsSmallerRun")):
            e.check(arm[field] == e.compare(jobs, actual[ref]), "Wrong paired count")
        for board in e.ALL:
            e.check(arm["byMap"][board] == e.tally([j for j in jobs if j["map"] == board]), "Map outcome")
        details[name] = {**e.tally(jobs), "vsFrozen": arm["vsFrozen"],
                         "vsWarm": arm["vsWarm"], "vsSmallerRun": arm["vsSmallerRun"],
                         "winsBySeat": [sum(j["winner"] == j["recordSide"] == s for j in jobs) for s in (0, 1)],
                         "vsSelected": e.compare(jobs, actual["selected"])}
    return {"training": counts, "selected": info["selected"], "evaluation": details}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path, default=ROOT)
    print(json.dumps(summary(parser.parse_args().directory), indent=2))
