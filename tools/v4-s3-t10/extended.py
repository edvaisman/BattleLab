"""Bigger live experience test. Freeze the schedule and the stopping rule.

Three 120-game training rounds. Development uses the same 18 games each
time. Keep the previous best on a tie. The 28 new evaluation games per arm
never decide which checkpoint to use. No player or deployment code imports
this module. Each run goes in a new directory. One Node worker per batch.
"""
import argparse
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import time

from run_experiment import MAPS, SAMPLER, TOOL_DIR, TRANSFER_MAP, run_collect_jobs, save_int8
import train as tr

ALL = (*MAPS, "neon_lantern_relay", TRANSFER_MAP)
ROLES = ("general", "commander")
WARM = TOOL_DIR / "artifacts/gen0-imitation-int8.json"
WARM_SHA = "e308df5e47e6b27b3b4c14f652dccfc9e00214ffdd99d726331aa43da3e7202b"
SMALL = TOOL_DIR.parents[1] / "benchmarks/v3/neon/exploration/gen3-int8.json"
SMALL_SHA = "43a73b73746d41aa272c40b8100734ed9812cc4fb285d0db9b67e50dfb4be133"
FROZEN = {"kind": "frozen_rival"}
ARMS = ("baseline", "warm", "smaller_run", "selected", "last", "general_only", "commander_only", "no_memory")


def check(ok, error):
    if not ok:
        raise ValueError(error)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def trial(label, seed, board, split, side, us, rival):
    return dict(id=label, seed=seed, map=board, split=split, recordSide=side,
                side0=rival if side == 1 else us, side1=us if side == 1 else rival)


def training(generation, files):
    """Keep both learner sides vs self. Alternate sides against other rivals."""
    c = dict(kind="bundle", modelPath=str(files[-1]), temp=SAMPLER[0], eps=SAMPLER[1])
    for i, board in enumerate(ALL):
        for j in range(8 if board == TRANSFER_MAP else 28):
            k = j % 8
            if k < 2:
                key, other, seat = "self", c, "both"
            elif k < 4:
                key, other, seat = "frozen", FROZEN, j % 2
            elif k < 6:
                prior = files[(i + j // 8) % max(1, len(files) - 1)]
                key, other, seat = "past", dict(kind="bundle", modelPath=str(prior), temp=.9, eps=.05), j % 2
            else:
                key, other, seat = "hot", dict(c, temp=1.5, eps=.25), j % 2
            seed = 102_500_000 + generation*10000 + i*100 + j
            yield trial(f"growth{generation}-{key}-{i}-{j}", seed, board, "dev", seat, c, other)


def evaluation(label, candidate, sealed):
    """Both assignments for every seed. Each mirror counts as one start."""
    for i, board in enumerate(ALL):
        count = (3 if sealed else 2) - int(board == TRANSFER_MAP)
        for j in range(count):
            seed = (102_960_000 if sealed else 102_700_000) + i*100 + j
            for side in (0, 1):
                yield trial(f"{label}-{i}-{j}-{side}", seed, board, "sealed" if sealed else "dev",
                            side, candidate, FROZEN)


def frozen(file):
    return dict(kind="bundle", modelPath=str(file))


def test_policy(arm, files, selected):
    if arm == "baseline":
        return FROZEN
    if arm in ("warm", "smaller_run", "selected", "last"):
        return frozen(dict(warm=WARM, smaller_run=SMALL, selected=files[selected], last=files[-1])[arm])
    check(arm in ARMS, arm)
    return dict(kind="variant", modelPath=str(files[selected]), variant=arm)


def compact(job, result):
    check(all(result[k] == job[k] for k in ("id", "seed", "split", "map")), job["id"])
    traces = result["sequences"]
    seat = job["recordSide"]
    totals = Counter()
    for seq in traces:
        check(seat == "both" or seq["side"] == seat, "Training a rival")
        check(seq["role"] == ("general" if seq["slot"] < 0 else "commander"), "Wrong role")
        totals[seq["role"]] += len(seq["steps"])
        for step in seq["steps"]:
            check(0 <= step["action"] < step["numOptions"] and step["numOptions"] > 1, "Forced action")
    check(sum(totals.values()) == result["recordedDecisions"], job["id"])
    return {**{k: v for k, v in result.items() if k != "sequences"}, "recordSide": seat,
            "model0": Path(job["side0"].get("modelPath", "original")).name,
            "model1": Path(job["side1"].get("modelPath", "original")).name,
            "roles": dict(totals),
            "trace": hashlib.sha256(json.dumps(traces, separators=(",", ":")).encode()).hexdigest()}


def tally(batch):
    counts = Counter("draws" if r["winner"] == 2 else
                     "wins" if r["winner"] == r["recordSide"] else "losses" for r in batch)
    return {k: counts[k] for k in ("wins", "draws", "losses")}


def half_points(batch):
    s = tally(batch)
    return 2*s["wins"] + s["draws"]


def score(battle):
    return .5 if battle["winner"] == 2 else int(battle["winner"] == battle["recordSide"])


def compare(batch, controls):
    def diff(a, b):
        check((a["map"], a["seed"], a["recordSide"]) ==
              (b["map"], b["seed"], b["recordSide"]), "Wrong match")
        return score(a)-score(b)
    delta = [diff(a, b) for a, b in zip(batch, controls, strict=True)]
    return [sum(x > 0 for x in delta), sum(x == 0 for x in delta), sum(x < 0 for x in delta)]


def run(out):
    check(sha(WARM) == WARM_SHA and sha(SMALL) == SMALL_SHA, "Starting weights changed")
    out.mkdir(parents=True, exist_ok=False)
    begin = time.monotonic()
    files = [WARM]
    critics = {
        "general": tr.ValueCritic(tr.ARMY_H, hidden=32, seed=1020001),
        "commander": tr.ValueCritic(tr.COMMAND_H, hidden=32, seed=1020002),
    }
    log = []
    decisions = []

    def collect(jobs):
        jobs = list(jobs)
        meta, paths = [], []
        for offset in range(0, len(jobs), 12):
            group = jobs[offset:offset+12]
            results = run_collect_jobs(group, workers=1)
            for job, result in zip(group, results, strict=True):
                row = compact(job, result)
                meta.append(row)
                log.append(row)
                if job["id"].startswith("growth"):
                    for seq in result["sequences"]:
                        paths.append(seq)
                        for s in seq["steps"]:
                            decisions.append([job["seed"], seq["side"], seq["slot"], s["tick"],
                                              s["numOptions"], s["action"], s["logProb"], s["reward"]])
            print(len(log), "games", len(decisions), "training decisions", group[-1]["id"], flush=True)
        return meta, paths

    best, best_score = 0, -1
    records = []
    for g in range(4):
        metrics = {"round": g}
        if g:
            batches, paths = collect(training(g, files))
            source = tr.load_bundle_json(files[-1])
            audit = tr.audit_draws(source, source, paths, SAMPLER)
            for r in ROLES:
                err = audit[r]["exploration_int8"]
                check(err["max_abs_ratio_error"] < 0.01 and err["outside_clip_band"] == 0,
                      "Wrong action probability")
            trained = tr.train_selfplay_ppo(source, critics, paths,
                                            rng_seed=102_000_000 + g*1000, sampler=SAMPLER)
            file = out / f"round{g}-int8.json"
            save_int8(trained["bundle"], file, g, "online_selfplay")
            files.append(file)
            metrics.update(training=len(batches), training_choices=sum(x["recordedDecisions"] for x in batches),
                           updates=trained["metrics"], probabilities={r: audit[r]["exploration_int8"] for r in ROLES})
        dev, _ = collect(evaluation(f"dev{g}", frozen(files[-1]), False))
        if half_points(dev) > best_score:
            best, best_score = g, half_points(dev)
        metrics.update(sha256=sha(files[-1]), dev=tally(dev), selected=best)
        records.append(metrics)
        print("After round", g, "dev", tally(dev), "best", best, flush=True)
    # No further model updates or selection beyond this point.
    details = {"rounds": records, "selected": best}
    (out / "selection.json").write_text(json.dumps(details, indent=2, allow_nan=False)+"\n")

    def archive(name, rows):
        data = "".join(json.dumps(row, separators=(",", ":"), allow_nan=False)+"\n" for row in rows)
        (out / (name+".jsonl.gz")).write_bytes(gzip.compress(data.encode(), mtime=0))
    archive("training", decisions)
    archive("development", log)
    sealed = {}
    for arm in ARMS:
        sealed[arm], _ = collect(evaluation(arm, test_policy(arm, files, best), True))
    archive("games", log)
    result = {arm: {**tally(batch),
                    "vsWarm": compare(batch, sealed["warm"]),
                    "vsFrozen": compare(batch, sealed["baseline"]),
                    "vsSmallerRun": compare(batch, sealed["smaller_run"]),
                    "byMap": {m: tally([x for x in batch if x["map"] == m]) for m in ALL}}
              for arm, batch in sealed.items()}
    for name in ("training", "development", "games"):
        details[name] = sha(out / (name+".jsonl.gz"))
    details.update(evaluation=result, total_games=len(log), training_decisions=len(decisions),
                   seconds=round(time.monotonic()-begin, 2))
    (out / "results.json").write_text(json.dumps(details, indent=2, allow_nan=False)+"\n")
    print(len(log), "games", len(decisions), "training actions", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    run(parser.parse_args().out.resolve())
