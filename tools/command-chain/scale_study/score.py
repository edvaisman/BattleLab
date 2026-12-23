"""Estimate variation over both training starts and paired battle worlds."""

from collections import Counter
from random import Random
from statistics import mean
import json
import sys
from field_archive import save
from field_credit import checksum
from .design import PATH, SEEDS, TEAMS, WIDTH, require
from .evaluate import CORE, EVIDENCE, RELEASE, recover, participant
from .models import MANIFEST


def outcome(r):
    return r["base"]["score"]


def aggregate(sample):
    points = list(map(outcome, sample))

    def sums(key):
        return [sum(r[key][i] for r in sample) for i in range(2)]

    def pool(key):
        ct = Counter()
        for r in sample:
            ct.update(r[key])
        return dict(ct)

    meetings = sums("votes")
    times = sums("micros")
    return dict(
        games=len(sample),
        duplicate=sum(r["duplicate"] for r in sample),
        score=mean(points),
        wdl=[points.count(v) for v in (1, 0.5, 0)],
        losses=[sum(r["base"]["losses"][i ^ r["seat"]] for r in sample) for i in range(2)],
        ticks=sum(r["base"]["ticks"] for r in sample),
        accepted=sum(r["accepted"] for r in sample),
        reserve=sum(r["reserve"] for r in sample),
        transfers=sum(r["transfers"] for r in sample),
        votes=meetings,
        repeat=sums("repeat"),
        tactics=pool("tactics"),
        plans=pool("plans"),
        micros=times,
        microsPerDecision=[t / n if n else None for t, n in zip(times, meetings)],
    )


def stratified(sample):
    def group(key):
        return {
            str(v): aggregate([r for r in sample if r[key] == v])
            for v in sorted({r[key] for r in sample})
        }

    return dict(
        all=aggregate(sample),
        fields=group("id"),
        rivals=group("rival"),
        seats=group("seat"),
        byMatchup={
            f"{b}/{o}": aggregate([r for r in sample if r["id"] == b and r["rival"] == o])
            for b, o in sorted({(r["id"], r["rival"]) for r in sample})
        },
    )


def difference(a, b):
    require(len(a) == len(b) > 0, "Empty or unpaired comparison")
    effects = []
    orders = reply = 0
    examples = {}
    for left, right in zip(a, b):
        require(
            all(left[k] == right[k] for k in ("id", "rival", "seat", "seed"))
            and (right["team"] == "released" or left["block"] == right["block"]),
            "Mismatched game",
        )
        d = outcome(left) - outcome(right)
        effects.append(d)
        orders += left["orders"] != right["orders"]
        reply += left["reply"] != right["reply"]
        if d:
            key = "better" if d > 0 else "worse"
            examples.setdefault(key, {k: left[k] for k in ("block", "id", "rival", "seed", "seat")})
    return dict(
        games=len(a),
        delta=mean(effects),
        better=sum(d > 0 for d in effects),
        worse=sum(d < 0 for d in effects),
        same=effects.count(0),
        ordersChanged=orders,
        replyChanged=reply,
        examples=examples,
    )


def bootstrap(deltas, n=10000):
    # axis 0 = training seed, axis 1 = matchup, axis 2 = paired world
    rng = Random(63000)
    require(
        len(deltas) == len(SEEDS)
        and all(len(c) == len(CORE) and all(len(g) == 60 for g in c) for c in deltas),
        "Wrong paired matrix",
    )
    draws = []
    for _ in range(n):
        models = rng.choices(deltas, k=len(SEEDS))
        value = 0
        for j in range(len(CORE)):
            worlds = rng.choices(range(60), k=60)
            for m in models:
                group = m[j]
                value += sum(group[i] for i in worlds)
        draws.append(value / (len(SEEDS) * len(CORE) * 60))
    draws.sort()
    return [draws[int(0.025 * n) - 1], draws[int(0.975 * n) - 1]]


def primary(games):
    diffs = []
    table = []
    for i in range(len(SEEDS)):
        a, b = games[i, "large"], games[i, "small"]
        diffs.append(difference(a, b))
        matrix = []
        for j, (board, rival, _) in enumerate(CORE):
            row = []
            for s in range(60):
                pos = j * 120 + 2 * s
                for seat in (0, 1):
                    r = a[pos + seat]
                    require(
                        (r["id"], r["rival"], r["seed"], r["seat"])
                        == (board, rival, 63000000 + j * 1000 + s, seat),
                        "Unpaired test order",
                    )
                row.append(sum(outcome(a[q]) - outcome(b[q]) for q in [pos, pos + 1]) / 2)
            matrix.append(row)
        require(abs(mean(x for row in matrix for x in row) - diffs[-1]["delta"]) < 1e-12, "Bad pairing")
        table.append(matrix)
    interval = bootstrap(table)
    positive = sum(r["delta"] > 0 for r in diffs)
    return dict(
        blocks=diffs,
        mean=mean(r["delta"] for r in diffs),
        ci95=interval,
        positive=positive,
        consistent=interval[0] > 0 and positive >= 4,
    )


def summarize(archive):
    def select(test):
        return {k: filtered for k, g in archive.items() if (filtered := [r for r in g if test(r)])}

    core = select(lambda r: r["seed"] < 64000000 and not r["commonGeneral"])
    common = select(lambda r: r["commonGeneral"])
    unseen = select(lambda r: 64000000 <= r["seed"] < 64002000)
    field = select(lambda r: r["seed"] >= 64002000)

    def table(games, released):
        pooled = {}
        for arm in TEAMS:
            rows = [g for (k, t), g in games.items() if t == arm]
            if not rows:
                continue
            flat = sum(rows, [])
            require(len(rows) == len(SEEDS), "Excluded a training block")
            pooled[arm] = dict(
                stats=stratified(flat), againstReleased=difference(flat, released * len(rows))
            )
        return dict(
            released=stratified(released),
            arms=pooled,
            byBlock={participant(*k)[0]: aggregate(g) for k, g in games.items() if k != RELEASE},
        )

    def contrast(games, a, b):
        A = [games[i, a] for i in range(len(SEEDS))]
        B = [games[i, b] for i in range(len(SEEDS))]
        return dict(
            all=difference(sum(A, []), sum(B, [])), byBlock=[difference(x, y) for x, y in zip(A, B)]
        )

    return dict(
        index=checksum(MANIFEST),
        logs=checksum(EVIDENCE / "files.json"),
        primary=primary(core),
        native=table(core, core[RELEASE]),
        common=table(common, core[RELEASE]),
        transfer=table(unseen, unseen[RELEASE]),
        mixed=table(field, field[RELEASE]),
        secondary=dict(
            mediumVsSmall=contrast(core, "medium", "small"),
            smallVsInterval=contrast(core, "small", "interval"),
            commonLargeVsSmall=contrast(common, "large", "small"),
            keepGeneral={
                t: [difference(common[i, t], core[i, t]) for i in range(len(SEEDS))] for t in WIDTH
            },
        ),
    )


if __name__ == "__main__":
    require(sys.argv[1:] in [[], ["--write"]], "Usage: score [--write]")
    result = summarize(recover())
    path = PATH / "results.json"
    output = (json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n").encode()
    if "--write" in sys.argv:
        save(path, output)
    require(output == path.read_bytes(), "Statistics changed")
    print(result["primary"])
