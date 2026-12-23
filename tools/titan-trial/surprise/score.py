"""Verify the registered 53M right-wing switch and uncertainty by whole start."""

import argparse
from collections import Counter
import json
from math import isclose
from pathlib import Path
from random import Random
from statistics import mean
from typing import Iterable

ROOT = Path("benchmarks/v3/titan-trial/surprise")
FIELDS = ("v3_contested_ridge", "v4_wooded_valley", "v4_open_steppe", "v3_mixed_crossing")
OPPONENTS = ("balanced-v1", "daring-v1", "disciplined-v1", "neural-v2")


def jobs():
    for i, field in enumerate(FIELDS):
        for offset in range(8):
            for seat in (0, 1):
                yield dict(
                    mapId=field,
                    seed=53_000_000 + i * 1000 + offset,
                    seat=seat,
                    opponent=OPPONENTS[offset % 4],
                )


def require(condition, why):
    if not condition:
        raise ValueError(why)


def pin(value):
    return isinstance(value, str) and len(value) == 16 and all(x in "0123456789abcdef" for x in value)


def check(r, job):
    require(r["g"] == job and pin(r["prefix"]), "Incorrect game")
    menu = r["menu"]
    require(
        len(menu) != 1
        and (
            not menu
            or (
                abs(sum(m["p"] for m in menu) - 1) < 1e-9
                and all(0 <= m["p"] <= 1 for m in menu)
                and sorted(m["rank"] for m in menu) == list(range(1, 1 + len(menu)))
            )
        ),
        "Invalid ranked menu",
    )
    require(
        [item["p"] for item in sorted(menu, key=lambda o: o["rank"])]
        == sorted([o["p"] for o in menu], reverse=True),
        "Rank inconsistent with logits",
    )
    require(all(type(r[k]) is bool for k in ("sameRoster", "changedWork")), "Assignment flags")
    original = r["baseline"]
    switch = r["right"]
    candidates = [i for i, m in enumerate(menu) if m["id"] == "press" and m["focus"] == 2]
    expected = next((i for i, m in enumerate(menu) if m["rank"] == 1), -1)
    require(
        len(candidates) <= 1
        and original["chosen"] == expected
        and not original["changed"]
        and switch["chosen"] == (candidates or [expected])[0]
        and switch["changed"] == int(switch["chosen"] != expected),
        "Changed the wrong order",
    )
    side = job["seat"]
    for arm in (original, switch):
        a = arm["final"]
        p = arm["points"]
        require(
            arm["seat"] == side
            and pin(arm["orders"])
            and pin(a["digest"])
            and a["ticks"] >= 920
            and a["winner"] in (0, 1, 2)
            and a["reason"]
            and len(p) == len(a["remaining"]) == len(arm["losses"]) == 2
            and all(0 <= v <= 1500 for v in arm["losses"] + a["remaining"])
            and all(0 <= v <= 2400 for v in p)
            and isclose(a["margin"] * 20, p[side] - p[1 - side]),
            "Incomplete outcome",
        )
    if job["seed"] % 1000 == 0:
        proof = r["check"]
        require(
            pin(proof["live"]) and proof["twin"] == original["final"]["digest"],
            "Failed ordinary control",
        )
    else:
        require("check" not in r, "Extra control")
    require(
        r["marginDeltaTicks"] == round(20 * (switch["final"]["margin"] - original["final"]["margin"])),
        "Wrong scoring margin",
    )
    events = ["motion", "losses", "control", "reply", "transfer", "enemySight"]
    for key in events:
        event = r[key]
        if event is not None:
            require(
                920 <= event <= min(a["final"]["ticks"] for a in (original, switch))
                and (
                    event % 5 == 0
                    if key in ["motion", "losses", "control"]
                    else event % 100 == 20 and event <= 1720
                ),
                "Invalid time of physical effect or response",
            )
    if not switch["changed"]:
        require(
            original == switch
            and not r["changedWork"]
            and r["sameRoster"]
            and all(r[k] is None for k in events),
            "Unchanged vote changed the game",
        )


def gamepoint(team):
    winner = team["final"]["winner"]
    return 0.5 if winner == 2 else int(winner == team["seat"])


def effect(r):
    return gamepoint(r["right"]) - gamepoint(r["baseline"])


def totals(rows):
    outcomes = {}
    for arm in ("baseline", "right"):
        scores = [gamepoint(r[arm]) for r in rows]
        outcomes[arm] = dict(
            wdl=[scores.count(k) for k in [1, 0.5, 0]],
            deaths=sum(r[arm]["losses"][r["g"]["seat"]] for r in rows),
            endings=Counter(r[arm]["final"]["reason"] for r in rows),
        )
    delta = [effect(r) for r in rows]

    def loss_delta(side):
        return mean(
            r["right"]["losses"][r["g"]["seat"] ^ side] - r["baseline"]["losses"][r["g"]["seat"] ^ side]
            for r in rows
        )

    # A different HQ sighting can precede, coincide with or follow a
    # different opponent order. This is timing, not an attribution test.
    def timing(r):
        t, s = r["reply"], r["enemySight"]
        if t is None:
            return "sightOnly" if s is not None else "neither"
        if s is None:
            return "ordersOnly"
        return "sightFirst" if s < t else "ordersFirst" if t < s else "sameReview"

    return dict(
        games=len(rows),
        **outcomes,
        delta=mean(delta),
        gains=sum(t > 0 for t in delta),
        mean_casualty_change=loss_delta(0),
        mean_opponent_casualty_change=loss_delta(1),
        opponent_timing_in_40s=dict(Counter(timing(r) for r in rows if r["right"]["changed"])),
        different_enemy_transfers_in_40s=sum(r["transfer"] is not None for r in rows),
        motion_at_first_sample=sum(r["motion"] == 925 for r in rows),
        changed_control=sum(r["control"] is not None for r in rows),
        changed_casualties=sum(r["losses"] is not None for r in rows),
        losses=sum(t < 0 for t in delta),
        same=delta.count(0),
        mean_control_seconds=mean(r["marginDeltaTicks"] for r in rows) / 20,
        offered=sum(any(o["id"] == "press" and o["focus"] == 2 for o in r["menu"]) for r in rows),
        switches=sum(r["right"]["changed"] for r in rows),
        changed_work=sum(r["changedWork"] for r in rows),
        different_rosters=sum(not r["sameRoster"] for r in rows),
        motion=sum(r["motion"] is not None for r in rows),
        different_enemy_orders_in_40s=sum(r["reply"] is not None for r in rows),
    )


def bootstrap(rows, reps=10_000):
    strata = []
    for field in FIELDS:
        data = [r for r in rows if r["g"]["mapId"] == field]
        require(len(data) == 16, "Wrong number of starts")
        values = []
        for a, b in zip(data[::2], data[1::2], strict=True):
            require(a["g"]["seat"] == 0 and b["g"] == dict(a["g"], seat=1), "Broken pair")
            values.append((effect(a) + effect(b)) / 2)
        strata.append(values)
    rng = Random(53_004_000)
    estimates = sorted(sum(sum(rng.choices(group, k=8)) for group in strata) / 32 for _ in range(reps))
    return [estimates[reps // 40], estimates[-1 - reps // 40]]


def report(rows):
    for r, j in zip(rows, jobs(), strict=True):
        check(r, j)
    for a, b in zip(rows[::2], rows[1::2], strict=True):
        if a["g"]["opponent"] == "neural-v2":
            require(
                a["baseline"]["final"]["digest"] == b["baseline"]["final"]["digest"]
                and gamepoint(a["baseline"]) + gamepoint(b["baseline"]) == 1,
                "Mirror mismatch",
            )
    return dict(
        controls=8,
        overall=totals(rows),
        ci95=bootstrap(rows),
        byField={k: totals([r for r in rows if r["g"]["mapId"] == k]) for k in FIELDS},
        byOpponent={k: totals([r for r in rows if r["g"]["opponent"] == k]) for k in OPPONENTS},
        bySeat=[totals([r for r in rows if r["g"]["seat"] == s]) for s in [0, 1]],
        flips=[
            dict(
                **r["g"],
                delta=effect(r),
                pointTicks=r["marginDeltaTicks"],
                casualties=r["right"]["losses"][r["g"]["seat"]]
                - r["baseline"]["losses"][r["g"]["seat"]],
            )
            for r in rows
            if effect(r)
        ],
    )


def collect(directory: Path) -> Iterable[dict]:
    for j in jobs():
        base = f"{j['seed']}-{j['seat']}.json"
        yield json.loads((directory / base).read_bytes())


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--collect", type=Path)
    args = p.parse_args()
    target = ROOT / "fresh.jsonl"
    stats = ROOT / "scores.json"
    if args.collect:
        data = list(collect(args.collect))
        result = report(data)
        target.write_text("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in data))
        stats.write_text(json.dumps(result, indent=2) + "\n")
    result = report([json.loads(s) for s in target.read_text().splitlines()])
    require(json.loads(stats.read_bytes()) == result, "Scorecard changed")
    print(result["overall"], result["ci95"])
