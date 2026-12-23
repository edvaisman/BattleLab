"""Primary and transfer games with the one frozen General. No tuning here."""

from argparse import ArgumentParser
from collections import Counter
from functools import partial
import math
from pathlib import Path
from statistics import mean, median

import numpy as np

from field_archive import lines, save
from field_compare import seal
from field_credit import PIN, FIELD, RELEASED, DISTRICT, checksum, collect, outcome, read
from field_verify import require, get, unpack
from .source import MAPS, RIVALS, TRANSFER, ROOT, check_label, schedule, signature

ARMS = {"primary": ("released", "full", "reset", "repeat"), "transfer": ("released", "full")}
PER_PART = 48


def legal(d, r):
    m = len(d["labels"])
    require(
        2 <= d["turn"] <= r["turns"]
        and d["tick"] % 100 == 20
        and 120 <= d["tick"] <= r["ending"]["ticks"]
        and m >= 2
        and 0 <= d["normal"] < m
        and 0 <= d["issued"] < m
        and 0 <= d["transfers"] <= r["transfers"]
        and all("/" in tag for tag in d["labels"])
        and all(signature(d[k]) for k in ("receipt", "opposing", "identity")),
        "Invalid choice",
    )
    check_label(d["window"], d["tick"], r["ending"]["ticks"], r["army"])


def prediction(d, r):
    legal(d, r)
    values = []
    for a in d["advice"]:
        y = a["estimates"]
        require(
            len(y) == 8
            and all((-1 if j in (1, 2) else 0) <= x <= 1 for j, x in enumerate(y))
            and a["value"] == y[0] + 0.10 * y[1] + 0.05 * y[2],
            "Wrong utility",
        )
        values.append(a["value"])
    require(
        len(values) == len(d["labels"]) and d["issued"] == values.index(max(values)),
        "Did not take earliest best",
    )


def audit(r, protocol):
    previous = 0
    chosen = -100000
    calls = 0
    changed = []
    for turn, entry in enumerate(r["audit"], 1):
        t = entry[0]
        require(previous < t <= r["ending"]["ticks"] and t % 100 == 20, "Vote clock")
        previous = t
        if turn == 1 or t - chosen < protocol["repeatDelay"]:
            require(len(entry) == 1, "Skipped cooldown")
            continue
        calls += 1
        _, m, base, best, gain, pick = entry
        require(
            m >= 2
            and 0 <= base < m
            and 0 <= best < m
            and 0 <= gain <= 1.300001
            and (base != best or gain == 0)
            and pick == (best if gain >= protocol["repeatGain"] else base),
            "Wrong second advice",
        )
        if pick != base:
            chosen = t
            changed.append((turn, entry))
    require(
        len(r["audit"]) == r["turns"]
        and calls == r["calls"]
        and len(changed) == len(r["decisions"]) == r["changes"],
        "Repeat counts",
    )
    for d, (turn, (tick, m, base, best, gain, pick)) in zip(r["decisions"], changed, strict=True):
        predictions = d["advice"]
        require(
            (turn, tick, m, base, pick)
            == (d["turn"], d["tick"], len(predictions), d["normal"], d["issued"])
            and gain == predictions[best]["value"] - predictions[base]["value"],
            "Wrong gain",
        )


def check(job, row, pin, stage, protocol):
    require(
        row["weights"] == pin
        and all(row[k] == v for k, v in job.items())
        and row["field"] == ("profiles-v8" if job["id"] in FIELD else "original")
        and bool(row.get("common")) == (job["id"] == DISTRICT),
        "Wrong game",
    )
    baseline = row["released"]
    turn = row["turn"]
    require((turn is not None) == (baseline["turns"] >= job["ordinal"]), "Eligibility")
    if turn is not None:
        legal(turn, baseline)
        require(
            turn["normal"] == turn["issued"] and turn["turn"] == job["ordinal"],
            "Wrong reference decision",
        )
    for arm in ARMS[stage]:
        r = row[arm]
        outcome(job, r["ending"])
        require(
            r["army"] == baseline["army"] > 0
            and all(signature(r[k]) for k in ("orders", "reply", "first"))
            and r["turns"] == sum(r["plans"].values())
            and all(
                type(r[k]) is int and r[k] >= 0
                for k in ("transfers", "reserve", "turns", "accepted", "enemyOrders")
            ),
            "Game receipt",
        )
        if arm == "released":
            continue
        for d in r["decisions"]:
            prediction(d, r)
        if arm == "repeat":
            audit(r, protocol)
        else:
            require(
                "audit" not in r and len(r["decisions"]) == r["calls"] == int(turn is not None),
                "One review",
            )
            if turn:
                d = r["decisions"][0]
                require(
                    all(
                        d[k] == turn[k]
                        for k in ("tick", "turn", "identity", "normal", "labels", "opposing")
                    ),
                    "Different choice point",
                )
                require(r["changes"] == int(d["issued"] != d["normal"]), "Number of changes")
                if r["changes"]:
                    require(r["original"] == turn, "Wrong reference")
                else:
                    require(all(d[k] == v for k, v in turn.items()), "Null review changed")
            else:
                require(r["changes"] == 0, "Ineligible change")
        if not r["changes"]:
            require(
                r["ours"] is r["rival"] is r["original"] is None
                and all(r[k] == v for k, v in baseline.items()),
                "Changed null continuation",
            )
        else:
            first = r["decisions"][0]
            original = r["original"]
            legal(original, baseline)
            t = original["tick"]
            require(
                original["issued"] == original["normal"]
                and first["normal"] != first["issued"]
                and all(
                    first[k] == original[k]
                    for k in ("identity", "normal", "labels", "turn", "tick", "opposing")
                )
                and (r["ours"] == t) == (first["receipt"] != original["receipt"]),
                "Different prefix or first work",
            )
            for key, min_t, tag in [("ours", t, "orders"), ("rival", t + 100, "reply")]:
                v = r[key]
                require(
                    v is None
                    or (
                        v % 100 == 20
                        and min_t <= v <= min(r["ending"]["ticks"], baseline["ending"]["ticks"])
                        and r[tag] != baseline[tag]
                    ),
                    "Inconsistent order clock",
                )
    if stage == "primary" and turn:
        full, reset = row["full"], row["reset"]
        if full["decisions"][0]["issued"] == reset["decisions"][0]["issued"]:
            require(all(full[k] == reset[k] for k in baseline), "Equal choices changed world")


def verify(rows, stage, pin, protocol):
    for job, row in zip(schedule(stage), rows, strict=True):
        check(job, row, pin, stage, protocol)
    for a, b in zip(rows[::2], rows[1::2], strict=True):
        require(
            a.get("common") == b.get("common")
            and [a["seat"], b["seat"]] == [0, 1]
            and a["seed"] == b["seed"],
            "Seed pairs or reserve control changed",
        )
        if a["rival"] == "neural-v2":
            q, p = a["released"], b["released"]
            require(
                q["orders"] == p["reply"]
                and p["orders"] == q["reply"]
                and q["ending"]["digest"] == p["ending"]["digest"]
                and q["ending"]["score"] + p["ending"]["score"] == 1,
                "Mirror control",
            )


def stats(rows, arm):
    series = [r[arm] for r in rows]
    endings = [r["ending"] for r in series]
    scores = [e["score"] for e in endings]
    difference = [s - r["released"]["ending"]["score"] for s, r in zip(scores, rows, strict=True)]
    return dict(
        wdl=[scores.count(y) for y in (1, 0.5, 0)],
        score=mean(scores),
        delta=mean(difference),
        up=sum(x > 0 for x in difference),
        down=sum(x < 0 for x in difference),
        same=difference.count(0),
        games=len(rows),
        orders=sum(z["accepted"] for z in series),
        reserves=sum(z["reserve"] for z in series),
        transfers=sum(z["transfers"] for z in series),
        transferredGames=sum(z["transfers"] > 0 for z in series),
        losses=sum(e["losses"][r["seat"]] for e, r in zip(endings, rows, strict=True)),
        enemyLosses=sum(e["losses"][1 - r["seat"]] for e, r in zip(endings, rows, strict=True)),
        ends=dict(Counter(e["reason"] for e in endings)),
        seconds=mean(e["ticks"] for e in endings) / 20,
        control=mean(e["margin"] for e in endings) / 20,
        changes=sum(z.get("changes", 0) for z in series),
        changed=sum(z.get("changes", 0) > 0 for z in series),
        work=sum(z.get("ours") is not None for z in series),
        replies=sum(z.get("rival") is not None for z in series),
        orderLogs=sum(r[arm]["orders"] != r["released"]["orders"] for r in rows),
        replyLogs=sum(r[arm]["reply"] != r["released"]["reply"] for r in rows),
        plans=dict(sum((Counter(r["plans"]) for r in series), Counter())),
    )


def subset(rows, stage):
    arms = {k: stats(rows, k) for k in ARMS[stage]}
    eligible = [r for r in rows if r["turn"]]
    results = dict(eligible=len(eligible), arms=arms)
    if stage == "primary":
        effect = [r["full"]["ending"]["score"] - r["reset"]["ending"]["score"] for r in rows]
        results["memory"] = dict(
            different=sum(
                r["full"]["decisions"][0]["issued"] != r["reset"]["decisions"][0]["issued"]
                for r in eligible
            ),
            better=sum(d > 0 for d in effect),
            worse=sum(d < 0 for d in effect),
            delta=mean(effect),
        )
    return results


def contrasts(rows):
    # Group by seed, retaining both seats within each board-rival stratum.
    blocks = []
    for board in MAPS:
        for rival in RIVALS:
            games = [r for r in rows if r["id"] == board and r["rival"] == rival]
            require(
                len(games) == 128
                and all(
                    a["seed"] == b["seed"] and a["seat"] == 0 and b["seat"] == 1
                    for a, b in zip(games[::2], games[1::2], strict=True)
                ),
                "Resampling blocks",
            )
            blocks.append(
                [r["full"]["ending"]["score"] - r["released"]["ending"]["score"] for r in games]
            )
    differences = np.asarray(blocks, dtype="f8").reshape(12, 64, 2).mean(2)
    rng = np.random.default_rng(61111)
    sums = np.zeros(10000)
    for block in differences:
        sums += block[rng.integers(0, 64, (10000, 64))].mean(1)
    return dict(delta=float(differences.mean()), ci95=np.quantile(sums / 12, [0.025, 0.975]).tolist())


def movement(rows, key):
    acted = [r[key] for r in rows if r[key]["changes"]]
    changes = Counter(
        (
            p["decisions"][0]["labels"][p["original"]["normal"]],
            p["decisions"][0]["labels"][p["decisions"][0]["issued"]],
        )
        for p in acted
    )

    def avg(i):
        return mean(d[i] for d in deltas) if deltas else None

    deltas = []
    for p in acted:
        before, after = p["original"]["window"], p["decisions"][0]["window"]
        deltas.append([after[i] - before[i] for i in (1, 2, 4, 5)])
    lags = [(p["rival"] - p["original"]["tick"]) / 20 for p in acted if p["rival"] is not None]
    return dict(
        firstChanges=[list(k) + [v] for k, v in changes.most_common()],
        assignments=avg(0),
        arrivals=avg(1),
        losses=avg(2),
        replyReviews=avg(3),
        medianFirstReply=median(lags) if lags else None,
    )


def result(rows, stage, pin, protocol):
    verify(rows, stage, pin, protocol)
    blocks = [(b, r, 64) for b in MAPS for r in RIVALS] if stage == "primary" else TRANSFER
    matches = []
    for b, r, n in blocks:
        part = [z for z in rows if z["id"] == b and z["rival"] == r]
        require(len(part) == n * 2, "Block size")
        matches.append(dict(board=b, rival=r, **subset(part, stage)))
    output = dict(
        **subset(rows, stage), matchups=matches, movement={k: movement(rows, k) for k in ARMS[stage][1:]}
    )
    output["seats"] = [subset(rows[i::2], stage) for i in (0, 1)]
    if stage == "primary":
        output["bootstrap"] = contrasts(rows)
        require(output["bootstrap"]["delta"] == output["arms"]["full"]["delta"], "Resampling mismatch")
        for name, values in [("id", MAPS), ("rival", RIVALS), ("ordinal", (2, 3, 4, 6, 9, 13))]:
            output[name] = {str(v): subset([z for z in rows if z[name] == v], stage) for v in values}
    return output


def authority():
    require(checksum(RELEASED) == PIN, "Reference changed")
    path = ROOT / "fit"
    doc = get(path / "selection.json")
    pin = doc["sha256"]
    p = doc["protocol"]
    parity = get(path / "parity.json")
    require(
        parity["sha256"] == pin
        and parity["set"] == "tune"
        and parity["maxGap"] <= 2e-5
        and max(parity[k] for k in ("hidden", "outputs", "value")) < 1e-5
        and p["repeatDelay"] == 600
        and p["repeatGain"] == 0.025
        and doc["selected"] in ("w64", "w224", "w576"),
        "Unvalidated checkpoint",
    )
    return pin, p


def run(root, workers):
    from .train import frozen

    pin, p = authority()
    model = root / "selected.f32"
    chosen, raw = frozen()
    save(model, raw)
    require(chosen["sha256"] == pin == checksum(model), "Chosen General")
    for stage in ARMS:
        jobs = list(schedule(stage))
        folder = root / stage
        validate = partial(check, stage=stage, protocol=p)
        collect(
            folder, jobs, model, workers, script="general/play-worker", check=validate, args=(stage,)
        )
        rows = list(read(folder, jobs, pin, validate))
        proof = result(rows, stage, pin, p)
        target = ROOT / stage
        parts = []
        for i in range(0, len(rows), PER_PART):
            path = target / f"match-{i // PER_PART:02d}.jsonl.gz"
            parts.append(lines(path, rows[i : i + PER_PART]))
            require(path.stat().st_size < 480000, "Large game file")
        seal(target / "summary.json", dict(sha256=pin, parts=parts, **proof))
        print(stage, proof["arms"]["full"], proof.get("bootstrap"))


def archived(stage):
    pin, p = authority()
    folder = ROOT / stage
    doc = get(folder / "summary.json")
    parts = doc.pop("parts")
    require(
        [t["file"] for t in parts]
        == [f"match-{i:02d}.jsonl.gz" for i in range(math.ceil(len(list(schedule(stage))) / PER_PART))],
        "Wrong game files",
    )
    rows = unpack(folder, parts)
    require(doc.pop("sha256") == pin and doc == result(rows, stage, pin, p), "Different result")
    return rows, doc


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--run", type=Path)
    cli.add_argument("--workers", type=int, default=3)
    args = cli.parse_args()
    if args.run:
        run(args.run, args.workers)
    for stage in ARMS:
        rows, r = archived(stage)
        for name, v in r["arms"].items():
            print(stage, name, v["wdl"], v["delta"], v["up"], v["down"], v["same"])
        if stage == "primary":
            print(r["bootstrap"], r["memory"])
